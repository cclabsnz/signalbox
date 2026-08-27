import { beforeAll, describe, expect, it } from "vitest";
import { renderTopology, topologyFor } from "./topology";
import { computeScores, type Config, type RepoModel, type Strategy } from "./engine";
import { PLATFORMS, stationsOf } from "./platforms";

/**
 * Nothing on the board may point at something that isn't there.
 *
 * This is the class of bug that produced commits travelling out of blank
 * paper on the release board, and signals marking a station up to 112px away
 * from it on any pack that doesn't have exactly four stations. Both looked
 * fine on the one board they were authored against.
 */

beforeAll(() => {
  (globalThis as { matchMedia?: unknown }).matchMedia = () => ({ matches: false });
});

const host = () => ({ innerHTML: "", querySelector: () => null }) as unknown as HTMLElement;
const STRATEGIES: Strategy[] = ["trunk", "release", "gitflow", "envbr"];
const REPOS: RepoModel[] = ["mono", "multi", "hybrid"];

type P = { x: number; y: number };
function distToSeg(p: P, a: P, b: P) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const L = dx * dx + dy * dy;
  const t = L === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}
/** The two path shapes the topologies emit. */
function segsOfPath(d: string): [P, P][] {
  const n = d.match(/-?[\d.]+/g)!.map(Number);
  if (d.includes("h")) {
    const [x, y, dx, x2, y2] = n;
    return [
      [{ x, y }, { x: x + dx, y }],
      [{ x: x + dx, y }, { x: x2, y: y2 }],
    ];
  }
  const [x, y, x2, y2] = n;
  return [[{ x, y }, { x: x2, y: y2 }]];
}

function board(strategy: Strategy, repo: RepoModel, runtime: string, teams: number) {
  const cfg: Config = { strategy, repo, teams, runtime, mitigations: new Set() };
  const t = topologyFor(strategy, cfg);
  const r = renderTopology(host(), cfg, computeScores(cfg, null), null, "expert");
  const pack = PLATFORMS.find((p) => p.id === runtime)!;
  const n = stationsOf(pack).length;
  const w = (950 - 70 - 40 * (n - 1)) / n;
  const centres = Array.from({ length: n }, (_, i) => 70 + i * (w + 40) + w / 2);

  const segs: [P, P][] = [];
  for (const b of t.branches) segs.push([{ x: b.x1, y: b.y }, { x: b.x2, y: b.y }]);
  for (const d of t.diags) segs.push(...segsOfPath(d.d));
  centres.forEach((cx, i) => {
    const src = t.deploySources;
    const j = n === 1 ? src.length - 1 : Math.round((i * (src.length - 1)) / (n - 1));
    segs.push([{ x: cx, y: src[Math.min(src.length - 1, Math.max(0, j))] }, { x: cx, y: 380 }]);
  });
  return { t, ...r, segs, centres, stations: n };
}

/** Every combination that changes the drawing. */
function* boards() {
  for (const strategy of STRATEGIES)
    for (const repo of REPOS)
      for (const pack of PLATFORMS)
        for (const teams of [1, 4, 8, 12])
          yield { strategy, repo, runtime: pack.id, teams };
}

describe("board geometry", () => {
  it("attaches every signal to something actually drawn", () => {
    for (const b of boards()) {
      const { signals, segs } = board(b.strategy, b.repo, b.runtime, b.teams);
      for (const s of signals) {
        // The post joins the mark to the board; measure from its base.
        const d = Math.min(...segs.map(([p, q]) => distToSeg({ x: s.x, y: s.y - 12 }, p, q)));
        expect(
          d,
          `${b.strategy}/${b.runtime}/${b.teams}: signal ${s.n} is ${d.toFixed(0)}px from anything drawn`
        ).toBeLessThanOrEqual(32);
      }
    }
  });

  it("keeps station-anchored signals on their station", () => {
    for (const b of boards()) {
      const { t, signals, centres } = board(b.strategy, b.repo, b.runtime, b.teams);
      t.signals.forEach((decl, i) => {
        if (!decl.atStation) return;
        const expected = decl.atStation === "prod" ? centres[centres.length - 1] : centres.find((c) => c === signals[i].x);
        expect(
          centres,
          `${b.strategy}/${b.runtime}: station signal ${i + 1} sits at ${signals[i].x}, not on any station centre`
        ).toContain(signals[i].x);
        if (decl.atStation === "prod") expect(signals[i].x).toBe(expected);
      });
    }
  });

  it("never lets a lane start before its own track", () => {
    for (const b of boards()) {
      const { t, flow } = board(b.strategy, b.repo, b.runtime, b.teams);
      const origin = Math.min(...t.branches.map((x) => x.x1));
      for (const lane of flow) {
        const br = t.branches.find((x) => x.y === lane.y)!;
        if (br.x1 === origin) continue; // runs back to the workspace by design
        expect(
          lane.x1,
          `${b.strategy}/${b.runtime}: lane y=${lane.y} starts at ${lane.x1}, track starts at ${br.x1}`
        ).toBeGreaterThanOrEqual(br.x1);
      }
    }
  });

  it("draws every element inside the viewBox", () => {
    for (const b of boards()) {
      const { t, signals } = board(b.strategy, b.repo, b.runtime, b.teams);
      for (const s of signals) {
        expect(s.x, `${b.strategy}: signal ${s.n} off the left edge`).toBeGreaterThan(-118);
        expect(s.x, `${b.strategy}: signal ${s.n} off the right edge`).toBeLessThan(960);
        expect(s.y - 40, `${b.strategy}: signal ${s.n} lamp above the top`).toBeGreaterThan(0);
      }
      for (const br of t.branches) {
        expect(br.x2).toBeLessThanOrEqual(960);
        expect(br.x1).toBeGreaterThanOrEqual(-118);
      }
    }
  });

  it("feeds every station from exactly one branch that exists", () => {
    for (const b of boards()) {
      const { t } = board(b.strategy, b.repo, b.runtime, b.teams);
      const ys = t.branches.map((x) => x.y);
      for (const src of t.deploySources) {
        expect(ys, `${b.strategy}: deploy source y=${src} is not a branch`).toContain(src);
      }
      for (const y of t.trafficY) {
        expect(ys, `${b.strategy}: traffic lane y=${y} has no branch`).toContain(y);
      }
    }
  });
});
