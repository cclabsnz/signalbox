import { beforeAll, describe, expect, it } from "vitest";
import { Traffic } from "./traffic";
import type { FlowLane } from "./topology";

/**
 * The traffic layer is an illustration of the model, not a second model — but
 * it still has to be honest. If a stage says one change at a time, the picture
 * must not quietly show two, or the visual stops being evidence for the claim
 * the board makes about queueing.
 */

beforeAll(() => {
  // Instantiating Traffic reads prefers-reduced-motion.
  (globalThis as { matchMedia?: unknown }).matchMedia = () => ({ matches: false });
});

/** Nothing renders in node; draw() no-ops when it can't find the group. */
const host = { querySelector: () => null } as unknown as HTMLElement;

function lane(over: Partial<FlowLane> = {}): FlowLane {
  return {
    y: 200,
    x1: -18,
    x2: 900,
    gates: [
      { id: "gate", x: 128, kind: "gate", service: 400, servers: 1, label: "Validate" },
    ],
    stations: [
      { id: "st", x: 400, y: 380, kind: "station", service: 300, servers: 1, label: "Prod" },
    ],
    ...over,
  };
}

const run = (t: Traffic, frames: number) => {
  for (let i = 0; i < frames; i++) t.tick(16);
};

describe("flow simulation", () => {
  it("never serves more changes at once than a stage has servers", () => {
    const t = new Traffic(host);
    t.setLanes([lane()], 12);
    for (let i = 0; i < 1500; i++) {
      t.tick(16);
      for (const r of t.queueReport()) {
        expect(r.serving, `${r.label} served ${r.serving} with ${r.servers} server(s)`)
          .toBeLessThanOrEqual(r.servers);
      }
    }
  });

  /** The whole point of the visual: load past capacity must show a queue. */
  it("forms a visible queue when arrivals outpace a single server", () => {
    const t = new Traffic(host);
    t.setLanes([lane()], 12);
    run(t, 1200);
    const gate = t.queueReport().find((r) => r.id === "gate")!;
    expect(gate.waiting).toBeGreaterThan(2);
  });

  /** Same arrival rate, more servers — the k8s-versus-Salesforce contrast. */
  it("clears the same load when the stage has capacity", () => {
    const slow = new Traffic(host);
    slow.setLanes([lane()], 12);
    run(slow, 1200);

    const fast = new Traffic(host);
    fast.setLanes(
      [lane({ gates: [{ id: "gate", x: 128, kind: "gate", service: 400, servers: 6, label: "CI" }] })],
      12
    );
    run(fast, 1200);

    const slowQ = slow.queueReport().find((r) => r.id === "gate")!.waiting;
    const fastQ = fast.queueReport().find((r) => r.id === "gate")!.waiting;
    expect(fastQ, "extra servers should absorb the same arrival rate").toBeLessThan(slowQ);
  });

  it("leaves a lightly loaded flow with no queue at all", () => {
    const t = new Traffic(host);
    t.setLanes([lane({ gates: [{ id: "gate", x: 128, kind: "gate", service: 90, servers: 2, label: "CI" }] })], 1);
    run(t, 1200);
    expect(t.queueReport().reduce((a, r) => a + r.waiting, 0)).toBe(0);
  });

  it("stays bounded rather than growing without limit under sustained overload", () => {
    const t = new Traffic(host);
    t.setLanes([lane({ gates: [{ id: "gate", x: 128, kind: "gate", service: 2000, servers: 1, label: "Slow" }] })], 12);
    run(t, 4000);
    // Back-pressure: work that can't enter the system doesn't get drawn.
    expect(t.queueReport().find((r) => r.id === "gate")!.waiting).toBeLessThanOrEqual(12);
  });

  it("survives the lane set being swapped mid-flight", () => {
    const t = new Traffic(host);
    t.setLanes([lane()], 8);
    run(t, 400);
    // A control change re-renders the board and hands over fresh lane objects.
    t.setLanes([lane()], 8);
    run(t, 400);
    for (const r of t.queueReport()) {
      expect(r.serving).toBeLessThanOrEqual(r.servers);
      expect(r.waiting).toBeGreaterThanOrEqual(0);
    }
  });
});
