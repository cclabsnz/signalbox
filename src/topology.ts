import type { Config, Scores, Strategy, ClientContext, Dim } from "./engine";
import { aspect } from "./engine";
import { esc } from "./util";

const W = 960;
const H = 470;
const EX = [70, 300, 530, 760];
const EW = 190;
const EY = 380;
const EH = 62;
const EC = EX.map((x) => x + EW / 2);

export type Audience = "plain" | "expert";

interface Branch { label: string; plain: string; y: number; x1: number; x2: number; kind: "main" | "long" | "feature"; }
interface Diag { d: string; kind: "long" | "feature" | "risk" | "promo"; }
interface Signal {
  x: number; y: number; dim: Dim;
  title: string; fix: string;
  plainTitle?: string; plainFix?: string;
  boost?: number;
}
interface Deploy { x: number; fromY: number; }
interface Caption { x: number; y: number; lines: [string, string]; lx: number; ly: number; }

export interface Topology {
  branches: Branch[];
  diags: Diag[];
  signals: Signal[];
  deploys: Deploy[];
  captions: Caption[];
  envs: (cfg: Config) => Array<[string, string, string]>;
  trafficY: number[];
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
          { x: EC[2] + 80, y: EY - 12, dim: "env",
            title: "Shared UAT is the single file line",
            plainTitle: "One final check for everyone",
            fix: "Shift verification left into QA and automation; slot-based UAT calendar.",
            plainFix: "Catch more earlier with automated checks, and book the final check like a shared meeting room." },
          { x: EC[3], y: 300, dim: "deploy",
            title: "Prod deploy train",
            plainTitle: "Shipping to live happens in scheduled trains",
            fix: "Small frequent releases so no single train carries much risk.",
            plainFix: "Ship small and often — a small train that derails is a small problem." },
        ],
        deploys: [
          { x: EC[0], fromY: 200 }, { x: EC[1], fromY: 200 },
          { x: EC[2], fromY: 200 }, { x: EC[3], fromY: 200 },
        ],
        captions: [
          { x: 280, y: 262, lines: ["all teams' work joins", "this one shared line"], lx: 300, ly: 206 },
          { x: 520, y: 322, lines: ["everything still funnels", "through one final check"], lx: 660, ly: 374 },
        ],
        envs: (c) => [
          ["Dev", `${c.teams} sandboxes / scratch`, "where teams build"],
          ["QA", "deploys from main", "quality checks"],
          ["UAT", "shared, sequential", "final business check"],
          ["Prod", "single org", "live — customers here"],
        ],
        trafficY: [200],
      };
    case "release":
      return {
        branches: [
          { label: "main", plain: "shared main line", y: 130, x1: 80, x2: 900, kind: "main" },
          { label: "release/2026.08", plain: "frozen release copy", y: 230, x1: 300, x2: 900, kind: "long" },
        ],
        diags: [
          ...stubDiags([140, 320].slice(0, Math.min(N, 2)), 70, 126),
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
          { x: EC[2] + 80, y: EY - 12, dim: "env",
            title: "UAT forces a shared cadence",
            plainTitle: "One test calendar for every programme",
            fix: "This is where different program cadences collide; decouple with QA depth or slot booking.",
            plainFix: "Programmes that want different release rhythms are forced onto one shared calendar here." },
          { x: 860, y: 108, dim: "coord",
            title: "Release must merge back to main",
            plainTitle: "The copy must be folded back in, or truth drifts",
            fix: "Automate the back-merge on release close so main never drifts behind prod.",
            plainFix: "If the frozen copy isn't folded back after release, the next release starts from stale truth." },
        ],
        deploys: [
          { x: EC[0], fromY: 130 }, { x: EC[1], fromY: 230 },
          { x: EC[2], fromY: 230 }, { x: EC[3], fromY: 230 },
        ],
        captions: [
          { x: 510, y: 278, lines: ["fixes are hand-carried across", "the gap — risky in Salesforce"], lx: 455, ly: 236 },
        ],
        envs: () => [
          ["Dev", "feature work", "where teams build"],
          ["QA", "per release branch", "quality checks"],
          ["UAT", "shared cadence", "final business check"],
          ["Prod", "from release", "live — customers here"],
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
          ...stubDiags([140, 260].slice(0, Math.min(N, 2)), 285, 226),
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
          { x: EC[2] + 80, y: EY - 12, dim: "env",
            title: "UAT still queues across teams",
            plainTitle: "Everyone still queues for one final check",
            fix: "The branch structure never removes the shared-org bottleneck.",
            plainFix: "No branching structure removes the shared final check — it only adds queues in front of it." },
        ],
        deploys: [
          { x: EC[0], fromY: 285 }, { x: EC[1], fromY: 220 },
          { x: EC[2], fromY: 165 }, { x: EC[3], fromY: 110 },
        ],
        captions: [
          { x: 510, y: 258, lines: ["finished work parks here,", "then merges in big batches"], lx: 435, ly: 226 },
        ],
        envs: () => [
          ["Dev", "feature work", "where teams build"],
          ["SIT / QA", "from develop", "quality checks"],
          ["UAT", "from release", "final business check"],
          ["Prod", "from main", "live — customers here"],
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
        deploys: [
          { x: EC[0], fromY: 100 }, { x: EC[1], fromY: 170 },
          { x: EC[2], fromY: 240 }, { x: EC[3], fromY: 310 },
        ],
        captions: [
          { x: 745, y: 345, lines: ["each copy drifts apart;", "fixes travel backwards too"], lx: 655, ly: 210 },
        ],
        envs: () => [
          ["Dev sandbox", "pinned to dev", "where teams build"],
          ["QA sandbox", "pinned to qa", "quality checks"],
          ["UAT sandbox", "pinned to uat", "final business check"],
          ["Prod", "pinned to main", "live — customers here"],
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
): { signals: RenderedSignal[]; trafficPaths: Array<{ y: number; x1: number; x2: number; holdX: number; score: number }> } {
  const t = topologyFor(cfg.strategy, cfg);
  const plain = audience === "plain";

  const gDiags: string[] = [];
  for (const d of t.diags) {
    gDiags.push(`<path d="${d.d}" fill="none" ${KIND_STYLE[d.kind]} marker-end="url(#arr)" stroke-linecap="round"/>`);
  }

  const gTracks: string[] = [];
  for (const b of t.branches) {
    gTracks.push(`<line x1="${b.x1}" y1="${b.y}" x2="${b.x2}" y2="${b.y}" ${KIND_STYLE[b.kind]} stroke-linecap="round"/>`);
    gTracks.push(`<text x="${b.x1 + 2}" y="${b.y - 12}" class="tk-label">${plain ? b.plain : b.label}</text>`);
  }

  const gDeploys: string[] = [];
  for (const d of t.deploys) {
    gDeploys.push(
      `<line x1="${d.x}" y1="${d.fromY + 8}" x2="${d.x}" y2="${EY - 8}" stroke="var(--track-feat)" stroke-width="1.2" stroke-dasharray="5 5" marker-end="url(#arr)"/>`
    );
  }

  const envs = t.envs(cfg);
  const annos = new Map((ctx?.annotations ?? []).map((a) => [a.target.toLowerCase(), a.text]));
  const gEnvs: string[] = [];
  envs.forEach(([title, sub, plainSub], i) => {
    const anno = annos.get(title.toLowerCase().split(" ")[0]);
    const subtitle = anno ?? (plain ? plainSub : sub);
    gEnvs.push(`<g>
      <rect x="${EX[i]}" y="${EY}" width="${EW}" height="${EH}" rx="8" class="env-box${anno ? " env-annotated" : ""}"/>
      <text x="${EC[i]}" y="${EY + 25}" text-anchor="middle" class="env-title">${title}</text>
      <text x="${EC[i]}" y="${EY + 46}" text-anchor="middle" class="env-sub">${esc(subtitle)}</text>
    </g>`);
  });

  const signals: RenderedSignal[] = t.signals.map((s, i) => ({
    ...s,
    n: i + 1,
    score: Math.min(100, scores[s.dim] + (s.boost ?? 0)),
  }));
  const gSignals: string[] = [];
  for (const s of signals) {
    const a = aspect(s.score);
    gSignals.push(`<g class="signal">
      <line x1="${s.x}" y1="${s.y - 12}" x2="${s.x}" y2="${s.y - 30}" stroke="var(--track-feat)" stroke-width="1.5"/>
      <circle cx="${s.x}" cy="${s.y - 40}" r="11" fill="${a.color}" class="lamp"/>
      <text x="${s.x}" y="${s.y - 40}" text-anchor="middle" dominant-baseline="central" class="sig-num">${s.n}</text>
    </g>`);
  }

  const gCaptions: string[] = [];
  if (plain) {
    for (const c of t.captions) {
      gCaptions.push(`<g class="caption">
        <line x1="${c.x}" y1="${c.y - 26}" x2="${c.lx}" y2="${c.ly}" class="cap-leader"/>
        <text x="${c.x}" y="${c.y - 10}" text-anchor="middle" class="cap-text">${c.lines[0]}</text>
        <text x="${c.x}" y="${c.y + 8}" text-anchor="middle" class="cap-text">${c.lines[1]}</text>
      </g>`);
    }
  }

  host.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Branch topology for ${cfg.strategy} strategy mapped to environments, with contention signals">
    <defs><marker id="arr" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M2 1L8 5L2 9" fill="none" stroke="context-stroke" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></marker></defs>
    <g id="g-flows">${gDiags.join("")}</g>
    <g id="g-tracks">${gTracks.join("")}</g>
    <g id="g-deploys">${gDeploys.join("")}</g>
    <g id="g-envs">${gEnvs.join("")}</g>
    <g id="g-signals">${gSignals.join("")}</g>
    <g id="g-captions">${gCaptions.join("")}</g>
    <g id="traffic"></g>
  </svg>`;

  const trafficPaths = t.trafficY.map((y) => {
    const branch = t.branches.find((b) => b.y === y)!;
    const sigOnLine = signals.filter((s) => Math.abs(s.y - y) < 6).sort((a, b) => a.x - b.x)[0];
    return {
      y,
      x1: branch.x1 + 10,
      x2: branch.x2 - 10,
      holdX: sigOnLine ? sigOnLine.x - 16 : branch.x2 - 40,
      score: sigOnLine ? sigOnLine.score : scores.total,
    };
  });

  return { signals, trafficPaths };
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
