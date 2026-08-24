import { describe, expect, it } from "vitest";
import {
  PLATFORMS,
  DEFAULT_PLATFORM,
  gatesOf,
  platformById,
  platformOr,
  stationsOf,
  workspaceOf,
} from "./platforms";
import { couplingOf, type Mitigation } from "./engine";
import { decodeBoard } from "./share";

const MITIGATION_KEYS: Mitigation[] = ["mq", "pkg", "own", "scratch", "flags"];

describe("platform packs", () => {
  it("has unique ids and stage ids", () => {
    const ids = PLATFORMS.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    const stageIds = PLATFORMS.flatMap((p) => p.stages.map((s) => s.id));
    expect(new Set(stageIds).size).toBe(stageIds.length);
  });

  /**
   * Board links in circulation carry rt=single-org|multi-org|independent from
   * before packs existed. These ids are the migration path — renaming one
   * silently drops a shared link back to the default platform.
   */
  it("preserves the three original runtime ids", () => {
    for (const legacy of ["single-org", "multi-org", "independent"]) {
      expect(platformById(legacy), `legacy runtime id "${legacy}" no longer resolves`).toBeDefined();
    }
  });

  it("resolves legacy runtime ids through decodeBoard", () => {
    for (const legacy of ["single-org", "multi-org", "independent"]) {
      const patch = decodeBoard(`#rt=${legacy}`);
      expect(patch.cfg?.runtime, `#rt=${legacy} did not survive decode`).toBe(legacy);
    }
  });

  it("drops an unknown platform rather than rendering nothing", () => {
    expect(decodeBoard("#rt=not-a-platform").cfg?.runtime).toBeUndefined();
    expect(platformOr("not-a-platform").id).toBe(DEFAULT_PLATFORM);
  });

  it("gives every pack a workspace, at least one gate, and at least two stations", () => {
    for (const p of PLATFORMS) {
      expect(workspaceOf(p), `${p.id} has no workspace stage`).toBeDefined();
      expect(gatesOf(p).length, `${p.id} has no gate`).toBeGreaterThan(0);
      // Fewer than two stations makes the deploy-source mapping meaningless.
      expect(stationsOf(p).length, `${p.id} has too few stations`).toBeGreaterThanOrEqual(2);
    }
  });

  it("ends every pack at exactly one production stage", () => {
    for (const p of PLATFORMS) {
      const prod = p.stages.filter((s) => s.kind === "prod");
      expect(prod.length, `${p.id} should have exactly one prod stage`).toBe(1);
      // Production is the end of the flow, so it must be the last station.
      expect(stationsOf(p).at(-1)!.kind, `${p.id} prod stage is not last`).toBe("prod");
    }
  });

  it("keeps coupling in range and ordered as expected", () => {
    for (const p of PLATFORMS) {
      expect(p.coupling).toBeGreaterThan(0);
      expect(p.coupling).toBeLessThanOrEqual(1);
      expect(couplingOf(p.id)).toBe(p.coupling);
    }
    // A shared org must couple teams more tightly than independent services,
    // or the whole premise of the board inverts.
    expect(platformById("single-org")!.coupling).toBeGreaterThan(platformById("k8s")!.coupling);
    expect(platformById("single-org")!.coupling).toBeGreaterThan(platformById("multi-org")!.coupling);
  });

  it("offers every mitigation exactly once per pack, with no key invented", () => {
    for (const p of PLATFORMS) {
      const keys = p.mitigations.map((m) => m.key);
      expect(new Set(keys).size, `${p.id} repeats a mitigation`).toBe(keys.length);
      expect([...keys].sort()).toEqual([...MITIGATION_KEYS].sort());
    }
  });

  it("labels every stage in both audiences", () => {
    for (const p of PLATFORMS) {
      for (const s of p.stages) {
        for (const [field, v] of Object.entries({
          label: s.label, plain: s.plain, queue: s.queue, plainQueue: s.plainQueue,
        })) {
          expect(v.trim().length, `${p.id}/${s.id} has an empty ${field}`).toBeGreaterThan(0);
        }
        expect(s.weight).toBeGreaterThanOrEqual(0);
        expect(s.weight).toBeLessThanOrEqual(1);
      }
    }
  });

  /**
   * Station titles render as a single line inside a fixed-width box. At four
   * stations the box is ~190px, which holds roughly 23 monospace characters —
   * anything longer is silently truncated with an ellipsis.
   */
  it("keeps station titles short enough to render untruncated", () => {
    for (const p of PLATFORMS) {
      const n = stationsOf(p).length;
      const boxWidth = (950 - 70 - 40 * (n - 1)) / n;
      const maxChars = Math.floor((boxWidth - 14) / 7.4);
      for (const s of stationsOf(p)) {
        expect(s.label.length, `${p.id}/${s.id} label too long for a ${n}-station board`).toBeLessThanOrEqual(maxChars);
        expect(s.plain.length, `${p.id}/${s.id} plain label too long for a ${n}-station board`).toBeLessThanOrEqual(maxChars);
      }
    }
  });
});
