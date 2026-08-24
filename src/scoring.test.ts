import { describe, expect, it } from "vitest";
import { computeScores, softCeiling, type Config } from "./engine";

const cfg = (o: Partial<Config> = {}): Config => ({
  strategy: "trunk", repo: "mono", teams: 4, runtime: "single-org", mitigations: new Set(), ...o,
});

/**
 * Hard-clipping at 100 threw away the ranking exactly where the board's
 * argument is strongest: at ten teams on a shared org two dimensions computed
 * to 127 and 103 and both rendered as 100, so a materially worse setup looked
 * identical to a merely bad one.
 */
describe("soft ceiling", () => {
  it("leaves everything below the danger threshold untouched", () => {
    for (const v of [0, 1, 25, 50, 69.9, 70]) expect(softCeiling(v)).toBeCloseTo(v, 6);
  });

  it("never exceeds 100, however extreme the input", () => {
    // It converges on 100 and reaches it in floating point past ~v=3000, which
    // is far outside anything the model produces (worst realistic value ~205).
    for (const v of [101, 200, 500, 5000, 1e9]) {
      expect(softCeiling(v)).toBeLessThanOrEqual(100);
      expect(softCeiling(v)).toBeGreaterThan(70);
    }
    expect(softCeiling(205)).toBeLessThan(100);
  });

  it("stays strictly increasing, so ranking survives", () => {
    // Realistic values top out near 205 (12 teams, envbr, monorepo, single org).
    let prev = -1;
    for (let v = 0; v <= 400; v += 0.5) {
      const cur = softCeiling(v);
      expect(cur, `not monotonic at ${v}`).toBeGreaterThan(prev);
      prev = cur;
    }
  });

  it("keeps distinct over-scale values distinct", () => {
    expect(Math.round(softCeiling(127))).not.toBe(Math.round(softCeiling(103)));
  });
});

describe("score discrimination at the top end", () => {
  it("still separates boards that all used to pin at the ceiling", () => {
    const totals = [9, 10, 11, 12].map(
      (teams) => computeScores(cfg({ strategy: "envbr", repo: "mono", teams }), null).total
    );
    // Strictly increasing: more teams on the worst shape must score worse.
    for (let i = 1; i < totals.length; i++) {
      expect(totals[i], `total did not increase from ${totals[i - 1]}`).toBeGreaterThan(totals[i - 1]);
    }
  });

  it("reports the uncompressed value so the board can flag off-scale dimensions", () => {
    const s = computeScores(cfg({ strategy: "envbr", repo: "mono", teams: 12 }), null);
    expect(s.raw.merge).toBeGreaterThan(100);
    expect(s.merge).toBeLessThanOrEqual(100);
    expect(s.raw.merge).toBeGreaterThan(s.merge);
  });

  it("never shows a dimension above 100", () => {
    for (const strategy of ["trunk", "release", "gitflow", "envbr"] as const)
      for (const repo of ["mono", "multi", "hybrid"] as const)
        for (const teams of [1, 6, 12]) {
          const s = computeScores(cfg({ strategy, repo, teams }), null);
          for (const d of ["merge", "deploy", "env", "coord"] as const) {
            expect(s[d]).toBeLessThanOrEqual(100);
            expect(s[d]).toBeGreaterThanOrEqual(0);
          }
          expect(s.total).toBeLessThanOrEqual(100);
        }
  });
});
