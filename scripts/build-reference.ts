/**
 * Generates the shareable reference page from the concept registry.
 *
 * The page is a client-facing artifact, so it must not drift from what the
 * board actually cites. Everything here is read from src/concepts.ts —
 * no prose is duplicated by hand.
 *
 *   pnpm reference   →   reference.html
 */
import { writeFileSync } from "node:fs";
import { CONCEPTS, SOURCES, SYNERGIES, DIM_ANCHORS, MIT_ANCHORS, conceptById } from "../src/concepts";
import { DIM_META, type Dim, type Mitigation } from "../src/engine";
import { CAUTIONS, PREREQUISITES } from "../src/remediate";

const esc = (v: unknown) =>
  String(v)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const MIT_LABELS: Record<Mitigation, string> = {
  mq: "Merge queue / CI gating",
  pkg: "Modular metadata (packages)",
  own: "Metadata ownership map",
  scratch: "Scratch org pools",
  flags: "Feature flags",
};

const sourceOf = (id: string) => SOURCES.find((s) => s.id === id)!;

const sourceSections = SOURCES.map((s) => {
  const owned = CONCEPTS.filter((c) => c.source === s.id);
  return `<section class="src">
    <header class="src-head">
      <h3>${esc(s.title)}</h3>
      <p class="meta">${esc(s.authors)} · ${s.year}</p>
    </header>
    <div class="ideas">
      ${owned
        .map(
          (c) => `<article class="idea">
        <h4>${esc(c.name)}</h4>
        <p>${esc(c.claim)}</p>
        <p class="removes"><span class="aspect clear" aria-hidden="true"></span><span><span class="lbl">Takes off the table</span>${esc(c.removes)}</span></p>
      </article>`
        )
        .join("\n")}
    </div>
  </section>`;
}).join("\n");

const synergyCards = SYNERGIES.map((sy) => {
  const a = conceptById(sy.a)!;
  const b = conceptById(sy.b)!;
  return `<article class="syn">
    <p class="syn-pair"><span>${esc(a.name)}</span><span><span class="join" aria-hidden="true">+</span>${esc(b.name)}</span></p>
    <h3>${esc(sy.title)}</h3>
    <p>${esc(sy.claim)}</p>
    <p class="alone"><span class="aspect danger" aria-hidden="true"></span><span><span class="lbl">Adopt one without the other</span>${esc(sy.alone)}</span></p>
  </article>`;
}).join("\n");

const dimRows = (Object.keys(DIM_META) as Dim[])
  .map(
    (d) => `<tr>
    <td class="k">${esc(DIM_META[d].label)}</td>
    <td class="d">${esc(DIM_META[d].desc)}</td>
    <td>${DIM_ANCHORS[d]
      .map((id) => conceptById(id))
      .filter(Boolean)
      .map((c) => `<span class="tag">${esc(c!.name)}</span>`)
      .join(" ")}</td>
  </tr>`
  )
  .join("\n");

const mitRows = (Object.keys(MIT_LABELS) as Mitigation[])
  .map((m) => {
    const c = conceptById(MIT_ANCHORS[m])!;
    return `<tr>
    <td class="k">${esc(MIT_LABELS[m])}</td>
    <td class="d">${esc(c.removes)}</td>
    <td><span class="tag">${esc(c.name)}</span><span class="src-ref">${esc(sourceOf(c.source).title)}</span></td>
  </tr>`;
  })
  .join("\n");

const orderingRows = [
  ...PREREQUISITES.map((p) => ({
    kind: "Order",
    what: `${MIT_LABELS[p.move]} needs ${MIT_LABELS[p.requires]} first`,
    why: p.note,
    from: p.synergy.map((id) => conceptById(id)!.name).join(" + "),
  })),
  ...CAUTIONS.map((c) => ({
    kind: "Caution",
    what: `${MIT_LABELS[c.move]} without ${MIT_LABELS[c.unless]}`,
    why: c.note,
    from: c.synergy.map((id) => conceptById(id)!.name).join(" + "),
  })),
]
  .map(
    (r) => `<tr>
    <td class="k">${esc(r.what)}<span class="src-ref">${esc(r.kind)}</span></td>
    <td class="d">${esc(r.why)}</td>
    <td><span class="tag">${esc(r.from)}</span></td>
  </tr>`
  )
  .join("\n");

const html = `<title>The Signal Box Canon</title>
<style>
:root {
  color-scheme: light;
  --ground: #e7e9ea;
  --surface: #f3f4f5;
  --sunk: #dcdfe1;
  --ink: #15181c;
  --dim: #575d64;
  --faint: #7d848b;
  --line: rgba(21, 24, 28, 0.14);
  --amber: #a9660a;
  --green: #2e7d3c;
  --danger: #b93a31;
}
@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) {
    color-scheme: dark;
    --ground: #131519;
    --surface: #1a1d22;
    --sunk: #0e1013;
    --ink: #e8e6e0;
    --dim: #9a988f;
    --faint: #6b6a63;
    --line: rgba(232, 230, 224, 0.14);
    --amber: #f5a623;
    --green: #46a758;
    --danger: #e5484d;
  }
}
:root[data-theme="dark"] {
  color-scheme: dark;
  --ground: #131519;
  --surface: #1a1d22;
  --sunk: #0e1013;
  --ink: #e8e6e0;
  --dim: #9a988f;
  --faint: #6b6a63;
  --line: rgba(232, 230, 224, 0.14);
  --amber: #f5a623;
  --green: #46a758;
  --danger: #e5484d;
}

* { box-sizing: border-box; }

body {
  margin: 0;
  background: var(--ground);
  color: var(--ink);
  font-family: ui-sans-serif, -apple-system, "Segoe UI", system-ui, sans-serif;
  font-size: 17px;
  line-height: 1.65;
  -webkit-font-smoothing: antialiased;
}

.wrap { max-width: 78rem; margin: 0 auto; padding: 4rem 2rem 6rem; }

/* Gutter rail carries the mono section markers; collapses on narrow screens. */
.band { display: grid; grid-template-columns: 10rem minmax(0, 68ch); gap: 2.5rem; margin-bottom: 4.5rem; }
.rail { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11px;
  letter-spacing: 0.14em; text-transform: uppercase; color: var(--faint);
  border-top: 2px solid var(--ink); padding-top: 0.7rem; }
.col { min-width: 0; }

h1 { font-size: clamp(2.4rem, 5.5vw, 4rem); line-height: 1.02; letter-spacing: -0.035em;
  font-weight: 800; margin: 0 0 1.2rem; text-wrap: balance; }
h1 em { font-style: normal; color: var(--amber); }
h2 { font-size: 1.6rem; letter-spacing: -0.02em; font-weight: 750; margin: 0 0 0.8rem; text-wrap: balance; }
h3 { font-size: 1.12rem; letter-spacing: -0.012em; font-weight: 700; margin: 0 0 0.3rem; text-wrap: balance; }
h4 { font-size: 1rem; font-weight: 700; margin: 0 0 0.35rem; }
p { margin: 0 0 1rem; }
.lede { font-size: 1.2rem; color: var(--dim); max-width: 60ch; }

.meta { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11.5px;
  letter-spacing: 0.08em; text-transform: uppercase; color: var(--faint); margin: 0; }

/* The integrity claim gets the amber caution aspect — it is the caveat. */
.rule { border: 1px solid var(--line); border-left: 3px solid var(--amber);
  background: var(--surface); padding: 1.3rem 1.5rem; border-radius: 0 6px 6px 0; }
.rule p:last-child { margin-bottom: 0; }
.rule strong { color: var(--amber); }

.src { border-top: 1px solid var(--line); padding-top: 1.4rem; margin-bottom: 2.4rem; }
.src-head { margin-bottom: 1.1rem; }
.ideas { display: grid; gap: 1.4rem; }
.idea > p { margin-bottom: 0.6rem; color: var(--dim); }

/* Aspect dots are the signalling metaphor doing structural work: green marks
   what a concept removes, red marks what fails when it stands alone. */
.removes, .alone { display: flex; gap: 0.7rem; font-size: 0.94rem; margin: 0; }
.aspect { width: 9px; height: 9px; border-radius: 50%; flex: 0 0 auto; margin-top: 0.5rem; }
.aspect.clear { background: var(--green); }
.aspect.danger { background: var(--danger); }
.lbl { display: block; font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 10px; letter-spacing: 0.13em; text-transform: uppercase; color: var(--faint); }
.removes span:last-child { color: var(--dim); }
.alone span:last-child { color: var(--dim); }
.alone .lbl { color: var(--danger); }

.syns { display: grid; grid-template-columns: repeat(auto-fit, minmax(19rem, 1fr)); gap: 1px;
  background: var(--line); border: 1px solid var(--line); }
.syn { background: var(--ground); padding: 1.4rem 1.5rem; }
.syn > p { color: var(--dim); font-size: 0.97rem; }
.syn-pair { display: flex; flex-direction: column; gap: 0.15rem;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11px;
  letter-spacing: 0.06em; color: var(--ink); margin-bottom: 0.8rem; padding-left: 1rem; text-indent: -1rem; }
.syn-pair .join { color: var(--amber); font-weight: 700; display: inline-block; width: 1rem; }

.tbl-scroll { overflow-x: auto; }
table { border-collapse: collapse; width: 100%; font-size: 0.94rem; color: inherit; }
th, td { color: inherit; }
th, td { text-align: left; vertical-align: top; padding: 0.75rem 1rem 0.75rem 0; border-bottom: 1px solid var(--line); }
th { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 10px;
  letter-spacing: 0.13em; text-transform: uppercase; color: var(--faint); font-weight: 400; }
td.k { font-weight: 650; white-space: nowrap; padding-right: 1.6rem; }
/* The ordering table's rule column is a sentence, so it must wrap and share width. */
table.wide td.k { white-space: normal; width: 34%; }
table.wide td.d { width: 42%; }
table.wide .tag { white-space: normal; }
td.d { color: var(--dim); }
.tag { display: inline-block; font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 10px; letter-spacing: 0.04em; color: var(--dim);
  border: 1px solid var(--line); border-radius: 100px; padding: 0.1rem 0.55rem; white-space: nowrap; }
.src-ref { display: block; font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 10px; color: var(--faint); margin-top: 0.3rem; }

footer { border-top: 2px solid var(--ink); padding-top: 1rem; color: var(--faint); font-size: 0.87rem; }

a { color: var(--amber); text-underline-offset: 2px; }
:focus-visible { outline: 2px solid var(--amber); outline-offset: 2px; }

@media (max-width: 60rem) {
  .band { grid-template-columns: minmax(0, 1fr); gap: 1rem; }
  .rail { border-top: none; padding-top: 0; }
  .wrap { padding: 2.5rem 1.25rem 4rem; }
  body { font-size: 16px; }
}
</style>

<div class="wrap">

  <div class="band">
    <p class="rail">Signal Box / lineage</p>
    <div class="col">
      <h1>Branching doesn't remove contention. It decides <em>where it queues.</em></h1>
      <p class="lede">
        Signal Box models where delivery work waits. This page is the argument underneath it:
        the ${SOURCES.length} bodies of work it leans on, what each one takes off the table, and
        where they compound into something none of them claims alone.
      </p>
      <div class="rule">
        <p><strong>The line this page holds.</strong> The sources justify the <em>direction</em> of
        every claim in the model — that coordination cost rises faster than headcount, that queues
        grow nonlinearly, that independent deployability is the structural lever. They do not
        justify the magnitudes.</p>
        <p>The exponents and multipliers in Signal Box are judgment shaped like the research, not
        calibrated measurements. Citing Team Topologies for a direction is legitimate; citing it
        for a coefficient would not be. Calibrate against your own merge-conflict rates, deploy
        queue waits, and environment booking data before betting a programme on the numbers.</p>
      </div>
    </div>
  </div>

  <div class="band">
    <p class="rail">The canon</p>
    <div class="col">
      <h2>What the model is built on</h2>
      <p class="lede" style="font-size:1rem">
        These agree with each other more than they overlap. Each supplies a piece the others assume:
        queueing gives the shape, the DORA research gives the evidence, Team Topologies gives the
        mechanism, and Continuous Delivery gives the practice. Claims below are paraphrase, not quotation.
      </p>
      ${sourceSections}
    </div>
  </div>

  <div class="band">
    <p class="rail">Where they compound</p>
    <div class="col" style="max-width:none">
      <h2>The overlay</h2>
      <p class="lede" style="font-size:1rem">
        The part that isn't in any one book. Each pairing does something neither idea manages alone —
        and the red aspect is what actually goes wrong when a team adopts one half of it.
      </p>
    </div>
  </div>
  <div class="syns" style="margin-top:-3rem; margin-bottom:4.5rem">
    ${synergyCards}
  </div>

  <div class="band">
    <p class="rail">Bindings</p>
    <div class="col" style="max-width:none">
      <h2>How it reaches the board</h2>
      <p class="lede" style="font-size:1rem">
        Every dimension Signal Box scores, and every mitigation it offers, traces to a specific idea.
      </p>
      <div class="tbl-scroll">
        <table>
          <thead><tr><th>Contention dimension</th><th>What it measures</th><th>Grounded in</th></tr></thead>
          <tbody>${dimRows}</tbody>
        </table>
      </div>
      <div class="tbl-scroll" style="margin-top:2.5rem">
        <table>
          <thead><tr><th>Mitigation</th><th>What it removes</th><th>Grounded in</th></tr></thead>
          <tbody>${mitRows}</tbody>
        </table>
      </div>
    </div>
  </div>

  <div class="band">
    <p class="rail">Order of work</p>
    <div class="col" style="max-width:none">
      <h2>How the ideas become a sequence</h2>
      <p class="lede" style="font-size:1rem">
        The pairings above are not only explanatory &mdash; they decide what has to happen
        first. Each row below is an ordering rule the board applies when it recommends a
        path, and the idea it is derived from.
      </p>
      <div class="tbl-scroll">
        <table class="wide">
          <thead><tr><th>Rule</th><th>Why</th><th>Derived from</th></tr></thead>
          <tbody>${orderingRows}</tbody>
        </table>
      </div>
      <p class="lede" style="font-size:0.95rem; margin-top:1.5rem">
        The board also puts a duration against each move. Those are judgment with no source
        behind them &mdash; unlike the model&rsquo;s exponents, a duration reads as a commitment, so
        they are shown as a scale rather than a date. The sequence and the relative sizes are
        the defensible part.
      </p>
    </div>
  </div>

  <div class="band">
    <p class="rail">Reading it</p>
    <div class="col">
      <h2>What this page is not</h2>
      <p>It is not a claim that Signal Box is measured. The board is a conversation instrument: it
      makes the shape of a delivery problem visible and gives it a defensible vocabulary. The
      arithmetic is directional.</p>
      <p>Two things it is useful for. First, naming what a team already feels — that adding people
      to a shared runtime stopped helping a while ago, and why that isn't a failure of discipline.
      Second, separating the levers that relocate contention from the one that removes it: nothing
      in this canon suggests a branching strategy can substitute for independent deployability.</p>
      <footer>
        <p>Generated from the Signal Box concept registry. ${CONCEPTS.length} concepts,
        ${SOURCES.length} sources, ${SYNERGIES.length} pairings.</p>
      </footer>
    </div>
  </div>

</div>
`;

/**
 * Emit every non-ASCII character as a numeric entity.
 *
 * The published page's <head> is supplied by the artifact wrapper, so this file
 * can't declare its own charset — raw UTF-8 em-dashes render as mojibake wherever
 * the host doesn't default to UTF-8. Entities are charset-independent.
 */
const asciiOnly = (s: string) =>
  s.replace(/[^\x00-\x7F]/gu, (ch) => `&#${ch.codePointAt(0)};`);

writeFileSync(new URL("../reference.html", import.meta.url), asciiOnly(html));
console.log(
  `reference.html written — ${CONCEPTS.length} concepts, ${SOURCES.length} sources, ${SYNERGIES.length} synergies`
);
