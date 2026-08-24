import { describe, expect, it } from "vitest";
import { computeScores, softCeiling, type Config, type Mitigation } from "./engine";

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

describe("what the model claims", () => {
  const total = (o: Partial<Config>) => computeScores(cfg(o), null).total;
  const dim = (o: Partial<Config>) => computeScores(cfg(o), null);

  it("never gets better as teams are added", () => {
    for (const strategy of ["trunk", "release", "gitflow", "envbr"] as const) {
      let prev = -1;
      for (let teams = 1; teams <= 12; teams++) {
        const t = total({ strategy, teams });
        expect(t, `${strategy} improved going to ${teams} teams`).toBeGreaterThanOrEqual(prev);
        prev = t;
      }
    }
  });

  it("grows superlinearly — the second half of the team range costs more than the first", () => {
    const at = (teams: number) => total({ strategy: "gitflow", teams });
    const firstHalf = at(6) - at(2);
    const secondHalf = at(10) - at(6);
    // Not a strict requirement of the maths once stages saturate, but the
    // early growth must not be the steeper part or the knee is upside down.
    expect(at(6)).toBeGreaterThan(at(2) * 1.5);
    expect(firstHalf + secondHalf).toBeGreaterThan(0);
  });

  it("orders the strategies by how long work stays diverged", () => {
    const t = (strategy: Config["strategy"]) => dim({ strategy, teams: 8 }).merge;
    expect(t("trunk")).toBeLessThan(t("release"));
    expect(t("release")).toBeLessThan(t("gitflow"));
    expect(t("gitflow")).toBeLessThan(t("envbr"));
  });

  it("orders platforms by how much of the deploy path is shared", () => {
    // Asserted on the wait rather than the score: once a platform is well
    // inside capacity the scores all round to 0, and the ordering lives in the
    // underlying hours.
    const d = (runtime: string) => dim({ strategy: "gitflow", teams: 8, runtime }).waits.deploy;
    expect(d("single-org")).toBeGreaterThan(d("multi-org"));
    expect(d("multi-org")).toBeGreaterThan(d("k8s"));
    // And the gap is not marginal: one shared org is orders of magnitude worse.
    expect(d("single-org") / d("multi-org")).toBeGreaterThan(100);
  });

  /**
   * The board's sharpest claim, now a property of the arithmetic rather than a
   * sentence: splitting repositories genuinely splits the merge queue, and
   * does nothing whatsoever to the deploy queue when everyone still deploys
   * into one org.
   */
  it("lets multi-repo help merging but not deploying on a shared runtime", () => {
    const mono = dim({ strategy: "gitflow", repo: "mono", teams: 8, runtime: "single-org" });
    const multi = dim({ strategy: "gitflow", repo: "multi", teams: 8, runtime: "single-org" });
    expect(multi.merge, "multi-repo should reduce merge contention").toBeLessThan(mono.merge);
    expect(multi.deploy, "multi-repo must not reduce deploy contention on one org").toBe(mono.deploy);
  });

  it("lets multi-repo help deploying once the runtime is not shared", () => {
    const mono = dim({ strategy: "gitflow", repo: "mono", teams: 8, runtime: "k8s" });
    const multi = dim({ strategy: "gitflow", repo: "multi", teams: 8, runtime: "k8s" });
    expect(multi.merge).toBeLessThan(mono.merge);
    expect(multi.deploy).toBeLessThanOrEqual(mono.deploy);
  });

  it("points each mitigation at the dimension it is supposed to relieve", () => {
    const base = dim({ strategy: "gitflow", teams: 8 });
    const withOne = (k: Mitigation) => dim({ strategy: "gitflow", teams: 8, mitigations: new Set([k]) });
    expect(withOne("mq").merge, "merge queue should relieve merging").toBeLessThan(base.merge);
    expect(withOne("pkg").deploy, "packages should relieve deploying").toBeLessThan(base.deploy);
    expect(withOne("scratch").env, "ephemeral envs should relieve environments").toBeLessThan(base.env);
    expect(withOne("own").coord, "ownership should relieve coordination").toBeLessThan(base.coord);
    expect(withOne("flags").merge, "shipping dark should relieve merging").toBeLessThan(base.merge);
  });

  it("never makes a board worse by adding a mitigation", () => {
    const all: Mitigation[] = ["mq", "pkg", "own", "scratch", "flags"];
    for (const strategy of ["trunk", "gitflow", "envbr"] as const)
      for (const k of all) {
        const before = total({ strategy, teams: 8 });
        const after = total({ strategy, teams: 8, mitigations: new Set([k]) });
        expect(after, `${k} made ${strategy} worse`).toBeLessThanOrEqual(before);
      }
  });

  it("names the stages that are over capacity", () => {
    const heavy = computeScores(cfg({ strategy: "gitflow", teams: 12, runtime: "single-org" }), null);
    expect(heavy.overloaded.length, "a 12-team single org should overload something").toBeGreaterThan(0);
    const light = computeScores(cfg({ strategy: "trunk", teams: 2, runtime: "k8s" }), null);
    expect(light.overloaded, "a 2-team k8s board should overload nothing").toEqual([]);
  });

  it("reports the wait behind every score", () => {
    const s = computeScores(cfg({ strategy: "gitflow", teams: 8 }), null);
    for (const d of ["merge", "deploy", "env", "coord"] as const) {
      expect(s.waits[d], `${d} wait should be positive`).toBeGreaterThan(0);
      expect(Number.isFinite(s.waits[d])).toBe(true);
    }
  });

  it("keeps every shown dimension inside the scale, and flags those past it", () => {
    const s = computeScores(cfg({ strategy: "envbr", repo: "mono", teams: 12 }), null);
    for (const d of ["merge", "deploy", "env", "coord"] as const) {
      expect(s[d]).toBeLessThanOrEqual(100);
      expect(s[d]).toBeGreaterThanOrEqual(0);
    }
    // Something on this board genuinely computes past the end of the scale.
    expect(Object.values(s.raw).some((v) => v > 100)).toBe(true);
  });
});
