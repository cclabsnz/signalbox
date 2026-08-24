import {
  computeScores,
  couplingOf,
  type ClientContext,
  type Config,
  type ImpactInputs,
  type Mitigation,
  computeImpact,
} from "./engine";
import { platformOr } from "./platforms";

/**
 * What to do about it, in order.
 *
 * The ordering is not invented here. It is read off the synergy layer in
 * src/concepts.ts: "loose coupling with no team boundary behind it decays back
 * into coupling" is the statement that an ownership map precedes packages, and
 * "trunk-based development over a tightly coupled runtime relocates the queue"
 * is the statement that a merge queue alone is not the answer on a shared org.
 * Every edge below names the pairing it comes from.
 *
 * Deltas are real: each candidate is scored by actually running computeScores
 * with that mitigation applied. Effort is judgment — see PlatformPack.
 */

export interface Prerequisite {
  move: Mitigation;
  requires: Mitigation;
  /** The synergy pairing this ordering comes from. */
  synergy: [string, string];
  note: string;
}

export const PREREQUISITES: Prerequisite[] = [
  {
    move: "pkg",
    requires: "own",
    synergy: ["loose-coupling", "fracture-planes"],
    note: "You cannot split what nobody owns — the boundary has to exist before the modules do, or the split decays back into coupling.",
  },
];

export interface Caution {
  move: Mitigation;
  unless: Mitigation;
  /** Only applies where the runtime actually couples teams together. */
  minCoupling: number;
  synergy: [string, string];
  note: string;
}

export const CAUTIONS: Caution[] = [
  {
    move: "mq",
    unless: "pkg",
    minCoupling: 0.5,
    synergy: ["short-lived-branches", "loose-coupling"],
    note: "On a shared runtime this shortens the merge queue without shortening the deploy queue — real, but it moves the wait rather than removing it.",
  },
  {
    move: "flags",
    unless: "mq",
    minCoupling: 0,
    synergy: ["branch-by-abstraction", "short-lived-branches"],
    note: "Shipping dark pays off once work integrates continuously; without a gated merge path the flag just hides an unintegrated branch.",
  },
];

export interface Move {
  key: Mitigation;
  label: string;
  plain: string;
  effortWeeks: number;
  /** Points off the total contention score when applied at this point in the order. */
  delta: number;
  /** Total after this move is applied. */
  runningTotal: number;
  /** Present when this move exists to unlock a bigger one. */
  unlocks?: { key: Mitigation; label: string; note: string; synergy: [string, string] };
  /** Present when the move helps but leaves the real bottleneck in place. */
  caution?: { note: string; synergy: [string, string] };
  concepts: string[];
}

export interface Plan {
  moves: Move[];
  from: number;
  to: number;
  /** Engineer-days per month freed if the whole path is completed. */
  daysSaved: number;
  costSaved: number;
  /** Everything already in place. */
  complete: boolean;
}

const CONCEPTS_FOR: Record<Mitigation, string[]> = {
  mq: ["short-lived-branches", "batch-size"],
  pkg: ["loose-coupling", "fracture-planes", "coupling-cohesion"],
  own: ["team-api", "fracture-planes"],
  scratch: ["deployment-pipeline", "wip-limits"],
  flags: ["branch-by-abstraction", "batch-size"],
};

const ALL: Mitigation[] = ["mq", "pkg", "own", "scratch", "flags"];

const scoreWith = (cfg: Config, ctx: ClientContext | null, applied: Set<Mitigation>) =>
  computeScores({ ...cfg, mitigations: applied }, ctx).total;

/** The chain of unmet prerequisites for a move, nearest first. */
function chainFor(move: Mitigation, applied: Set<Mitigation>): Mitigation[] {
  const chain: Mitigation[] = [];
  let cur = move;
  // The graph is intentionally shallow; the guard keeps a future cycle from hanging.
  for (let i = 0; i < ALL.length; i++) {
    const p = PREREQUISITES.find((r) => r.move === cur);
    if (!p || applied.has(p.requires)) break;
    chain.unshift(p.requires);
    cur = p.requires;
  }
  return chain;
}

/**
 * Greedy on value per week, with prerequisites bundled.
 *
 * A prerequisite is often low-value alone — an ownership map barely moves the
 * score by itself — so evaluating moves in isolation would never recommend it
 * and the high-value move behind it would stay permanently blocked. Each
 * blocked move is therefore costed as a bundle (prerequisites + the move), and
 * when a bundle wins we emit its first step, labelled with what it unlocks.
 */
export function remediationPath(
  cfg: Config,
  ctx: ClientContext | null,
  impact: ImpactInputs
): Plan {
  const pack = platformOr(cfg.runtime);
  const coupling = couplingOf(cfg.runtime);
  const applied = new Set(cfg.mitigations);
  const from = scoreWith(cfg, ctx, applied);
  const moves: Move[] = [];

  const meta = (k: Mitigation) => pack.mitigations.find((m) => m.key === k)!;

  for (let step = 0; step < ALL.length; step++) {
    const remaining = ALL.filter((k) => !applied.has(k));
    if (!remaining.length) break;

    let best: { first: Mitigation; target: Mitigation; value: number; delta: number } | null = null;

    for (const target of remaining) {
      const chain = chainFor(target, applied);
      const bundle = [...chain, target];
      const after = new Set(applied);
      for (const k of bundle) after.add(k);

      const delta = scoreWith(cfg, ctx, applied) - scoreWith(cfg, ctx, after);
      if (delta <= 0) continue;

      const weeks = bundle.reduce((a, k) => a + meta(k).effortWeeks, 0);
      const value = delta / Math.max(1, weeks);
      if (!best || value > best.value) {
        best = { first: bundle[0], target, value, delta };
      }
    }

    if (!best) break;

    const key = best.first;
    const beforeTotal = scoreWith(cfg, ctx, applied);
    applied.add(key);
    const runningTotal = scoreWith(cfg, ctx, applied);

    const prereq = key !== best.target ? PREREQUISITES.find((r) => r.requires === key) : undefined;
    const caution = CAUTIONS.find(
      (c) => c.move === key && !applied.has(c.unless) && coupling >= c.minCoupling
    );

    moves.push({
      key,
      label: meta(key).label,
      plain: meta(key).plain,
      effortWeeks: meta(key).effortWeeks,
      delta: beforeTotal - runningTotal,
      runningTotal,
      ...(prereq
        ? {
            unlocks: {
              key: prereq.move,
              label: meta(prereq.move).label,
              note: prereq.note,
              synergy: prereq.synergy,
            },
          }
        : {}),
      ...(caution ? { caution: { note: caution.note, synergy: caution.synergy } } : {}),
      concepts: CONCEPTS_FOR[key],
    });
  }

  const to = scoreWith(cfg, ctx, applied);
  const before = computeImpact(cfg, computeScores(cfg, ctx), impact);
  const after = computeImpact(
    cfg,
    computeScores({ ...cfg, mitigations: applied }, ctx),
    impact
  );

  return {
    moves,
    from,
    to,
    daysSaved: Math.max(0, before.engDaysPerMonth - after.engDaysPerMonth),
    costSaved: Math.max(0, before.costPerMonth - after.costPerMonth),
    complete: moves.length === 0,
  };
}

/** "3 weeks" / "about a quarter" — a scale, never a date. */
export function effortPhrase(weeks: number): string {
  if (weeks <= 4) return `~${weeks} weeks`;
  if (weeks <= 9) return "a month or two";
  if (weeks <= 16) return "about a quarter";
  if (weeks <= 30) return "two quarters or so";
  return "the better part of a year";
}
