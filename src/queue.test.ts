import { describe, expect, it } from "vitest";
import { communicationPaths, expectedWait, queueLength, utilisation } from "./queue";

/**
 * These are standard results, so the tests assert the properties that make them
 * standard rather than magic numbers. If any of these break, the board's
 * central claim — that waiting grows slowly and then suddenly — is no longer
 * coming from the maths.
 */

describe("expectedWait", () => {
  it("matches the exact M/M/1 result for a single server", () => {
    // Wq = rho/(1-rho) * Ts. Sakasegawa's exponent is sqrt(2*(1+1))-1 = 1 at
    // c=1, so the approximation reduces to the exact formula.
    const service = 2;
    for (const rho of [0.1, 0.5, 0.8, 0.9]) {
      const lambda = rho / service;
      expect(expectedWait(lambda, service, 1)).toBeCloseTo((rho / (1 - rho)) * service, 6);
    }
  });

  it("produces the knee — the wait explodes as utilisation approaches capacity", () => {
    const service = 1;
    const at = (rho: number) => expectedWait(rho / service, service, 1);
    // The shape the board asserts: roughly one service time at 50%, nine at
    // 90%, nineteen at 95%.
    expect(at(0.5)).toBeCloseTo(1, 5);
    expect(at(0.9)).toBeCloseTo(9, 5);
    expect(at(0.95)).toBeCloseTo(19, 5);
    // Superlinear: doubling load from 45% to 90% costs far more than double.
    expect(at(0.9) / at(0.45)).toBeGreaterThan(10);
  });

  it("rises monotonically with load", () => {
    let prev = -1;
    for (let lambda = 0.01; lambda < 0.99; lambda += 0.01) {
      const w = expectedWait(lambda, 1, 1);
      expect(w).toBeGreaterThan(prev);
      prev = w;
    }
  });

  it("falls when a stage gets more servers", () => {
    const lambda = 0.8;
    const waits = [1, 2, 4, 8].map((c) => expectedWait(lambda, 1, c));
    for (let i = 1; i < waits.length; i++) expect(waits[i]).toBeLessThan(waits[i - 1]);
  });

  it("is zero when nothing arrives", () => {
    expect(expectedWait(0, 5, 1)).toBe(0);
  });

  it("caps utilisation short of 1 so the formula stays defined", () => {
    expect(utilisation(100, 100, 1)).toBeLessThan(1);
    expect(Number.isFinite(expectedWait(100, 100, 1))).toBe(true);
  });
});

describe("Little's Law", () => {
  it("gives work-in-queue as arrival rate times wait", () => {
    expect(queueLength(2, 3)).toBe(6);
  });
});

describe("communicationPaths", () => {
  it("is n(n-1)/2", () => {
    expect(communicationPaths(1)).toBe(0);
    expect(communicationPaths(2)).toBe(1);
    expect(communicationPaths(5)).toBe(10);
    expect(communicationPaths(10)).toBe(45);
  });

  it("grows faster than the team count — Brooks's point", () => {
    // Doubling teams more than doubles the links between them.
    expect(communicationPaths(20) / communicationPaths(10)).toBeGreaterThan(2);
  });
});
