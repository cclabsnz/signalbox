import { describe, expect, it, beforeAll } from "vitest";
import { renderTopology, topologyFor } from "./topology";
import { computeScores, type Config, type Strategy } from "./engine";
import { PLATFORMS } from "./platforms";

/**
 * A change has to enter the board somewhere that exists.
 *
 * The flow lanes used to start every branch back at the workspace, including
 * branches cut from another one partway along. On the release board that put
 * commits ~320px to the left of where the frozen copy's track actually begins,
 * so they appeared to travel out of empty paper.
 */

beforeAll(() => {
  (globalThis as { matchMedia?: unknown }).matchMedia = () => ({ matches: false });
});

/** renderTopology writes into a host element; a stub is enough for the geometry. */
const host = () => ({ innerHTML: "", querySelector: () => null }) as unknown as HTMLElement;

const STRATEGIES: Strategy[] = ["trunk", "release", "gitflow", "envbr"];

function lanesFor(strategy: Strategy, runtime: string) {
  const cfg: Config = { strategy, repo: "mono", teams: 6, runtime, mitigations: new Set() };
  const { flow } = renderTopology(host(), cfg, computeScores(cfg, null), null, "expert");
  return { flow, topology: topologyFor(strategy, cfg) };
}

describe("flow lanes", () => {
  it("never starts a lane to the left of its own track", () => {
    for (const strategy of STRATEGIES)
      for (const pack of PLATFORMS) {
        const { flow, topology } = lanesFor(strategy, pack.id);
        for (const lane of flow) {
          const branch = topology.branches.find((b) => b.y === lane.y)!;
          const isEntry = branch.x1 === Math.min(...topology.branches.map((b) => b.x1));
          if (isEntry) continue; // this one legitimately begins at the workspace
          expect(
            lane.x1,
            `${strategy}/${pack.id}: lane at y=${lane.y} starts at ${lane.x1}, but its track starts at ${branch.x1}`
          ).toBeGreaterThanOrEqual(branch.x1);
        }
      }
  });

  it("still runs the entry branch back to the workspace, so a queue has room", () => {
    for (const strategy of STRATEGIES) {
      const { flow, topology } = lanesFor(strategy, "single-org");
      const leftmost = Math.min(...topology.branches.map((b) => b.x1));
      const entryLane = flow.find((l) => {
        const b = topology.branches.find((br) => br.y === l.y)!;
        return b.x1 === leftmost;
      });
      expect(entryLane, `${strategy} has no lane on its entry branch`).toBeDefined();
      expect(entryLane!.x1, `${strategy} entry lane should reach back past the track start`)
        .toBeLessThan(leftmost);
    }
  });

  it("keeps every lane inside its own track", () => {
    for (const strategy of STRATEGIES)
      for (const pack of PLATFORMS) {
        const { flow, topology } = lanesFor(strategy, pack.id);
        for (const lane of flow) {
          const branch = topology.branches.find((b) => b.y === lane.y)!;
          expect(lane.x2, `${strategy}/${pack.id}: lane overruns its track`).toBeLessThanOrEqual(branch.x2);
          expect(lane.x2).toBeGreaterThan(lane.x1);
        }
      }
  });

  it("only puts gates on a lane where that lane's track actually reaches them", () => {
    for (const strategy of STRATEGIES)
      for (const pack of PLATFORMS) {
        const { flow, topology } = lanesFor(strategy, pack.id);
        for (const lane of flow) {
          const branch = topology.branches.find((b) => b.y === lane.y)!;
          for (const g of lane.gates) {
            expect(g.x, `${strategy}/${pack.id}: gate outside the track`).toBeGreaterThan(branch.x1);
            expect(g.x).toBeLessThan(branch.x2);
          }
        }
      }
  });
});
