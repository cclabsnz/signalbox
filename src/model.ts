import type { RepoModel, Strategy } from "./engine";
import { MAX_UTILISATION, expectedWait } from "./queue";

/**
 * The physical assumptions behind the board, in units a person can argue with.
 *
 * This file replaces the previous scoring constants — four base coefficients,
 * four exponents, four divisors, sixteen branch factors, twelve repo factors
 * and eleven mitigation multipliers, none of which meant anything on their own.
 * The nonlinearity now comes from queueing maths in src/queue.ts rather than
 * from a fitted exponent, so what is left here is only the inputs that maths
 * needs.
 *
 * These are still judgment. The difference is that every one of them is a
 * quantity a client can check against their own reality and correct — "our
 * branches live three weeks, not one" is a conversation; "our exponent is 1.42"
 * is not. A context file can override any of them per engagement.
 */

export interface ModelParams {
  /** Changes a team merges in a week. */
  changesPerTeamWeek: number;
  /** How long a branch lives before integrating, by strategy, in days. */
  branchLifetimeDays: Record<Strategy, number>;
  /** Hours to integrate a change that merges cleanly. */
  cleanMergeHours: number;
  /** Extra hours when a merge conflicts and someone has to reason about it. */
  conflictResolutionHours: number;
  /**
   * Baseline probability that any given merge conflicts, before branch age and
   * team concurrency are taken into account.
   *
   * Anchored to the empirical literature: a study of 143 open-source projects
   * found roughly one merge in five conflicts. That is a real measurement of a
   * real population — not of a ten-team Salesforce org, so treat it as an
   * order-of-magnitude anchor rather than a calibration.
   */
  baseConflictRate: number;
  /** Hours of coordination a week per active cross-team link. */
  hoursPerLinkWeek: number;
  /** A working week, for converting hours to a fraction of capacity. */
  hoursPerWeek: number;
  /**
   * Changes bundled into one deployment, by strategy.
   *
   * Environments and production are not visited once per change — they are
   * visited once per batch. Leaving this out made every board saturate at four
   * teams. It is also where the batch-size concept the board cites actually
   * bites: trunk ships small and often, long-lived branches accumulate.
   */
  batchSize: Record<Strategy, number>;
  /** Hours of processing a stage of weight 1.0 takes. */
  serviceHoursScale: number;
  /** How often a team needs a fresh environment, per week. */
  envRequestsPerTeamWeek: number;
  /** Hours a team holds an environment of weight 1.0 once it has one. */
  envHoldHours: number;
  /**
   * Share of blocked time a team successfully redirects to other work.
   *
   * This is the one remaining guess in the cost model, and it replaces the old
   * flat "35% of capacity is lost at full contention". It is at least a
   * nameable quantity: when a team cannot get an environment, most of that time
   * goes somewhere useful and some is lost to switching and re-warming context.
   */
  blockedRecovery: number;
  /** Most of a week a team can plausibly lose to contention. */
  maxLostShare: number;
}

export const DEFAULT_PARAMS: ModelParams = {
  changesPerTeamWeek: 6,
  branchLifetimeDays: {
    trunk: 1,
    release: 10,
    gitflow: 21,
    envbr: 60,
  },
  cleanMergeHours: 0.5,
  conflictResolutionHours: 3,
  baseConflictRate: 0.2,
  hoursPerLinkWeek: 0.6,
  hoursPerWeek: 40,
  batchSize: { trunk: 3, release: 20, gitflow: 30, envbr: 45 },
  serviceHoursScale: 1.5,
  envRequestsPerTeamWeek: 0.8,
  envHoldHours: 11,
  blockedRecovery: 0.7,
  maxLostShare: 0.6,
};

/**
 * How many independent places work integrates.
 *
 * A monorepo has one. Splitting repositories genuinely splits the *merge*
 * queue — that part is real and this is where it shows up. Whether it splits
 * the deploy queue is a separate question answered by the runtime's coupling,
 * which is the entire point the board keeps making.
 */
export function integrationPoints(repo: RepoModel, teams: number): number {
  switch (repo) {
    case "mono":
      return 1;
    case "multi":
      return Math.max(1, teams);
    case "hybrid":
      return Math.max(1, Math.ceil(teams / 2));
  }
}

/**
 * How many independent deploy streams exist.
 *
 * Coupling is literally the fraction of the deploy path that is shared, so
 * `teams * (1 - coupling)` is the number of teams that can ship without
 * queueing behind anyone else — floored at one, because there is always at
 * least one path to production.
 *
 * At coupling 1.0 (one Salesforce org) this is 1 no matter how many
 * repositories exist. That is Conway's law falling out of the arithmetic
 * instead of being asserted in a paragraph.
 */
export function deployStreams(coupling: number, teams: number): number {
  return Math.max(1, Math.round(teams * (1 - coupling)));
}

/**
 * Probability that a given merge conflicts.
 *
 * Rises with how long a branch has diverged and with how many other teams are
 * changing the same system meanwhile — both of which are the direction the
 * empirical work reports (branch duration, number of committers and changed
 * files were the strongest predictors across 182,273 merge scenarios).
 *
 * Saturating exponential so it can approach but never reach certainty.
 */
export function conflictProbability(
  lifetimeDays: number,
  teams: number,
  p: ModelParams = DEFAULT_PARAMS
): number {
  const concurrency = Math.max(0, teams - 1);
  if (concurrency === 0) return 0;
  // Anchored so a one-day branch alongside two other teams sits at the measured
  // ~0.2 baseline; longer-lived branches across more teams approach certainty.
  const k = -Math.log(1 - p.baseConflictRate) / 2;
  return 1 - Math.exp(-k * Math.sqrt(lifetimeDays) * concurrency);
}

/**
 * Hours to resolve a conflict once it happens.
 *
 * Divergence does not only make conflicts more likely, it makes them worse:
 * the empirical work found changed files, changed lines and commit count among
 * the strongest predictors, and all three grow with how long a branch has run.
 * Probability alone is bounded at 1 and so cannot express the difference
 * between a day-old branch and a quarter-old one — this is where that shows up.
 */
export function conflictCost(lifetimeDays: number, p: ModelParams = DEFAULT_PARAMS): number {
  return p.conflictResolutionHours * Math.sqrt(Math.max(1, lifetimeDays));
}

/**
 * Presentation only: turn a predicted wait into the 0-100 the board shows.
 *
 * The reference is "a working week of waiting is bad", which is a stated
 * opinion rather than a hidden one. The underlying wait in days is reported
 * alongside, and that is the number with external meaning.
 */
export function waitToScore(waitHours: number, referenceHours: number): number {
  if (waitHours <= 0) return 0;
  // Logarithmic, because over-capacity waits span orders of magnitude — a
  // stage can be 10% over or 30x over, and a linear or exponential mapping
  // flattens both to the same number. This keeps them ranked, and leaves the
  // bounding to the soft ceiling so nothing saturates twice.
  return (100 * Math.log1p(waitHours / referenceHours)) / Math.log1p(SCORE_SPAN);
}

/** Multiple of the reference wait that reads as 100 before the soft ceiling. */
const SCORE_SPAN = 8;

/** What counts as a bad wait, per dimension, in hours. */
export const SCORE_REFERENCE = {
  merge: 6,
  deploy: 10,
  env: 12,
  coord: 2,
} as const;


/**
 * Expected wait at one stage, including the case where it cannot keep up.
 *
 * Below capacity this is the standard queueing result. At or above capacity the
 * queue never settles and the textbook formula is undefined — so rather than
 * reporting a saturated number that cannot be ranked, the overload is expressed
 * as the backlog a week of work builds and how long that takes to clear. Two
 * over-capacity stages remain comparable, which matters: "over capacity" is a
 * state many real boards are genuinely in.
 */
export function stageWait(
  arrivalRate: number,
  serviceTime: number,
  servers: number,
  p: ModelParams = DEFAULT_PARAMS
): { wait: number; utilisation: number; overCapacity: boolean } {
  const c = Math.max(1, Math.round(servers));
  const capacity = c / serviceTime; // changes per hour this stage can clear
  const rho = arrivalRate / capacity;

  if (rho < MAX_UTILISATION) {
    return { wait: expectedWait(arrivalRate, serviceTime, c), utilisation: rho, overCapacity: false };
  }
  const settled = expectedWait(capacity * MAX_UTILISATION, serviceTime, c);
  const backlogPerWeek = (arrivalRate - capacity) * p.hoursPerWeek;
  return {
    wait: settled + Math.max(0, backlogPerWeek) / capacity,
    utilisation: rho,
    overCapacity: true,
  };
}

/** A wait in hours, said the way a person would say it. */
export function humanHours(h: number): string {
  if (h < 1) return `${Math.round(h * 60)} min`;
  if (h < 16) return `${h.toFixed(1)} h`;
  const days = h / 8;
  if (days < 10) return `${days.toFixed(1)} working days`;
  if (days < 60) return `${Math.round(days)} working days`;
  return `${(days / 20).toFixed(1)} months of working days`;
}
