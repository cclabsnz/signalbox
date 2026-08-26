import "./style.css";
import {
  computeScores, insights, aspect, computeImpact, execSummary,
  DIM_META, PLAIN_DIM_META, STRATEGY_PLAIN,
  type Config, type Mitigation, type ClientContext, type Strategy, type RepoModel, type Dim,
  type ImpactInputs,
} from "./engine";
import { renderTopology, walkthroughSteps, type Audience } from "./topology";
import { Traffic } from "./traffic";
import { initContextLoader } from "./context";
import { CONCEPTS, DIM_ANCHORS, SOURCES, SYNERGIES, MIT_ANCHORS, cite, conceptById, sourceOf, synergiesFor } from "./concepts";
import { esc } from "./util";
import { PLATFORMS, platformOr } from "./platforms";
import { humanHours } from "./model";
import { setContextLoaded, track, trackOnce } from "./analytics";
import { boardUrl, copyText, decodeBoard, writeHash, DEFAULTS } from "./share";
import { effortPhrase, remediationPath } from "./remediate";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const MITS: Array<{ key: Mitigation; label: string; plain: string }> = [
  { key: "mq", label: "Merge queue / CI gating", plain: "Automated safe-join queue" },
  { key: "pkg", label: "Modular metadata (packages)", plain: "Split the system into owned modules" },
  { key: "own", label: "Metadata ownership map", plain: "Clear map of who owns what" },
  { key: "scratch", label: "Scratch org pools", plain: "Give each team its own workspace" },
  { key: "flags", label: "Feature flags", plain: "Ship dark, switch on later" },
];

const cfg: Config = {
  strategy: "trunk",
  repo: "mono",
  teams: 4,
  runtime: "single-org",
  mitigations: new Set(),
};
let ctx: ClientContext | null = null;
let audience: Audience = "plain";

const runtimeSel = $<HTMLSelectElement>("runtime");
runtimeSel.innerHTML = PLATFORMS.map((p) => `<option value="${esc(p.id)}">${esc(p.label)}</option>`).join("");

const mitHost = $("mitigations");
const mitButtons: HTMLButtonElement[] = [];
for (const m of MITS) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "mit-btn";
  b.setAttribute("aria-pressed", "false");
  b.addEventListener("click", () => {
    const on = cfg.mitigations.has(m.key);
    if (on) cfg.mitigations.delete(m.key);
    else cfg.mitigations.add(m.key);
    b.setAttribute("aria-pressed", String(!on));
    render();
  });
  mitHost.appendChild(b);
  mitButtons.push(b);
}
function paintMitLabels() {
  mitButtons.forEach((b, i) => {
    const packMit = platformOr(cfg.runtime).mitigations.find((pm) => pm.key === MITS[i].key);
    const label = audience === "plain"
      ? packMit?.plain ?? MITS[i].plain
      : packMit?.label ?? MITS[i].label;
    // Attribution is plain text, not a chip — a nested button inside a button
    // would be invalid, and the mitigation toggle owns the click.
    const src = conceptById(MIT_ANCHORS[MITS[i].key]);
    b.innerHTML =
      `<span class="pip" aria-hidden="true"></span>` +
      `<span class="mit-text">${esc(label)}` +
      (src ? `<span class="mit-src">${esc(src.name)}</span>` : "") +
      `</span>`;
  });
}

const traffic = new Traffic($("diagram"));

const LEGEND = {
  plain: [
    ["sw-main", "the single source of truth"],
    ["sw-long", "a long-lived copy"],
    ["sw-feat", "team work / delivery path"],
    ["sw-risk", "risky manual move"],
  ],
  expert: [
    ["sw-main", "main line"],
    ["sw-long", "long-lived branch"],
    ["sw-feat", "short-lived / deploy"],
    ["sw-risk", "risky flow"],
  ],
} as const;

function readImpact(): ImpactInputs {
  return {
    teamSize: +($<HTMLInputElement>("teamSize").value || DEFAULTS.teamSize),
    dayRate: +($<HTMLInputElement>("dayRate").value || DEFAULTS.dayRate),
    workDays: +($<HTMLInputElement>("workDays").value || DEFAULTS.workDays),
  };
}

function render() {
  const scores = computeScores(cfg, ctx);
  syncUrl();
  // Mitigation naming is platform-specific, so it has to repaint whenever the
  // pack changes, not just on an audience switch.
  paintMitLabels();
  const { signals, flow } = renderTopology($("diagram"), cfg, scores, ctx, audience);
  traffic.setLanes(flow, cfg.teams);

  $("total").textContent = String(scores.total);
  const v = $("verdict");
  v.textContent = scores.verdict.label;
  v.dataset.tone = scores.verdict.tone;

  $("strategyPlain").textContent = STRATEGY_PLAIN[cfg.strategy];

  const im = computeImpact(cfg, scores, readImpact());
  $("execSummary").textContent = execSummary(cfg, scores, im);
  $("impLost").textContent = String(im.lostPct);
  $("impDays").textContent = im.engDaysPerMonth.toLocaleString();
  $("impCost").textContent = im.costPerMonth.toLocaleString();
  $("impLead").textContent =
    im.leadTimeDays < 1 ? "< 1 day" : `${Math.round(im.leadTimeDays)} days`;

  const parts: Array<[string, number]> = [
    ["conflict rework", im.breakdown.rework],
    ["coordination", im.breakdown.coordination],
    ["blocked waiting", im.breakdown.blocked],
  ];
  const partTotal = parts.reduce((a, [, v]) => a + v, 0) || 1;
  $("impBreak").innerHTML = parts
    .map(
      ([label, v]) => `<div class="bd-row">
        <span class="bd-label">${esc(label)}</span>
        <span class="bd-bar"><i style="width:${Math.round((v / partTotal) * 100)}%"></i></span>
        <span class="bd-val">${v}</span>
      </div>`
    )
    .join("");

  $("legend").innerHTML = LEGEND[audience]
    .map(([cls, label]) => `<span><i class="sw ${cls}"></i>${label}</span>`)
    .join("");

  const dimMeta = audience === "plain" ? PLAIN_DIM_META : DIM_META;
  $("gauges").innerHTML = (Object.keys(dimMeta) as Dim[])
    .map((d) => {
      const val = scores[d];
      const a = aspect(val);
      const anchors = DIM_ANCHORS[d]
        .map((id) => conceptById(id))
        .filter((c): c is NonNullable<typeof c> => !!c)
        .map((c) => `<button type="button" class="chip chip-sm" data-concept="${c.id}" title="${esc(cite(c))}">${esc(c.name)}</button>`)
        .join("");
      // Past 100 the scale compresses, so say so rather than presenting the
      // compressed number as if it were the real one.
      const over = scores.raw[d] > 100;
      return `<div class="gauge">
        <div class="g-top"><span class="g-name">${dimMeta[d].label}</span><span class="g-val">${val}${over ? '<span class="g-over" title="Past the end of the scale — computes to ' + scores.raw[d] + '">+</span>' : ""}</span></div>
        <div class="g-track"><div class="g-fill${over ? " g-fill-over" : ""}" style="width:${val}%;background:${a.line}"></div></div>
        <p class="g-wait mono-label ${scores.strained[d] ? "g-wait-strained" : "dim"}">${
          scores.strained[d]
            ? "over capacity &middot; backlog keeps growing"
            : `predicted wait &middot; ${esc(humanHours(scores.waits[d]))}`
        }</p>
        <p class="g-desc">${dimMeta[d].desc}</p>
        <span class="chips">${anchors}</span>
      </div>`;
    })
    .join("");

  $("spotsHead").textContent =
    audience === "plain" ? "The numbered lamps, explained" : "Signals at caution or danger";
  $("spots").innerHTML = signals
    .map((s) => {
      const a = aspect(s.score);
      const title = audience === "plain" ? s.plainTitle ?? s.title : s.title;
      const fix = audience === "plain" ? s.plainFix ?? s.fix : s.fix;
      return `<div class="spot">
        <span class="spot-num" style="background:${a.fill};border-color:${a.line};color:${a.text}">${s.n}</span>
        <div>
          <span class="spot-title">${title}</span>
          <span class="spot-aspect" style="color:${a.line}">${a.label}</span>
          <p class="spot-fix">${fix}</p>
        </div>
      </div>`;
    })
    .join("");

  // Over-capacity stages are the actionable finding — a queue that never
  // settles is a different statement from a high score.
  const packNow = platformOr(cfg.runtime);
  const overNames = scores.overloaded
    .map((id) => packNow.stages.find((st) => st.id === id))
    .filter((st): st is NonNullable<typeof st> => !!st)
    .map((st) => (audience === "plain" ? st.plain : st.label));
  const overEl = $("overCapacity");
  overEl.hidden = overNames.length === 0;
  // Always rewrite: leaving the previous board's chips in a hidden container
  // means they reappear the moment something else overloads.
  $("overList").innerHTML = overNames.map((n) => `<span class="oc-chip">${esc(n)}</span>`).join("");

  renderPlan(im);

  $("insights").innerHTML = insights(cfg, scores, ctx)
    .map((i) => {
      const chips = i.concepts
        .map((id) => conceptById(id))
        .filter((c): c is NonNullable<typeof c> => !!c)
        .map(
          (c) =>
            `<button type="button" class="chip" data-concept="${c.id}" title="${esc(cite(c))}">${esc(c.name)}</button>`
        )
        .join("");
      return `<li>${esc(i.text)}${chips ? `<span class="chips">${chips}</span>` : ""}</li>`;
    })
    .join("");
}

function chipsFor(ids: string[]): string {
  return ids
    .map((id) => conceptById(id))
    .filter((c): c is NonNullable<typeof c> => !!c)
    .map((c) => `<button type="button" class="chip chip-sm" data-concept="${c.id}" title="${esc(cite(c))}">${esc(c.name)}</button>`)
    .join("");
}

function renderPlan(im: ReturnType<typeof computeImpact>) {
  const plan = remediationPath(cfg, ctx, readImpact());
  const foot = $("planFoot");

  if (plan.complete) {
    $("planLede").textContent =
      "Every lever on this board is already pulled. What is left is structural — team count, the shape of the runtime, or the branching model itself.";
    $("moves").innerHTML = "";
    foot.hidden = true;
    return;
  }

  $("planLede").textContent =
    "Ordered by what each move buys against what it costs. Prerequisites come first — some steps are here to make the next one possible rather than to pay on their own.";

  $("moves").innerHTML = plan.moves
    .map((m, i) => {
      const label = audience === "plain" ? m.plain : m.label;
      return `<li class="move">
        <span class="mv-n">${i + 1}</span>
        <div class="mv-body">
          <div class="mv-top">
            <span class="mv-label">${esc(label)}</span>
            <span class="mv-delta">&minus;${m.delta}</span>
            <span class="mv-effort mono-label dim">${esc(effortPhrase(m.effortWeeks))}</span>
          </div>
          ${m.unlocks ? `<p class="mv-unlocks"><span class="mono-label">Prerequisite for ${esc(m.unlocks.label)}</span>${esc(m.unlocks.note)}</p>` : ""}
          ${m.caution ? `<p class="mv-caution"><span class="mono-label">Moves the wait</span>${esc(m.caution.note)}</p>` : ""}
          <span class="chips">${chipsFor(m.concepts)}</span>
        </div>
      </li>`;
    })
    .join("");

  foot.hidden = false;
  $("planFrom").textContent = String(plan.from);
  $("planTo").textContent = String(plan.to);
  $("planDays").textContent = plan.daysSaved.toLocaleString();
  $("planCost").textContent = plan.costSaved.toLocaleString();
  void im;
}

$<HTMLSelectElement>("strategy").addEventListener("input", (e) => {
  cfg.strategy = (e.target as HTMLSelectElement).value as Strategy;
  exitWalkthrough();
  render();
  trackOnce("strategy_changed", { strategy: cfg.strategy });
});
$<HTMLSelectElement>("repo").addEventListener("input", (e) => {
  cfg.repo = (e.target as HTMLSelectElement).value as RepoModel;
  render();
  trackOnce("repo_changed", { repo: cfg.repo });
});
runtimeSel.addEventListener("input", () => {
  cfg.runtime = runtimeSel.value;
  render();
  trackOnce("platform_changed", { platform: cfg.runtime });
});
$<HTMLInputElement>("teams").addEventListener("input", (e) => {
  cfg.teams = +(e.target as HTMLInputElement).value;
  $("teamsOut").textContent = String(cfg.teams);
  render();
});
for (const id of ["teamSize", "dayRate", "workDays"]) {
  $<HTMLInputElement>(id).addEventListener("input", render);
}

const audPlain = $<HTMLButtonElement>("audPlain");
const audExpert = $<HTMLButtonElement>("audExpert");
function setAudience(a: Audience) {
  audience = a;
  audPlain.setAttribute("aria-pressed", String(a === "plain"));
  audExpert.setAttribute("aria-pressed", String(a === "expert"));
  paintMitLabels();
  render();
}
audPlain.addEventListener("click", () => setAudience("plain"));
audExpert.addEventListener("click", () => setAudience("expert"));

let walkIdx = -1;
const GROUPS = ["g-flows", "g-tracks", "g-deploys", "g-envs", "g-signals", "g-captions", "traffic"];
function applyWalkHighlight() {
  const svg = $("diagram").querySelector("svg");
  if (!svg) return;
  const steps = walkthroughSteps(cfg.strategy);
  if (walkIdx < 0) {
    for (const g of GROUPS) (svg.querySelector("#" + g) as SVGGElement | null)?.style.removeProperty("opacity");
    return;
  }
  const focus = steps[walkIdx].focus;
  for (const g of GROUPS) {
    const el = svg.querySelector("#" + g) as SVGGElement | null;
    if (el) el.style.opacity = g === focus || g === "g-captions" ? "1" : "0.12";
  }
}
function showWalkStep() {
  const steps = walkthroughSteps(cfg.strategy);
  const s = steps[walkIdx];
  $("walkPos").textContent = `${walkIdx + 1} / ${steps.length}`;
  $("walkTitle").textContent = s.title;
  $("walkText").textContent = s.text;
  ($("walkPrev") as HTMLButtonElement).disabled = walkIdx === 0;
  $<HTMLButtonElement>("walkNext").textContent = walkIdx === steps.length - 1 ? "Start over" : "Next";
  applyWalkHighlight();
}
function exitWalkthrough() {
  walkIdx = -1;
  $("walkCard").hidden = true;
  $("walkBtn").hidden = false;
  applyWalkHighlight();
}
$("walkBtn").addEventListener("click", () => {
  track("walkthrough_started", { strategy: cfg.strategy });
  walkIdx = 0;
  $("walkCard").hidden = false;
  $("walkBtn").hidden = true;
  showWalkStep();
});
$("walkNext").addEventListener("click", () => {
  const n = walkthroughSteps(cfg.strategy).length;
  walkIdx = (walkIdx + 1) % n;
  showWalkStep();
});
$("walkPrev").addEventListener("click", () => {
  if (walkIdx > 0) { walkIdx--; showWalkStep(); }
});
$("walkExit").addEventListener("click", exitWalkthrough);

function applyContextDefaults(c: ClientContext) {
  const d = c.defaults ?? {};
  if (d.strategy) cfg.strategy = d.strategy;
  if (d.repo) cfg.repo = d.repo;
  if (d.runtime && PLATFORMS.some((p) => p.id === d.runtime)) cfg.runtime = d.runtime;
  if (typeof d.teams === "number") cfg.teams = Math.min(12, Math.max(1, Math.round(d.teams)));
  if (d.mitigations) cfg.mitigations = new Set(d.mitigations);
  syncControls();
}

initContextLoader(
  $("ctxZone"),
  $<HTMLInputElement>("ctxInput"),
  (loaded) => {
    ctx = loaded;
    applyContextDefaults(loaded);
    $("ctxError").hidden = true;
    $("ctxActive").hidden = false;
    $("ctxName").textContent = loaded.name + (loaded.confidential ? " · confidential" : "");
    $("ctxZone").hidden = true;
    // Nothing about a real client's board is ours to measure.
    setContextLoaded(true);
    setShareAvailability();
    render();
  },
  (msg) => {
    const e = $("ctxError");
    e.textContent = msg;
    e.hidden = false;
  },
  () => {}
);

$("ctxClear").addEventListener("click", () => {
  ctx = null;
  setContextLoaded(false);
  $("ctxActive").hidden = true;
  $("ctxZone").hidden = false;
  setShareAvailability();
  render();
});

/* --- concept lineage ----------------------------------------------------- */

// Static content — rendered once, not per board change.
$("srcCount").textContent = String(SOURCES.length);
$("sources").innerHTML = SOURCES.map((s) => {
  const used = CONCEPTS.filter((c) => c.source === s.id).length;
  const title = s.url
    ? `<a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.title)}</a>`
    : esc(s.title);
  return `<li>
    <span class="src-title">${title}</span>
    <span class="src-meta mono-label dim">${esc(s.authors)} · ${s.year} · ${used} concept${used === 1 ? "" : "s"}</span>
  </li>`;
}).join("");

$("synergies").innerHTML = SYNERGIES.map((sy) => {
  const a = conceptById(sy.a);
  const b = conceptById(sy.b);
  if (!a || !b) return "";
  return `<article class="syn">
    <p class="syn-pair">
      <button type="button" class="chip" data-concept="${a.id}" title="${esc(cite(a))}">${esc(a.name)}</button>
      <span class="syn-x" aria-hidden="true">×</span>
      <button type="button" class="chip" data-concept="${b.id}" title="${esc(cite(b))}">${esc(b.name)}</button>
    </p>
    <p class="syn-title">${esc(sy.title)}</p>
    <p class="syn-claim">${esc(sy.claim)}</p>
    <p class="syn-alone"><span class="mono-label dim">On its own</span>${esc(sy.alone)}</p>
  </article>`;
}).join("");

const panel = $<HTMLDialogElement>("conceptPanel");

function openConcept(id: string) {
  const c = conceptById(id);
  if (!c) return;
  const src = sourceOf(c);
  $("cpSource").textContent = src ? `${src.authors} · ${src.title} · ${src.year}` : c.source;
  $("cpName").textContent = c.name;
  $("cpClaim").textContent = audience === "plain" ? c.plainClaim : c.claim;
  $("cpRemoves").textContent = c.removes;

  const pairs = synergiesFor(c.id);
  $("cpSynergy").innerHTML = pairs.length
    ? `<p class="mono-label cp-sub">Compounds with</p>` +
      pairs
        .map((sy) => {
          const other = conceptById(sy.a === c.id ? sy.b : sy.a);
          if (!other) return "";
          return `<div class="cp-syn">
            <button type="button" class="chip" data-concept="${other.id}">${esc(other.name)}</button>
            <p>${esc(sy.claim)}</p>
          </div>`;
        })
        .join("")
    : "";

  if (!panel.open) panel.showModal();
}

// One delegated listener covers every chip — insights, gauges, synergy cards,
// and the chips inside the panel itself (which re-target it).
document.addEventListener("click", (e) => {
  const chip = (e.target as HTMLElement | null)?.closest<HTMLElement>("[data-concept]");
  if (chip?.dataset.concept) openConcept(chip.dataset.concept);
});
$("cpClose").addEventListener("click", () => panel.close());
panel.addEventListener("click", (e) => {
  // Click outside the panel body (on the backdrop) closes it.
  if (e.target === panel) panel.close();
});

/* --- shareable board links ---------------------------------------------- */

const shareBtn = $<HTMLButtonElement>("shareBtn");
const shareLabel = shareBtn.querySelector(".share-label") as HTMLElement;
const SHARE_IDLE = "Copy a link to this board";
let shareTimer = 0;

/** A loaded context is the client's real setup — never put it in a link. */
function shareBlocked() {
  return ctx !== null;
}

function syncUrl() {
  if (shareBlocked()) return;
  writeHash({ cfg, audience, impact: readImpact() });
}

function setShareAvailability() {
  const blocked = shareBlocked();
  shareBtn.disabled = blocked;
  $("shareNote").hidden = !blocked;
  // Clear any in-flight "copied" flash so it can't sit frozen on a disabled button.
  clearTimeout(shareTimer);
  delete shareBtn.dataset.state;
  shareLabel.textContent = SHARE_IDLE;
  $("shareStatus").textContent = "";
  if (blocked) {
    // Drop any settings already in the address bar once a context takes over.
    history.replaceState(null, "", location.pathname + location.search);
  } else {
    syncUrl();
  }
}

shareBtn.addEventListener("click", async () => {
  if (shareBlocked()) return;
  const ok = await copyText(boardUrl({ cfg, audience, impact: readImpact() }));
  clearTimeout(shareTimer);
  const msg = ok ? "Copied — board settings only" : "Couldn't copy — select the address bar";
  shareBtn.dataset.state = ok ? "copied" : "failed";
  shareLabel.textContent = msg;
  $("shareStatus").textContent = msg; // the label swap alone isn't announced
  if (ok) track("board_link_copied", { strategy: cfg.strategy, platform: cfg.runtime });
  shareTimer = window.setTimeout(() => {
    delete shareBtn.dataset.state;
    shareLabel.textContent = SHARE_IDLE;
    $("shareStatus").textContent = "";
  }, 2200);
});

/** Push the whole config back onto the controls (used by links and contexts). */
function syncControls() {
  $<HTMLSelectElement>("strategy").value = cfg.strategy;
  $<HTMLSelectElement>("repo").value = cfg.repo;
  runtimeSel.value = cfg.runtime;
  $<HTMLInputElement>("teams").value = String(cfg.teams);
  $("teamsOut").textContent = String(cfg.teams);
  mitButtons.forEach((b, i) => b.setAttribute("aria-pressed", String(cfg.mitigations.has(MITS[i].key))));
}

function applyBoardLink() {
  const patch = decodeBoard(location.hash);
  if (!patch.hadAny) return;

  if (patch.cfg) Object.assign(cfg, patch.cfg);
  if (patch.impact) {
    const im = patch.impact as Partial<ImpactInputs>;
    if (im.teamSize !== undefined) $<HTMLInputElement>("teamSize").value = String(im.teamSize);
    if (im.dayRate !== undefined) $<HTMLInputElement>("dayRate").value = String(im.dayRate);
    if (im.workDays !== undefined) $<HTMLInputElement>("workDays").value = String(im.workDays);
  }
  if (patch.audience) audience = patch.audience;
  syncControls();
}

// The footer's cookie link defers to the site's own banner.
document.getElementById("cookieSettings")?.addEventListener("click", (e) => {
  e.preventDefault();
  const cc = (window as unknown as { CookieConsent?: { open: () => void } }).CookieConsent;
  cc?.open();
});

const clock = $("clock");
const tickClock = () => {
  clock.textContent = new Date().toLocaleTimeString(undefined, { hour12: false });
};
tickClock();
setInterval(tickClock, 1000);

const countEl = $("dotcount");
setInterval(() => {
  countEl.textContent = String(document.querySelectorAll("#traffic circle").length);
}, 800);

// Did anyone get as far as the plan? Observed rather than assumed from a click.
if ("IntersectionObserver" in window) {
  const planSeen = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (e.isIntersecting) {
          track("plan_viewed", { strategy: cfg.strategy, platform: cfg.runtime });
          planSeen.disconnect();
        }
      }
    },
    { threshold: 0.35 }
  );
  const planEl = document.querySelector(".plan");
  if (planEl) planSeen.observe(planEl);
}

applyBoardLink();
setAudience(audience); // paints mitigation labels and runs the first render
// Chrome applies the incoming fragment after this module runs, which clobbers
// the boot-time rewrite — so normalise a hand-edited link once load settles.
addEventListener("load", () => syncUrl(), { once: true });
// Dev-only handle so the simulation can be stepped deterministically; the
// branch is stripped from the production bundle.
if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__traffic = traffic;
traffic.start();
