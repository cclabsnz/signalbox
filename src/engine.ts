import { platformOr } from "./platforms";

export type Strategy = "trunk" | "release" | "gitflow" | "envbr";
export type RepoModel = "mono" | "multi" | "hybrid";
export type Mitigation = "mq" | "pkg" | "own" | "scratch" | "flags";

/**
 * Coupling now comes from the platform pack, which also describes the whole
 * flow. The three original runtime ids are preserved as pack ids so board
 * links already in circulation keep resolving — see src/platforms.ts.
 */
export const couplingOf = (platformId: string): number => platformOr(platformId).coupling;

export interface Config {
  strategy: Strategy;
  repo: RepoModel;
  teams: number;
  runtime: string;
  mitigations: Set<Mitigation>;
}

export interface Scores {
  merge: number;
  deploy: number;
  env: number;
  coord: number;
  total: number;
  /** Uncompressed values; above 100 means the dimension is past the scale. */
  raw: Record<Dim, number>;
  verdict: { label: string; tone: "green" | "amber" | "red" };
  bottleneck: keyof Pick<Scores, "merge" | "deploy" | "env" | "coord">;
}

export type Dim = "merge" | "deploy" | "env" | "coord";

export const DIM_META: Record<Dim, { label: string; desc: string }> = {
  merge: { label: "Merge / integration", desc: "Conflicts, rebases, back-promotion" },
  deploy: { label: "Deploy", desc: "Shared runtime collisions, deploy queue" },
  env: { label: "Environment", desc: "Sandbox and test env queuing" },
  coord: { label: "Coordination", desc: "Release trains, cross-team sync" },
};

const BRANCH_FACTORS: Record<Strategy, Record<Dim, number>> = {
  trunk: { merge: 1.0, deploy: 1.0, env: 0.9, coord: 1.0 },
  release: { merge: 1.6, deploy: 1.45, env: 1.2, coord: 1.5 },
  gitflow: { merge: 2.2, deploy: 1.7, env: 1.5, coord: 2.0 },
  envbr: { merge: 2.8, deploy: 2.1, env: 2.0, coord: 2.3 },
};

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

function repoFactors(repo: RepoModel, c: number): Record<Dim, number> {
  switch (repo) {
    case "mono":
      return { merge: 1.25, deploy: 0.95, env: 1.0, coord: 0.9 };
    case "multi":
      return { merge: 0.7, deploy: lerp(0.7, 1.5, c), env: 1.1, coord: 1.0 + 0.35 * c };
    case "hybrid":
      return { merge: 0.95, deploy: 0.8, env: 1.0, coord: 1.0 };
  }
}

export interface ClientContext {
  version: 1;
  name: string;
  confidential?: boolean;
  defaults?: Partial<{
    teams: number;
    strategy: Strategy;
    repo: RepoModel;
    runtime: string;
    mitigations: Mitigation[];
  }>;
  constraints?: Array<{
    id: string;
    label: string;
    affects: Partial<Record<Dim, number>>;
    note?: string;
  }>;
  annotations?: Array<{ target: string; text: string }>;
}

export function validateContext(raw: unknown): ClientContext {
  const c = raw as ClientContext;
  if (!c || typeof c !== "object") throw new Error("Not a JSON object");
  if (c.version !== 1) throw new Error("Unsupported context version — expected version: 1");
  if (typeof c.name !== "string" || !c.name.trim()) throw new Error("Context needs a name");
  for (const k of c.constraints ?? []) {
    if (!k.id || !k.label || typeof k.affects !== "object")
      throw new Error(`Constraint "${k.id ?? "?"}" needs id, label, affects`);
  }
  return c;
}

/** Where the aspect scale turns to danger; also where the soft ceiling begins. */
const SOFT_KNEE = 70;

/**
 * Squash values toward 100 instead of clipping at it.
 *
 * Hard-clipping destroyed discrimination exactly where the argument matters
 * most: at ten teams on a shared org, deploy computed to 127 and coordination
 * to 103, and both rendered as 100 — so a materially worse board looked
 * identical to a merely bad one, and the board went quiet above roughly eight
 * teams.
 *
 * Below the danger threshold nothing changes at all, so every board that was
 * not already pinned scores exactly as before. Above it, values approach 100
 * asymptotically and stay ordered: 127 and 103 are distinguishable again.
 */
export function softCeiling(v: number): number {
  if (v <= SOFT_KNEE) return v;
  const span = 100 - SOFT_KNEE;
  return SOFT_KNEE + span * (1 - Math.exp(-(v - SOFT_KNEE) / span));
}

export function computeScores(cfg: Config, ctx: ClientContext | null): Scores {
  const T = cfg.teams;
  const c = couplingOf(cfg.runtime);
  const bf = BRANCH_FACTORS[cfg.strategy];
  const rf = repoFactors(cfg.repo, c);
  const m = cfg.mitigations;

  let merge = (6.5 * Math.pow(T, 1.35) * bf.merge * rf.merge) / 3.2;
  let deploy = (8 * Math.pow(T, 1.3) * bf.deploy * rf.deploy * (0.3 + 0.7 * c)) / 3.2;
  let env = (8 * Math.pow(T, 1.15) * bf.env * rf.env) / 2.6;
  let coord = (6 * Math.pow(T, 1.25) * bf.coord * rf.coord) / 2.8;

  if (m.has("mq")) { merge *= 0.55; coord *= 0.9; }
  if (m.has("pkg")) { merge *= 0.85; deploy *= 0.55; coord *= 0.85; }
  if (m.has("own")) { merge *= 0.75; deploy *= 0.8; }
  if (m.has("scratch")) { env *= 0.5; }
  if (m.has("flags")) { deploy *= 0.75; merge *= 0.9; coord *= 0.9; }

  const vals: Record<Dim, number> = { merge, deploy, env, coord };
  for (const k of ctx?.constraints ?? []) {
    for (const [dim, mult] of Object.entries(k.affects) as [Dim, number][]) {
      vals[dim] *= mult;
    }
  }

  const shown = (v: number) => Math.min(100, Math.round(softCeiling(v)));
  const out = {
    merge: shown(vals.merge),
    deploy: shown(vals.deploy),
    env: shown(vals.env),
    coord: shown(vals.coord),
  };
  // Kept so the board can mark a dimension as past the end of its scale rather
  // than quietly presenting a compressed number as if it were the real one.
  const raw: Record<Dim, number> = {
    merge: Math.round(vals.merge),
    deploy: Math.round(vals.deploy),
    env: Math.round(vals.env),
    coord: Math.round(vals.coord),
  };
  const total = Math.round((out.merge + out.deploy + out.env + out.coord) / 4);
  const dims: Dim[] = ["merge", "deploy", "env", "coord"];
  const bottleneck = dims.reduce((a, b) => (out[b] > out[a] ? b : a));

  let verdict: Scores["verdict"];
  if (total < 32) verdict = { label: "Line clear — scales", tone: "green" };
  else if (total < 52) verdict = { label: "Scales with discipline", tone: "amber" };
  else if (total < 70) verdict = { label: "Fragile past this point", tone: "amber" };
  else verdict = { label: "Contention wall", tone: "red" };

  return { ...out, raw, total, verdict, bottleneck };
}

export function aspect(v: number): { color: string; label: string } {
  if (v < 30) return { color: "var(--sig-green)", label: "clear" };
  if (v < 50) return { color: "var(--sig-amber)", label: "caution" };
  if (v < 70) return { color: "var(--sig-red2)", label: "serious" };
  return { color: "var(--sig-red)", label: "danger" };
}

export const PLAIN_DIM_META: Record<Dim, { label: string; desc: string }> = {
  merge: { label: "Waiting to combine work", desc: "Teams' changes queue to be joined together" },
  deploy: { label: "Waiting to ship", desc: "Finished work queues to reach shared systems" },
  env: { label: "Waiting for test environments", desc: "Teams queue for shared testing space" },
  coord: { label: "Time lost to coordination", desc: "Meetings, release planning, chasing dependencies" },
};

export const STRATEGY_PLAIN: Record<Strategy, string> = {
  trunk: "one shared line, small frequent changes",
  release: "a frozen copy made for each release",
  gitflow: "multiple long-lived holding branches",
  envbr: "a separate copy per environment",
};

export interface ImpactInputs {
  teamSize: number;
  dayRate: number;
  workDays: number;
}

export interface Impact {
  lostPct: number;
  engDaysPerMonth: number;
  costPerMonth: number;
  people: number;
}

export const WASTE_CEILING = 0.35;

export function computeImpact(cfg: Config, s: Scores, inp: ImpactInputs): Impact {
  const people = cfg.teams * inp.teamSize;
  const lostFraction = (s.total / 100) * WASTE_CEILING;
  const engDaysPerMonth = Math.round(people * inp.workDays * lostFraction);
  return {
    lostPct: Math.round(lostFraction * 100),
    engDaysPerMonth,
    costPerMonth: Math.round(engDaysPerMonth * inp.dayRate),
    people,
  };
}

export function execSummary(cfg: Config, _s: Scores, im: Impact): string {
  return `At ${cfg.teams} team${cfg.teams > 1 ? "s" : ""} with ${STRATEGY_PLAIN[cfg.strategy]}, roughly ${im.lostPct}% of engineering capacity goes to waiting and coordinating — about ${im.engDaysPerMonth.toLocaleString()} engineer-days (≈ $${im.costPerMonth.toLocaleString()}) every month.`;
}

/** An insight plus the concept ids that back it — see src/concepts.ts. */
export interface Insight {
  text: string;
  concepts: string[];
}

export function insights(cfg: Config, s: Scores, ctx: ClientContext | null): Insight[] {
  const out: Insight[] = [];
  const m = cfg.mitigations;
  const c = couplingOf(cfg.runtime);
  const add = (text: string, ...concepts: string[]) => out.push({ text, concepts });

  if (cfg.repo === "multi" && c === 1)
    add(
      "Multi-repo does not partition a single org. Repos merge cleanly while profiles, layouts, and flexipages still collide at deploy time — contention moves from Git, where you can see it, to the deploy queue, where you can't.",
      "conways-law", "fracture-planes"
    );
  if (cfg.strategy === "envbr")
    add(
      "Long-lived environment branches guarantee divergence. Back-promotion becomes a standing job past roughly three teams, and every hotfix must land in every branch.",
      "short-lived-branches", "conways-law"
    );
  if (cfg.strategy === "gitflow" && cfg.teams >= 4)
    add(
      "GitFlow integration pain scales roughly with the square of team count — every long-lived branch is deferred merging, with interest.",
      "queueing-utilisation", "short-lived-branches"
    );
  if (cfg.strategy === "release" && !m.has("own"))
    add(
      "Release branches over shared Salesforce metadata mean component cherry-picking — an ownership map is the minimum to make that survivable.",
      "team-api", "fracture-planes"
    );
  if (cfg.strategy === "trunk" && !m.has("mq") && cfg.teams >= 5)
    add(
      "Trunk-based at this scale needs a merge queue with CI gating — otherwise trunk itself becomes the queue.",
      "batch-size", "queueing-utilisation"
    );
  if (!m.has("pkg") && cfg.teams >= 4 && c >= 0.55)
    add(
      "Modularising the metadata (unlocked packages, clear domain boundaries) is the only lever that structurally reduces deploy contention while teams share an org.",
      "loose-coupling", "fracture-planes", "coupling-cohesion"
    );
  if (s.env >= 50 && !m.has("scratch"))
    add(
      "Shared sandboxes are a hidden serialization point — scratch org pools or per-team dev sandboxes relieve the queue without adding long-lived branches.",
      "deployment-pipeline", "wip-limits"
    );
  if (cfg.teams >= 7 && s.coord >= 45)
    add(
      "Past roughly this size, coordination stops being a scheduling problem and becomes a cognitive load problem — more ceremony raises the cost rather than lowering it.",
      "cognitive-load", "x-as-a-service"
    );
  for (const k of ctx?.constraints ?? []) {
    if (k.note) add(`${k.label}: ${k.note}`);
  }
  if (s.total < 32)
    add(
      "This shape scales. Protect it: keep branches short-lived, deploys small and frequent, and resist adding long-lived branches when pressure rises.",
      "short-lived-branches", "batch-size"
    );
  if (out.length === 0)
    add("A workable middle ground — the risk is drift. Revisit whenever team count or release cadence changes.");
  return out.slice(0, 5);
}
