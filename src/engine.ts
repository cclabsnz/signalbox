import { gatesOf, platformOr, stationsOf, workspaceOf } from "./platforms";
import { communicationPaths } from "./queue";
import {
  DEFAULT_PARAMS, SCORE_REFERENCE, conflictProbability, deployStreams,
  conflictCost, integrationPoints, stageWait, waitToScore, type ModelParams,
} from "./model";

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
  /** Predicted waits in hours, from which the scores are derived. */
  waits: Waits;
  /** Stage ids whose arrival rate exceeds capacity — the queue never settles. */
  overloaded: string[];
  /**
   * Dimensions fed by at least one over-capacity stage. Their `waits` figure is
   * a backlog-clearing time, not a wait that anything converges on, so the
   * board must not present it as one.
   */
  strained: Record<Dim, boolean>;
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

/** Predicted waits behind the score, in hours — the externally meaningful part. */
export interface Waits {
  merge: number;
  deploy: number;
  env: number;
  coord: number;
}

export function computeScores(
  cfg: Config,
  ctx: ClientContext | null,
  p: ModelParams = DEFAULT_PARAMS
): Scores {
  const T = Math.max(1, cfg.teams);
  const c = couplingOf(cfg.runtime);
  const pack = platformOr(cfg.runtime);
  const m = cfg.mitigations;

  // Arrivals, per hour, so every wait comes out in hours.
  const perWeek = T * p.changesPerTeamWeek;
  const lambda = perWeek / p.hoursPerWeek;

  /* --- merge: changes queueing to integrate ------------------------------ */
  // Mitigations act on the physics, not on the answer. Short-lived branches
  // are what a merge queue enforces, so it cuts effective branch age; feature
  // flags remove "it isn't finished" as a reason to hold work back.
  let lifetime = p.branchLifetimeDays[cfg.strategy];
  if (m.has("mq")) lifetime = Math.min(lifetime, 1);
  if (m.has("flags")) lifetime *= 0.6;

  // An ownership map means two teams touching the same area is rarer; splitting
  // into owned modules narrows it further.
  let effectiveTeams = T;
  if (m.has("own")) effectiveTeams = 1 + (T - 1) * 0.7;
  if (m.has("pkg")) effectiveTeams = 1 + (effectiveTeams - 1) * 0.6;

    // Integration is rework, not a server queue: developers resolve their own
  // conflicts in parallel. What a change waits on is the reasoning the conflict
  // forces, which is why this is expected rework per change rather than a
  // queue. Splitting repositories genuinely narrows what any one change can
  // collide with.
  const points = integrationPoints(cfg.repo, T);
  // How many *other* teams a change can realistically collide with. One team
  // working alone has nobody to conflict with, and splitting repositories
  // narrows the field for everyone else.
  const collisionScope = Math.max(0, (effectiveTeams - 1) / points);
  const pConflict = conflictProbability(lifetime, collisionScope + 1, p);
  const mergeWait = p.cleanMergeHours + pConflict * conflictCost(lifetime, p);

  /* --- deploy: changes queueing to reach a shared runtime ----------------- */
  // Packages raise the share of the system a team can deploy alone, which is
  // the only lever that changes this number structurally.
  const effectiveCoupling = m.has("pkg") ? c * 0.55 : c;
  const streams = deployStreams(effectiveCoupling, T);
  // Gates run per change; environments and production are visited once per
  // batch. Conflating the two was what saturated every board at four teams.
  const batch = Math.max(1, p.batchSize[cfg.strategy] * (m.has("flags") ? 0.6 : 1));
  const deployLambda = lambda / batch;

  const overloaded: string[] = [];
  const strained: Record<Dim, boolean> = { merge: false, deploy: false, env: false, coord: false };
  const runStage = (
    st: { id: string; weight: number; servers: number; dim: Dim },
    arrivals: number,
    extraServers = 1
  ) => {
    const r = stageWait(arrivals, st.weight * p.serviceHoursScale, st.servers * extraServers, p);
    if (r.overCapacity) {
      overloaded.push(st.id);
      strained[st.dim] = true;
    }
    return r.wait;
  };

  const deployWait =
    gatesOf(pack).reduce((t, st) => t + runStage(st, lambda / streams), 0) +
    pack.stages
      .filter((st) => st.kind === "prod")
      .reduce((t, st) => t + runStage(st, deployLambda / streams), 0);

  /* --- env: teams queueing for somewhere to test ------------------------- */
  const envStages = [
    ...(workspaceOf(pack) ? [workspaceOf(pack)!] : []),
    ...stationsOf(pack).filter((st) => st.kind === "env"),
  ];
  // Teams request an environment, they don't send changes through one.
  const envLambda = (T * p.envRequestsPerTeamWeek) / p.hoursPerWeek;
  // A team holds an environment for days, not minutes — that hold time is what
  // makes a shared sandbox serialise.
  const envWait = envStages.reduce((total, st) => {
    const r = stageWait(envLambda, st.weight * p.envHoldHours, st.servers * (m.has("scratch") ? 4 : 1), p);
    if (r.overCapacity) {
      overloaded.push(st.id);
      strained[st.dim] = true;
    }
    return total + r.wait;
  }, 0);

  /* --- coord: links that have to be kept alive --------------------------- */
  // Brooks: paths grow as n(n-1)/2. Only the shared fraction of the system
  // forces teams to keep a link open, so coupling scales it, and a published
  // team boundary removes some of the need to talk at all.
  const links = communicationPaths(T) * effectiveCoupling;
  const linkFactor = (m.has("own") ? 0.75 : 1) * (m.has("pkg") ? 0.7 : 1) * (m.has("mq") ? 0.9 : 1);
  const coordHours = (links * p.hoursPerLinkWeek * linkFactor) / T;

  const waits: Waits = { merge: mergeWait, deploy: deployWait, env: envWait, coord: coordHours };

  const vals: Record<Dim, number> = {
    merge: waitToScore(waits.merge, SCORE_REFERENCE.merge),
    deploy: waitToScore(waits.deploy, SCORE_REFERENCE.deploy),
    env: waitToScore(waits.env, SCORE_REFERENCE.env),
    coord: waitToScore(waits.coord, SCORE_REFERENCE.coord),
  };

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
  if (total < 32) verdict = { label: "Line clear \u2014 scales", tone: "green" };
  else if (total < 52) verdict = { label: "Scales with discipline", tone: "amber" };
  else if (total < 70) verdict = { label: "Fragile past this point", tone: "amber" };
  else verdict = { label: "Contention wall", tone: "red" };

  return { ...out, raw, waits, overloaded, strained, total, verdict, bottleneck };
}

/**
 * Severity as a printed mark rather than a lit lamp.
 *
 * The board used to hand back one colour per level, which worked on a dark
 * panel where red/amber/green read as signal aspects. On paper it does not:
 * red stops meaning danger and starts colliding with the site's correction
 * red. So a level now carries three values — fill, line and text — and the
 * progression is ink density, darkening as things get worse, with correction
 * red spent only on the worst case.
 *
 * `label` is unchanged and still does the real accessibility work: severity is
 * always stated in words as well as drawn.
 */
export interface Aspect {
  fill: string;
  line: string;
  text: string;
  label: string;
  /** 0-3, for anything that needs the level as a number (hatching, weight). */
  level: number;
}

export function aspect(v: number): Aspect {
  if (v < 30)
    return { fill: "var(--sev-clear-fill)", line: "var(--sev-clear-line)", text: "var(--sev-clear-text)", label: "clear", level: 0 };
  if (v < 50)
    return { fill: "var(--sev-caution-fill)", line: "var(--sev-caution-line)", text: "var(--sev-caution-text)", label: "caution", level: 1 };
  if (v < 70)
    return { fill: "var(--sev-serious-fill)", line: "var(--sev-serious-line)", text: "var(--sev-serious-text)", label: "serious", level: 2 };
  return { fill: "var(--sev-danger-fill)", line: "var(--sev-danger-line)", text: "var(--sev-danger-text)", label: "danger", level: 3 };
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
  people: number;
  /** Share of engineering capacity consumed by contention. */
  lostPct: number;
  engDaysPerMonth: number;
  costPerMonth: number;
  /**
   * Days a change spends waiting between being written and reaching
   * production. A deploy queue costs this rather than engineer-days: the team
   * moves on to the next thing, the change does not.
   */
  leadTimeDays: number;
  /** Changes sitting in a queue at any moment — Little's Law, L = lambda*W. */
  inFlight: number;
  /** Where the lost capacity goes, in engineer-days a month. */
  breakdown: { rework: number; coordination: number; blocked: number };
}

/**
 * Cost, derived from the predicted waits rather than assumed.
 *
 * This used to be `total/100 * 0.35` — a flat guess that scaled the entire
 * money figure linearly and had nothing behind it. Now each component is the
 * thing it actually is:
 *
 *  - rework: hours engineers genuinely spend resolving conflicts
 *  - coordination: hours genuinely spent keeping cross-team links alive
 *  - blocked: time a team cannot use because it is waiting for an environment,
 *    less whatever it redirects elsewhere
 *
 * The deploy queue is deliberately absent from the money figure. A change
 * queueing for production does not consume the team's hours — they move on.
 * It costs lead time, which is reported separately and is a business cost
 * rather than a payroll one.
 */
export function computeImpact(
  cfg: Config,
  s: Scores,
  inp: ImpactInputs,
  p: ModelParams = DEFAULT_PARAMS
): Impact {
  const T = Math.max(1, cfg.teams);
  const people = T * inp.teamSize;
  const capacityHours = people * p.hoursPerWeek;
  const changesPerWeek = T * p.changesPerTeamWeek;

  // Only the conflict portion of the merge wait is rework; a clean merge is
  // just the cost of doing business.
  const reworkHours = changesPerWeek * Math.max(0, s.waits.merge - p.cleanMergeHours);

  // waits.coord is already hours per team per week.
  const coordinationHours = s.waits.coord * T;

  // A team can be blocked at most its whole week, however long the queue says.
  const blockedPerTeam = Math.min(
    p.hoursPerWeek,
    s.waits.env * p.envRequestsPerTeamWeek
  );
  const blockedHours = blockedPerTeam * T * (1 - p.blockedRecovery);

  const rawLost = reworkHours + coordinationHours + blockedHours;
  const lostHours = Math.min(capacityHours * p.maxLostShare, rawLost);
  const lostFraction = capacityHours > 0 ? lostHours / capacityHours : 0;

  const engDaysPerMonth = Math.round(people * inp.workDays * lostFraction);
  const scale = lostHours > 0 ? engDaysPerMonth / lostHours : 0;

  const leadTimeDays = (s.waits.merge + s.waits.deploy) / 8;

  return {
    people,
    lostPct: Math.round(lostFraction * 100),
    engDaysPerMonth,
    costPerMonth: Math.round(engDaysPerMonth * inp.dayRate),
    leadTimeDays,
    inFlight: (changesPerWeek / p.hoursPerWeek) * (s.waits.merge + s.waits.deploy),
    breakdown: {
      rework: Math.round(reworkHours * scale),
      coordination: Math.round(coordinationHours * scale),
      blocked: Math.round(blockedHours * scale),
    },
  };
}

export function execSummary(cfg: Config, _s: Scores, im: Impact): string {
  const lead =
    im.leadTimeDays < 1
      ? "and a change reaches production the same day it is merged"
      : `and a change takes about ${Math.round(im.leadTimeDays)} working day${Math.round(im.leadTimeDays) === 1 ? "" : "s"} to get from merged to live`;
  return `At ${cfg.teams} team${cfg.teams > 1 ? "s" : ""} with ${STRATEGY_PLAIN[cfg.strategy]}, roughly ${im.lostPct}% of engineering capacity goes to conflict rework, coordination and waiting — about ${im.engDaysPerMonth.toLocaleString()} engineer-days (≈ $${im.costPerMonth.toLocaleString()}) a month — ${lead}.`;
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
