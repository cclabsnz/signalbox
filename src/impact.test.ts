import { describe, expect, it } from "vitest";
import { computeImpact, computeScores, type Config, type Mitigation } from "./engine";
import { DEFAULT_PARAMS } from "./model";

const INPUTS = { teamSize: 6, dayRate: 1200, workDays: 20 };
const cfg = (o: Partial<Config> = {}): Config => ({
  strategy: "trunk", repo: "mono", teams: 4, runtime: "single-org", mitigations: new Set(), ...o,
});
const run = (o: Partial<Config> = {}) => {
  const c = cfg(o);
  return computeImpact(c, computeScores(c, null), INPUTS);
};

/**
 * Cost used to be total/100 * 0.35 — a flat guess that scaled the whole money
 * figure linearly. It is now derived from the predicted waits, so these tests
 * assert the properties that make the derivation meaningful rather than any
 * particular number.
 */
describe("cost derivation", () => {
  it("splits capacity loss into components that sum to the whole", () => {
    const im = run({ strategy: "gitflow", teams: 8 });
    const parts = im.breakdown.rework + im.breakdown.coordination + im.breakdown.blocked;
    // Rounding of three components against the rounded total.
    expect(Math.abs(parts - im.engDaysPerMonth)).toBeLessThanOrEqual(3);
  });

  it("attributes long-lived branches to rework rather than to waiting", () => {
    const trunk = run({ strategy: "trunk", teams: 8 });
    const gitflow = run({ strategy: "gitflow", teams: 8 });
    expect(gitflow.breakdown.rework).toBeGreaterThan(trunk.breakdown.rework * 2);
    // The environments are equally shared either way, so blocked time should not
    // be what separates them.
    expect(gitflow.breakdown.blocked).toBe(trunk.breakdown.blocked);
  });

  /**
   * The distinction the flat model could not express: a deploy queue does not
   * consume the team's hours, because they move on to the next change. It costs
   * lead time. Moving off a single shared org should show up dramatically in
   * one and barely at all in the other.
   */
  it("charges a shared deploy path to lead time, not to payroll", () => {
    const shared = run({ strategy: "gitflow", repo: "multi", teams: 8, runtime: "single-org" });
    const split = run({ strategy: "gitflow", repo: "multi", teams: 8, runtime: "multi-org" });
    expect(shared.leadTimeDays / split.leadTimeDays).toBeGreaterThan(10);
    // Engineering waste barely moves, because the rework and the shared UAT are
    // unchanged — only the queue to production went away.
    expect(Math.abs(shared.engDaysPerMonth - split.engDaysPerMonth) / shared.engDaysPerMonth)
      .toBeLessThan(0.15);
  });

  it("never claims more capacity is lost than a team could lose", () => {
    for (const strategy of ["trunk", "release", "gitflow", "envbr"] as const)
      for (const teams of [1, 6, 12]) {
        const im = run({ strategy, teams });
        expect(im.lostPct).toBeLessThanOrEqual(DEFAULT_PARAMS.maxLostShare * 100);
        expect(im.lostPct).toBeGreaterThanOrEqual(0);
      }
  });

  it("costs nothing when nothing is contended", () => {
    const im = run({ strategy: "trunk", teams: 1, runtime: "independent" });
    expect(im.engDaysPerMonth).toBe(0);
    expect(im.costPerMonth).toBe(0);
  });

  it("falls when mitigations are applied", () => {
    const before = run({ strategy: "gitflow", teams: 8 });
    const all: Mitigation[] = ["mq", "pkg", "own", "scratch", "flags"];
    const after = run({ strategy: "gitflow", teams: 8, mitigations: new Set(all) });
    expect(after.engDaysPerMonth).toBeLessThan(before.engDaysPerMonth);
    expect(after.leadTimeDays).toBeLessThan(before.leadTimeDays);
  });

  it("scales cost with the day rate and headcount, not with anything hidden", () => {
    const a = computeImpact(cfg({ teams: 6 }), computeScores(cfg({ teams: 6 }), null), INPUTS);
    const b = computeImpact(cfg({ teams: 6 }), computeScores(cfg({ teams: 6 }), null), {
      ...INPUTS, dayRate: 2400,
    });
    expect(b.costPerMonth).toBe(a.costPerMonth * 2);
  });

  it("reports work in flight via Little's Law", () => {
    const im = run({ strategy: "gitflow", teams: 8 });
    expect(im.inFlight).toBeGreaterThan(0);
    expect(Number.isFinite(im.inFlight)).toBe(true);
  });
});
