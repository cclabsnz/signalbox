import type { Config, Scores, Strategy, ClientContext, Dim } from "./engine";
import { aspect } from "./engine";
import { esc } from "./util";
import { gatesOf, platformOr, stationsOf, workspaceOf, type PlatformPack } from "./platforms";

const W = 960;
const H = 470;
const EY = 380;
const EH = 76;

/** Room to the left of the tracks for the workspace zone, via a negative viewBox origin. */
const WS_X = -118;
const WS_W = 92;

const ST_LEFT = 70;
const ST_RIGHT = 950;
const ST_GAP = 40;

/**
 * Station columns for a given count. At n = 4 this reproduces the original
 * hand-tuned layout exactly (x = 70, 300, 530, 760; width 190), so the
 * built-in boards are unchanged by the move to platform packs.
 */
/**
 * Greedy word wrap for SVG <text>, which has no wrapping of its own. Station
 * subtitles carry a sentence about what queues there, so they must fold rather
 * than run past the box edge into the next station.
 */
function wrapText(text: string, maxChars: number, maxLines: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (next.length <= maxChars) {
      line = next;
    } else {
      if (line) lines.push(line);
      line = w;
      if (lines.length === maxLines) break;
    }
  }
  if (line && lines.length < maxLines) lines.push(line);
  if (lines.length === maxLines) {
    // Signal truncation rather than silently dropping the rest of the sentence.
    const consumed = lines.join(" ").split(/\s+/).length;
    if (consumed < words.length) lines[maxLines - 1] = lines[maxLines - 1].replace(/[,.;]$/, "") + "\u2026";
  }
  return lines;
}

export interface FlowStop {
  id: string;
  x: number;
  y?: number;
  kind: "gate" | "station";
  /** ms to process one change here */
  service: number;
  /** how many can be processed at once */
  servers: number;
  label: string;
}

export interface FlowLane {
  y: number;
  x1: number;
  x2: number;
  gates: FlowStop[];
  stations: FlowStop[];
}

export interface StationGeom { x: number[]; w: number; c: number[] }

function stationGeom(n: number): StationGeom {
  const w = (ST_RIGHT - ST_LEFT - ST_GAP * (n - 1)) / n;
  const x = Array.from({ length: n }, (_, i) => ST_LEFT + i * (w + ST_GAP));
  return { x, w, c: x.map((v) => v + w / 2) };
}


export type Audience = "plain" | "expert";

interface Branch { label: string; plain: string; y: number; x1: number; x2: number; kind: "main" | "long" | "feature"; }
interface Diag { d: string; kind: "long" | "feature" | "risk" | "promo"; }
interface Signal {
  x: number; y: number; dim: Dim;
  /**
   * Anchor this signal to a station instead of a fixed x.
   *
   * Signals that mark a station used to hardcode the four-station centres, so
   * on any pack with a different number of stations they pointed at empty
   * paper — up to 112px from the thing they were labelling. Resolved against
   * the live geometry at render instead.
   */
  atStation?: "shared" | "prod";
  title: string; fix: string;
  plainTitle?: string; plainFix?: string;
  boost?: number;
}
interface Caption { x: number; y: number; lines: [string, string]; lx: number; ly: number; }

export interface Topology {
  branches: Branch[];
  diags: Diag[];
  signals: Signal[];
  /**
   * Captions are pack-aware: the branching shape decides where the annotation
   * points, the platform decides what it is called.
   */
  captions: (pack: PlatformPack, g: StationGeom) => Caption[];
  /**
   * Branch y-values that feed the station row, left to right. Station labels
   * come from the platform pack; this only says where each one is fed from.
   * Mapped proportionally when the pack has a different number of stations.
   */
  deploySources: number[];
  trafficY: number[];
}

/** The busiest genuinely shared step — production is an endpoint, not a queue. */
function sharedStation(pack: PlatformPack) {
  const envs = stationsOf(pack).filter((st) => st.kind === "env");
  const pool = envs.length ? envs : stationsOf(pack);
  return pool.reduce((a, b) => (b.weight > a.weight ? b : a));
}

function stubDiags(xs: number[], y: number, targetY: number): Diag[] {
  return xs.map((x) => ({ d: `M${x} ${y} h52 L${x + 80} ${targetY - 5}`, kind: "feature" as const }));
}

export function topologyFor(strategy: Strategy, cfg: Config): Topology {
  const N = cfg.teams;
  switch (strategy) {
    case "trunk":
      return {
        branches: [{ label: "main", plain: "shared main line", y: 200, x1: 80, x2: 900, kind: "main" }],
        diags: stubDiags([140, 280, 420, 560, 700].slice(0, Math.min(N, 5)), 130, 196),
        signals: [
          { x: 470, y: 200, dim: "merge",
            title: "Merge convergence on main",
            plainTitle: "All work must join here — queues form",
            fix: "Merge queue with CI gating, small batches, narrow review scopes.",
            plainFix: "Fixable with tooling: an automated queue that joins small changes safely, one at a time." },
          { x: 0, atStation: "shared", y: EY - 12, dim: "env",
            title: "Shared UAT is the single file line",
            plainTitle: "One final check for everyone",
            fix: "Shift verification left into QA and automation; slot-based UAT calendar.",
            plainFix: "Catch more earlier with automated checks, and book the final check like a shared meeting room." },
          { x: 0, atStation: "prod", y: 300, dim: "deploy",
            title: "Prod deploy train",
            plainTitle: "Shipping to live happens in scheduled trains",
            fix: "Small frequent releases so no single train carries much risk.",
            plainFix: "Ship small and often — a small train that derails is a small problem." },
        ],
        deploySources: [200, 200, 200, 200],
        captions: (pack, g) => {
          const shared = sharedStation(pack);
          const i = stationsOf(pack).indexOf(shared);
          return [
            { x: 280, y: 262, lines: ["all teams' work joins", "this one shared line"], lx: 300, ly: 206 },
            { x: Math.min(560, g.c[i] - 110), y: 322, lines: ["everything still funnels", `through ${pack.phrases.bottleneck}`], lx: g.c[i], ly: EY - 6 },
          ];
        },
        trafficY: [200],
      };
    case "release":
      return {
        branches: [
          { label: "main", plain: "shared main line", y: 130, x1: 80, x2: 900, kind: "main" },
          { label: "release/2026.08", plain: "frozen release copy", y: 230, x1: 300, x2: 900, kind: "long" },
        ],
        diags: [
          ...stubDiags([140, 320, 560, 680, 800].slice(0, Math.min(N, 5)), 70, 126),
          { d: "M258 135 L298 224", kind: "long" },
          { d: "M420 138 L420 222", kind: "risk" },
          { d: "M480 138 L480 222", kind: "risk" },
        ],
        signals: [
          { x: 450, y: 180, dim: "merge",
            title: "Metadata cherry-picking into release",
            plainTitle: "Pieces are hand-picked into the release copy",
            fix: "Profiles, flexipages, and layouts don't cherry-pick cleanly. Ownership map plus whole-component promotion — or shorter branch life.",
            plainFix: "In Salesforce, picking individual pieces by hand is error-prone — things break because parts travel without the parts they depend on.",
            boost: 18 },
          { x: 0, atStation: "shared", y: EY - 12, dim: "env",
            title: "UAT forces a shared cadence",
            plainTitle: "One test calendar for every programme",
            fix: "This is where different program cadences collide; decouple with QA depth or slot booking.",
            plainFix: "Programmes that want different release rhythms are forced onto one shared calendar here." },
          { x: 860, y: 130, dim: "coord",
            title: "Release must merge back to main",
            plainTitle: "The copy must be folded back in, or truth drifts",
            fix: "Automate the back-merge on release close so main never drifts behind prod.",
            plainFix: "If the frozen copy isn't folded back after release, the next release starts from stale truth." },
        ],
        deploySources: [130, 230, 230, 230],
        captions: (pack) => [
          { x: 510, y: 278, lines: ["fixes are hand-carried across", `the gap — ${pack.phrases.cherryPick}`], lx: 455, ly: 236 },
        ],
        trafficY: [130, 230],
      };
    case "gitflow":
      return {
        branches: [
          { label: "main", plain: "live line", y: 110, x1: 80, x2: 900, kind: "main" },
          { label: "develop", plain: "holding area", y: 220, x1: 80, x2: 900, kind: "long" },
          { label: "release/x", plain: "stabilising copy", y: 165, x1: 560, x2: 780, kind: "long" },
        ],
        diags: [
          ...stubDiags([140, 260, 380, 500].slice(0, Math.min(N, 4)), 285, 226),
          { d: "M528 214 L556 172", kind: "long" },
          { d: "M780 165 L818 116", kind: "promo" },
        ],
        signals: [
          { x: 400, y: 220, dim: "merge",
            title: "Long-lived develop — big-bang merges",
            plainTitle: "Work merges in big batches — conflicts pile up",
            fix: "Every feature branch is postponed integration; conflict cost compounds with team count.",
            plainFix: "The longer work sits apart, the harder it is to join — the pain grows faster than the team count.",
            boost: 12 },
          { x: 670, y: 143, dim: "coord",
            title: "Release stabilization = double maintenance",
            plainTitle: "Every fix has to be done twice",
            fix: "Fixes must land in release and develop; automate dual-landing checks.",
            plainFix: "Fixes go into the stabilising copy and the holding area — miss one and the next release re-breaks." },
          { x: 0, atStation: "shared", y: EY - 12, dim: "env",
            title: "UAT still queues across teams",
            plainTitle: "Everyone still queues for one final check",
            fix: "The branch structure never removes the shared-org bottleneck.",
            plainFix: "No branching structure removes the shared final check — it only adds queues in front of it." },
        ],
        // Dev and SIT are both built from develop, which is where GitFlow
        // integrates. The first source used to be 285 — the feature-stub band,
        // where no line exists — so that arrow began in mid-air.
        deploySources: [220, 220, 165, 110],
        captions: () => [
          { x: 510, y: 258, lines: ["finished work parks here,", "then merges in big batches"], lx: 435, ly: 226 },
        ],
        trafficY: [220, 110],
      };
    case "envbr":
      return {
        branches: [
          { label: "dev", plain: "copy for dev", y: 100, x1: 80, x2: 900, kind: "long" },
          { label: "qa", plain: "copy for qa", y: 170, x1: 80, x2: 900, kind: "long" },
          { label: "uat", plain: "copy for uat", y: 240, x1: 80, x2: 900, kind: "long" },
          { label: "main (prod)", plain: "live line", y: 310, x1: 80, x2: 900, kind: "main" },
        ],
        diags: [
          { d: "M350 106 L350 162", kind: "promo" },
          { d: "M560 176 L560 232", kind: "promo" },
          { d: "M770 246 L770 302", kind: "promo" },
          { d: "M440 164 L440 108", kind: "risk" },
          { d: "M650 234 L650 178", kind: "risk" },
        ],
        signals: [
          { x: 260, y: 135, dim: "merge",
            title: "Branches diverge by design",
            plainTitle: "The copies stop matching each other",
            fix: "What you tested is not what you promote. Ruthless promotion discipline — or leave the model.",
            plainFix: "What you tested is not exactly what goes live — the copies drift apart over time.",
            boost: 20 },
          { x: 650, y: 205, dim: "merge",
            title: "Back-promotion tax",
            plainTitle: "Fixes must also travel backwards",
            fix: "Hotfixes and env-only changes flow backward through every branch; past ~3 teams it's a standing job.",
            plainFix: "Urgent fixes made near the top must be re-applied to every copy below — a standing job for someone.",
            boost: 15 },
          { x: 860, y: 275, dim: "coord",
            title: "Change ripples through the full chain",
            plainTitle: "Changes crawl through the whole chain",
            fix: "Lead time is the sum of every hop; batch sizes grow to compensate, raising risk further.",
            plainFix: "Every change waits at every hop, so teams batch changes up — which makes each release riskier." },
        ],
        deploySources: [100, 170, 240, 310],
        captions: () => [
          { x: 745, y: 345, lines: ["each copy drifts apart;", "fixes travel backwards too"], lx: 655, ly: 210 },
        ],
        trafficY: [100, 170, 240, 310],
      };
  }
}

const KIND_STYLE: Record<Branch["kind"] | "risk" | "promo", string> = {
  main: 'stroke="var(--track-main)" stroke-width="3.5"',
  long: 'stroke="var(--track-long)" stroke-width="2.5"',
  feature: 'stroke="var(--track-feat)" stroke-width="1.5"',
  risk: 'stroke="var(--sig-red)" stroke-width="1.8" stroke-dasharray="6 5"',
  promo: 'stroke="var(--track-feat)" stroke-width="1.5"',
};

export interface RenderedSignal extends Signal { score: number; n: number; }

export function renderTopology(
  host: HTMLElement,
  cfg: Config,
  scores: Scores,
  ctx: ClientContext | null,
  audience: Audience
): { signals: RenderedSignal[]; flow: FlowLane[] } {
  const t = topologyFor(cfg.strategy, cfg);
  const plain = audience === "plain";

  const gDiags: string[] = [];
  for (const d of t.diags) {
    gDiags.push(`<path d="${d.d}" fill="none" ${KIND_STYLE[d.kind]} marker-end="url(#arr)" stroke-linecap="round"/>`);
  }

  /*
   * Name the feature stubs once, as a group.
   *
   * They were drawn as anonymous diagonals, so "where are the feature
   * branches?" was a fair question — the legend called them "team work" and
   * nothing on the board said one stub is one team's branch. Labelling each
   * would clutter; labelling the set says it once. Position is read off the
   * first stub, which stubDiags always emits as `M<x> <y> ...`.
   */
  const gTracks: string[] = [];
  for (const b of t.branches) {
    gTracks.push(`<line x1="${b.x1}" y1="${b.y}" x2="${b.x2}" y2="${b.y}" ${KIND_STYLE[b.kind]} stroke-linecap="round"/>`);
    gTracks.push(`<text x="${b.x1 + 2}" y="${b.y - 12}" class="tk-label">${plain ? b.plain : b.label}</text>`);
  }

  // Stations, gates and the workspace all come from the platform pack.
  const pack = platformOr(cfg.runtime);
  const stations = stationsOf(pack);
  const g = stationGeom(stations.length);

  // deploySources was authored against 4 stations; map proportionally when the
  // pack declares a different number so the last station still feeds from the
  // production-most branch.
  const srcFor = (i: number) => {
    const src = t.deploySources;
    if (stations.length === 1) return src[src.length - 1];
    const j = Math.round((i * (src.length - 1)) / (stations.length - 1));
    return src[Math.min(src.length - 1, Math.max(0, j))];
  };

  const gDeploys: string[] = [];
  stations.forEach((_, i) => {
    gDeploys.push(
      `<line x1="${g.c[i]}" y1="${srcFor(i) + 8}" x2="${g.c[i]}" y2="${EY - 8}" stroke="var(--track-feat)" stroke-width="1.2" stroke-dasharray="5 5" marker-end="url(#arr)"/>`
    );
  });

  const annos = new Map((ctx?.annotations ?? []).map((a) => [a.target.toLowerCase(), a.text]));
  const gEnvs: string[] = [];
  stations.forEach((st, i) => {
    const anno = annos.get(st.label.toLowerCase().split(" ")[0]) ?? annos.get(st.id.toLowerCase());
    const subtitle = anno ?? (plain ? st.plainQueue : st.queue);
    // ~6.6px per character at 11px Space Mono, minus 14px of padding.
    const maxChars = Math.max(12, Math.floor((g.w - 14) / 6.6));
    const subLines = wrapText(subtitle, maxChars, 2);
    const titleLines = wrapText(plain ? st.plain : st.label, Math.floor((g.w - 14) / 7.4), 1);
    gEnvs.push(`<g>
      <rect x="${g.x[i]}" y="${EY}" width="${g.w}" height="${EH}" rx="8" class="env-box${anno ? " env-annotated" : ""}${st.kind === "prod" ? " env-prod" : ""}"/>
      <text x="${g.c[i]}" y="${EY + 22}" text-anchor="middle" class="env-title">${esc(titleLines[0] ?? "")}</text>
      ${subLines
        .map((ln, k) => `<text x="${g.c[i]}" y="${EY + 42 + k * 14}" text-anchor="middle" class="env-sub">${esc(ln)}</text>`)
        .join("")}
    </g>`);
  });

  // Workspace: where work starts, drawn left of the tracks and feeding the
  // earliest branch. This is the first place a queue forms (waiting for a
  // sandbox or a namespace) and the old board couldn't show it at all.
  const ws = workspaceOf(pack);
  // The branch the workspace arrow points at, and the x every "starts at the
  // edge" branch shares. A branch at this x runs from the beginning of the
  // board; anything further right was cut from another branch partway along.
  const entry = t.branches.reduce((a, b) => (b.x1 < a.x1 ? b : a));
  const originX = entry.x1;
  const gFlow: string[] = [];
  if (ws) {
    const ys = t.branches.map((b) => b.y);
    const wsY = (Math.min(...ys) + Math.max(...ys)) / 2;
    gFlow.push(`<g class="workspace">
      <rect x="${WS_X}" y="${wsY - 46}" width="${WS_W}" height="92" rx="8" class="ws-box"/>
      <text x="${WS_X + WS_W / 2}" y="${wsY - 16}" text-anchor="middle" class="ws-title">${esc(plain ? "Team" : "Workspace")}</text>
      <text x="${WS_X + WS_W / 2}" y="${wsY + 2}" text-anchor="middle" class="ws-title">${esc(plain ? "workspace" : ws.label.split(" / ")[0])}</text>
      <text x="${WS_X + WS_W / 2}" y="${wsY + 24}" text-anchor="middle" class="ws-sub">${esc(plain ? "where work starts" : "work starts here")}</text>
      <line x1="${WS_X + WS_W + 6}" y1="${wsY}" x2="${entry.x1 - 6}" y2="${entry.y}" stroke="var(--track-feat)" stroke-width="1.4" stroke-dasharray="4 4" marker-end="url(#arr)"/>
    </g>`);
  }

  // Gates cross every track: a change on any line passes through them.
  const gates = gatesOf(pack);
  const trackBot = Math.max(...t.branches.map((b) => b.y)) + 26;
  // Drawn like a signal gantry: the line crosses every track, the label hangs
  // above the whole band so it can't collide with branch labels or captions.
  const GANTRY_Y = 30;
  gates.forEach((gt, i) => {
    const gx = 128 + i * 86;
    // A gate used to render its name and nothing else, which left the most
    // consequential stage on a Salesforce board unexplained. It now says what
    // waits there, exactly as a station does.
    const gWhy = wrapText(plain ? gt.plainQueue : gt.queue, 30, 2);
    gFlow.push(`<g class="gate">
      <line x1="${gx}" y1="${GANTRY_Y + 8}" x2="${gx}" y2="${trackBot}" class="gate-line"/>
      <text x="${gx}" y="${GANTRY_Y}" text-anchor="middle" class="gate-label">${esc(plain ? gt.plain : gt.label)}</text>
      ${gWhy
        .map((ln, k) => `<text x="${gx}" y="${GANTRY_Y + 13 + k * 11}" text-anchor="middle" class="gate-why">${esc(ln)}</text>`)
        .join("")}
    </g>`);
  });

  const stubs = t.diags
    .filter((d) => d.kind === "feature")
    .map((d) => /^M([\d.]+) ([\d.]+)/.exec(d.d))
    .filter((m): m is RegExpExecArray => !!m)
    .map((m) => ({ x: Number(m[1]), y: Number(m[2]) }));

  const gStubLabel: string[] = [];
  if (stubs.length) {
    // Centre the label over the run of stubs rather than pinning it to the
    // first: on the release board the first stub sits within a dozen pixels of
    // the gate, and a left-anchored label lands on top of the gate's text.
    const sy = stubs[0].y;
    const label = plain ? "one line per team \u2014 short-lived" : "feature branches, one per team";
    // ~5.4px per character at 10px mono, and the gate block is ~30 characters
    // of 9.5px mono centred on the gate line.
    const halfLabel = (label.length * 5.4) / 2;
    const gateHalf = (30 * 5.2) / 2;
    let sx = (Math.min(...stubs.map((v) => v.x)) + Math.max(...stubs.map((v) => v.x))) / 2 + 26;
    for (const gx of gates.map((_, i) => 128 + i * 86)) {
      if (Math.abs(gx - sx) < halfLabel + gateHalf + 12) sx = gx + gateHalf + halfLabel + 14;
    }

    const branchYs = t.branches.map((b) => b.y);
    const nearest = branchYs.reduce((a, b) => (Math.abs(b - sy) < Math.abs(a - sy) ? b : a));
    const above = sy < nearest;
    gStubLabel.push(
      `<text x="${sx}" y="${above ? sy - 10 : sy + 16}" text-anchor="middle" class="stub-label">${esc(label)}</text>`
    );
  }

  const sharedIdx = Math.max(0, stations.indexOf(sharedStation(pack)));
  const signals: RenderedSignal[] = t.signals.map((s, i) => ({
    ...s,
    x: s.atStation ? g.c[s.atStation === "prod" ? stations.length - 1 : sharedIdx] : s.x,
    n: i + 1,
    score: Math.min(100, scores[s.dim] + (s.boost ?? 0)),
  }));
  const gSignals: string[] = [];
  for (const s of signals) {
    const a = aspect(s.score);
    // A printed mark, not a lamp: the disc darkens with severity and the post
    // thickens with it, so the level reads without relying on colour at all.
    gSignals.push(`<g class="signal" role="img" aria-label="Signal ${s.n}: ${a.label}">
      <line x1="${s.x}" y1="${s.y - 12}" x2="${s.x}" y2="${s.y - 30}" stroke="var(--track-feat)" stroke-width="${1 + a.level * 0.5}"/>
      <circle cx="${s.x}" cy="${s.y - 40}" r="11" fill="${a.fill}" stroke="${a.line}" stroke-width="${1 + a.level * 0.4}" class="lamp"/>
      <text x="${s.x}" y="${s.y - 40}" text-anchor="middle" dominant-baseline="central" class="sig-num" fill="${a.text}">${s.n}</text>
    </g>`);
  }

  const gCaptions: string[] = [];
  if (plain) {
    for (const c of t.captions(pack, g)) {
      gCaptions.push(`<g class="caption">
        <line x1="${c.x}" y1="${c.y - 26}" x2="${c.lx}" y2="${c.ly}" class="cap-leader"/>
        <text x="${c.x}" y="${c.y - 10}" text-anchor="middle" class="cap-text">${c.lines[0]}</text>
        <text x="${c.x}" y="${c.y + 8}" text-anchor="middle" class="cap-text">${c.lines[1]}</text>
      </g>`);
    }
  }

  host.innerHTML = `<svg viewBox="${WS_X - 12} 0 ${W - WS_X + 12} ${H}" role="img" aria-label="Branch topology for ${cfg.strategy} strategy mapped to environments, with contention signals">
    <defs><marker id="arr" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M2 1L8 5L2 9" fill="none" stroke="context-stroke" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></marker></defs>
    <g id="g-flows">${gDiags.join("")}${gStubLabel.join("")}</g>
    <g id="g-tracks">${gTracks.join("")}</g>
    <g id="g-flow">${gFlow.join("")}</g>
    <g id="g-deploys">${gDeploys.join("")}</g>
    <g id="g-envs">${gEnvs.join("")}</g>
    <g id="g-signals">${gSignals.join("")}</g>
    <g id="g-captions">${gCaptions.join("")}</g>
    <g id="traffic"></g>
  </svg>`;

  // Flow lanes: what a change actually passes through, in order. Service time
  // scales with the contention score for that stage's dimension, so a loaded
  // board serves changes more slowly and the queue behind each stop grows.
  const serviceOf = (dim: Dim, weight: number) =>
    170 * (0.45 + 1.5 * (scores[dim] / 100)) * (0.55 + weight);

  const laneGates: FlowStop[] = gates.map((gt, i) => ({
    id: gt.id,
    x: 128 + i * 86,
    kind: "gate",
    service: serviceOf(gt.dim, gt.weight),
    servers: gt.servers,
    label: plain ? gt.plain : gt.label,
  }));

  const flow: FlowLane[] = t.trafficY.map((y) => {
    const branch = t.branches.find((b) => b.y === y)!;
    // Stations this lane actually feeds, so a change ends somewhere real.
    const mine = stations
      .map((st, i) => ({ st, i }))
      .filter(({ i }) => Math.abs(srcFor(i) - y) < 6)
      .map(({ st, i }) => ({
        id: st.id,
        x: g.c[i],
        y: EY,
        kind: "station" as const,
        service: serviceOf(st.dim, st.weight),
        servers: st.servers,
        label: plain ? st.plain : st.label,
      }));
    return {
      y,
      /*
       * Branches that run from the beginning of the board start back at the
       * workspace, where a queue behind the first gate has room to stack. A
       * branch cut from another one — a release copy taken off main partway
       * along — starts where its own track starts, or changes appear to
       * travel from a point on the board that does not exist.
       */
      x1: ws && branch.x1 === originX ? WS_X + WS_W + 8 : branch.x1 + 10,
      x2: branch.x2 - 10,
      gates: laneGates.filter((gt) => gt.x > branch.x1 && gt.x < branch.x2),
      stations: mine.length ? mine : [],
    };
  });

  return { signals, flow };
}

export interface WalkStep { focus: string; title: string; text: string; }

export function walkthroughSteps(strategy: Strategy): WalkStep[] {
  const perStrategy: Record<Strategy, string> = {
    trunk: "Here every team feeds one shared line continuously — small changes, joined often.",
    release: "Here a frozen copy is made for each release, and fixes get hand-carried across the gap.",
    gitflow: "Here finished work parks in a holding area and merges in big batches.",
    envbr: "Here each environment has its own long-lived copy, and changes crawl down the chain.",
  };
  return [
    { focus: "g-tracks", title: "The lines are streams of work",
      text: `Each horizontal line is a stream your teams work on. The brightest line is the single source of truth. ${perStrategy[strategy]}` },
    { focus: "g-flows", title: "Arrows are work moving between streams",
      text: "Solid arrows are the normal path — work joining in or being promoted. Dashed red arrows are risky, manual hand-carried moves." },
    { focus: "g-envs", title: "Boxes are your environments",
      text: "Left to right: where teams build, quality checks, the final business check, and live — where your customers are." },
    { focus: "g-deploys", title: "Which stream feeds which environment",
      text: "The dashed vertical lines show which stream of work each environment receives. Notice: everything converges on live." },
    { focus: "g-signals", title: "Lamps are where work waits",
      text: "Numbered lamps mark the queues. Green is flowing, amber means queues are forming, red means work is stuck. The list below the board explains each one." },
    { focus: "traffic", title: "Dots are changes trying to ship",
      text: "Each moving dot is a change a team wants to deliver. Add teams with the slider and watch them bunch up behind the red lamps — that bunching is the cost." },
  ];
}
