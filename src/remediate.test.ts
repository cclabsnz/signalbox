import { describe, expect, it } from "vitest";
import { PREREQUISITES, effortPhrase, remediationPath } from "./remediate";
import { computeScores, type Config, type Mitigation } from "./engine";
import { PLATFORMS } from "./platforms";
import { CONCEPTS, SYNERGIES } from "./concepts";

const IMPACT = { teamSize: 6, dayRate: 1200, workDays: 20 };
const conceptIds = new Set(CONCEPTS.map((c) => c.id));

const base: Config = {
  strategy: "trunk", repo: "mono", teams: 4, runtime: "single-org", mitigations: new Set(),
};

/** Every board shape, so no ordering claim rests on one lucky config. */
function* configs(): Generator<Config> {
  for (const strategy of ["trunk", "release", "gitflow", "envbr"] as const)
    for (const repo of ["mono", "multi", "hybrid"] as const)
      for (const runtime of PLATFORMS.map((p) => p.id))
        for (const teams of [1, 5, 9, 12])
          yield { ...base, strategy, repo, runtime, teams, mitigations: new Set() };
}

describe("remediation ordering", () => {
  /**
   * The load-bearing claim: this ordering is defensible because it is the
   * synergy layer read as dependencies, not a preference. If packages could be
   * recommended before an ownership map, the plan would be contradicting the
   * very pairing the board cites to justify it.
   */
  it("never recommends packages before an ownership map", () => {
    for (const cfg of configs()) {
      const keys = remediationPath(cfg, null, IMPACT).moves.map((m) => m.key);
      const pkg = keys.indexOf("pkg");
      const own = keys.indexOf("own");
      if (pkg !== -1) {
        expect(own, `packages recommended with no ownership map (${cfg.strategy}/${cfg.runtime})`).not.toBe(-1);
        expect(own, `packages before ownership map (${cfg.strategy}/${cfg.runtime})`).toBeLessThan(pkg);
      }
    }
  });

  it("allows packages immediately once ownership is already in place", () => {
    const cfg: Config = { ...base, teams: 10, strategy: "gitflow", mitigations: new Set<Mitigation>(["own"]) };
    const moves = remediationPath(cfg, null, IMPACT).moves;
    expect(moves.some((m) => m.key === "own"), "re-recommended a move already applied").toBe(false);
    expect(moves.some((m) => m.key === "pkg")).toBe(true);
    expect(moves.find((m) => m.key === "pkg")!.unlocks).toBeUndefined();
  });

  it("never recommends something already applied", () => {
    for (const cfg of configs()) {
      const applied = new Set<Mitigation>(["mq", "scratch"]);
      const moves = remediationPath({ ...cfg, mitigations: applied }, null, IMPACT).moves;
      for (const m of moves) {
        expect(applied.has(m.key), `${m.key} recommended but already applied`).toBe(false);
      }
    }
  });

  it("reports complete when every lever is already pulled", () => {
    const all = new Set<Mitigation>(["mq", "pkg", "own", "scratch", "flags"]);
    const plan = remediationPath({ ...base, teams: 9, mitigations: all }, null, IMPACT);
    expect(plan.complete).toBe(true);
    expect(plan.moves).toHaveLength(0);
    expect(plan.daysSaved).toBe(0);
  });
});

describe("remediation arithmetic", () => {
  it("only ever improves the score, and the deltas reconcile", () => {
    for (const cfg of configs()) {
      const plan = remediationPath(cfg, null, IMPACT);
      expect(plan.to, "plan made the board worse").toBeLessThanOrEqual(plan.from);
      const summed = plan.moves.reduce((a, m) => a + m.delta, 0);
      expect(summed, `deltas (${summed}) do not reconcile with ${plan.from}->${plan.to}`)
        .toBe(plan.from - plan.to);
      expect(plan.daysSaved).toBeGreaterThanOrEqual(0);
      expect(plan.costSaved).toBeGreaterThanOrEqual(0);
    }
  });

  it("matches the score the board would show if the path were applied", () => {
    for (const cfg of configs()) {
      const plan = remediationPath(cfg, null, IMPACT);
      const applied = new Set([...cfg.mitigations, ...plan.moves.map((m) => m.key)]);
      expect(computeScores({ ...cfg, mitigations: applied }, null).total).toBe(plan.to);
    }
  });

  it("gives every move a positive delta — no filler steps", () => {
    for (const cfg of configs()) {
      for (const m of remediationPath(cfg, null, IMPACT).moves) {
        // A step with no gain is either a prerequisite for something bigger,
        // or it should not be in the plan at all.
        if (m.delta <= 0) expect(m.unlocks, `zero-value step ${m.key} unlocks nothing`).toBeDefined();
      }
    }
  });
});

describe("remediation grounding", () => {
  it("cites only concepts that exist", () => {
    for (const cfg of configs()) {
      for (const m of remediationPath(cfg, null, IMPACT).moves) {
        expect(m.concepts.length, `${m.key} cites nothing`).toBeGreaterThan(0);
        for (const id of m.concepts) expect(conceptIds, `${m.key} cites unknown "${id}"`).toContain(id);
      }
    }
  });

  /** Each ordering edge must trace to a real pairing, or the claim is hollow. */
  it("grounds every prerequisite in a synergy that actually exists", () => {
    for (const p of PREREQUISITES) {
      const [a, b] = p.synergy;
      expect(conceptIds).toContain(a);
      expect(conceptIds).toContain(b);
      const found = SYNERGIES.some(
        (s) => (s.a === a && s.b === b) || (s.a === b && s.b === a)
      );
      expect(found, `prerequisite ${p.move}<-${p.requires} cites a pairing not in SYNERGIES`).toBe(true);
    }
  });

  it("uses platform-specific effort", () => {
    const sf = remediationPath({ ...base, teams: 9, runtime: "single-org" }, null, IMPACT);
    const k8s = remediationPath({ ...base, teams: 9, runtime: "k8s" }, null, IMPACT);
    const sfPkg = sf.moves.find((m) => m.key === "pkg");
    const k8sPkg = k8s.moves.find((m) => m.key === "pkg");
    if (sfPkg && k8sPkg) {
      expect(sfPkg.effortWeeks, "splitting an org should not cost the same as splitting a service")
        .toBeGreaterThan(k8sPkg.effortWeeks);
    }
  });

  it("describes effort as a scale, never a date", () => {
    for (const w of [1, 4, 6, 12, 26, 60]) {
      expect(effortPhrase(w)).not.toMatch(/\d{4}|January|Q[1-4]/);
    }
    expect(effortPhrase(26)).toBe("two quarters or so");
  });
});
