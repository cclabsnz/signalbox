import { describe, expect, it } from "vitest";
import {
  CONCEPTS,
  DIM_ANCHORS,
  MIT_ANCHORS,
  SOURCES,
  SYNERGIES,
  conceptById,
} from "./concepts";
import { insights, type Config, type Dim, type Mitigation, type Scores } from "./engine";

/**
 * The failure mode this guards: a concept id that doesn't resolve renders no
 * chip and reports no error — the citation silently disappears and the claim
 * looks unsourced. Every reference into the registry is checked here.
 */

const ids = new Set(CONCEPTS.map((c) => c.id));
const sourceIds = new Set(SOURCES.map((s) => s.id));

describe("registry integrity", () => {
  it("has unique concept ids", () => {
    expect(ids.size).toBe(CONCEPTS.length);
  });

  it("has unique source ids", () => {
    expect(sourceIds.size).toBe(SOURCES.length);
  });

  it("every concept resolves to a real source", () => {
    for (const c of CONCEPTS) {
      expect(sourceIds, `concept "${c.id}" cites unknown source "${c.source}"`).toContain(c.source);
    }
  });

  it("every source is actually used", () => {
    for (const s of SOURCES) {
      const used = CONCEPTS.some((c) => c.source === s.id);
      expect(used, `source "${s.id}" is listed but no concept cites it`).toBe(true);
    }
  });

  it("every synergy references real concepts and pairs distinct ones", () => {
    for (const sy of SYNERGIES) {
      expect(ids, `synergy references unknown concept "${sy.a}"`).toContain(sy.a);
      expect(ids, `synergy references unknown concept "${sy.b}"`).toContain(sy.b);
      expect(sy.a).not.toBe(sy.b);
    }
  });

  it("has no duplicate synergy pairs in either direction", () => {
    const seen = new Set<string>();
    for (const sy of SYNERGIES) {
      const key = [sy.a, sy.b].sort().join("|");
      expect(seen, `duplicate synergy pair ${key}`).not.toContain(key);
      seen.add(key);
    }
  });

  it("every dimension anchor resolves, and claims that dimension", () => {
    for (const [dim, anchors] of Object.entries(DIM_ANCHORS) as [Dim, string[]][]) {
      for (const id of anchors) {
        const c = conceptById(id);
        expect(c, `DIM_ANCHORS.${dim} references unknown concept "${id}"`).toBeDefined();
        expect(c!.dims, `"${id}" is anchored to ${dim} but doesn't list it`).toContain(dim);
      }
    }
  });

  it("every mitigation anchor resolves, and claims that mitigation", () => {
    for (const [mit, id] of Object.entries(MIT_ANCHORS) as [Mitigation, string][]) {
      const c = conceptById(id);
      expect(c, `MIT_ANCHORS.${mit} references unknown concept "${id}"`).toBeDefined();
      expect(c!.mitigations ?? [], `"${id}" anchors ${mit} but doesn't list it`).toContain(mit);
    }
  });

  it("gives each mitigation a distinct anchor", () => {
    const used = Object.values(MIT_ANCHORS);
    expect(new Set(used).size, "two mitigations share an attribution").toBe(used.length);
  });

  it("writes claims as paraphrase, not quotation", () => {
    for (const c of CONCEPTS) {
      expect(c.claim, `"${c.id}" claim contains a quotation mark`).not.toMatch(/["“”]/);
      expect(c.plainClaim, `"${c.id}" plainClaim contains a quotation mark`).not.toMatch(/["“”]/);
    }
  });
});

describe("insight citations", () => {
  const base: Config = {
    strategy: "trunk",
    repo: "mono",
    teams: 4,
    runtime: "single-org",
    mitigations: new Set(),
  };
  const scores = (over: Partial<Scores> = {}): Scores => ({
    merge: 40, deploy: 40, env: 40, coord: 40, total: 40,
    raw: { merge: 40, deploy: 40, env: 40, coord: 40 },
    waits: { merge: 8, deploy: 8, env: 8, coord: 2 },
    overloaded: [],
    strained: { merge: false, deploy: false, env: false, coord: false },
    verdict: { label: "x", tone: "amber" }, bottleneck: "merge", ...over,
  });

  // Sweep the whole config space so every conditional insight is reached.
  const strategies = ["trunk", "release", "gitflow", "envbr"] as const;
  const repos = ["mono", "multi", "hybrid"] as const;
  const runtimes = ["single-org", "multi-org", "independent"];

  it("only ever cites concepts that exist", () => {
    for (const strategy of strategies)
      for (const repo of repos)
        for (const runtime of runtimes)
          for (const teams of [1, 4, 6, 8, 12])
            for (const s of [scores(), scores({ env: 80, coord: 80, total: 80 })]) {
              const cfg: Config = { ...base, strategy, repo, runtime, teams };
              for (const i of insights(cfg, s, null)) {
                for (const id of i.concepts) {
                  expect(ids, `insight "${i.text.slice(0, 40)}…" cites unknown "${id}"`).toContain(id);
                }
              }
            }
  });

  it("always returns at least one insight", () => {
    for (const strategy of strategies)
      for (const teams of [1, 6, 12]) {
        const got = insights({ ...base, strategy, teams }, scores(), null);
        expect(got.length).toBeGreaterThan(0);
      }
  });

  it("passes context constraint notes through without inventing citations", () => {
    const got = insights(base, scores(), {
      version: 1,
      name: "Test",
      constraints: [{ id: "c", label: "Vendor lock", affects: { merge: 1.2 }, note: "A note." }],
    });
    const fromCtx = got.find((i) => i.text.startsWith("Vendor lock"));
    expect(fromCtx).toBeDefined();
    expect(fromCtx!.concepts).toEqual([]);
  });
});
