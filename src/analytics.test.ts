import { beforeEach, describe, expect, it, vi } from "vitest";
import { setContextLoaded, track, trackOnce } from "./analytics";

/**
 * These assert a promise the product makes on screen, not a preference. If any
 * of them fail, the tool is measuring something about a real client's org.
 */

const sent: unknown[][] = [];

beforeEach(() => {
  sent.length = 0;
  setContextLoaded(false);
  vi.stubGlobal("window", {
    gtag: (...args: unknown[]) => { sent.push(args); },
  });
});

describe("analytics confidentiality", () => {
  it("sends nothing at all while a client context is loaded", () => {
    setContextLoaded(true);
    track("strategy_changed", { strategy: "gitflow" });
    trackOnce("platform_changed", { platform: "single-org" });
    track("board_link_copied", {});
    expect(sent).toHaveLength(0);
  });

  it("resumes once the context is unloaded", () => {
    setContextLoaded(true);
    track("strategy_changed", { strategy: "gitflow" });
    setContextLoaded(false);
    track("strategy_changed", { strategy: "gitflow" });
    expect(sent).toHaveLength(1);
  });

  /** A future call site must not be able to introduce free text by accident. */
  it("drops any key not on the allow-list", () => {
    track("x", {
      strategy: "trunk",
      clientName: "Meridian Bank",
      note: "confidential",
    } as never);
    expect(sent).toHaveLength(1);
    const params = sent[0][2] as Record<string, unknown>;
    expect(params).toEqual({ strategy: "trunk" });
    expect(JSON.stringify(params)).not.toMatch(/Meridian|confidential/i);
  });

  it("drops values that look like prose rather than an id", () => {
    // Right key, wrong shape: a label from a context file must not ride along.
    track("x", { strategy: "Vendor tool pins record config to one branch" });
    expect((sent[0][2] as Record<string, unknown>).strategy).toBeUndefined();
  });

  it("accepts the tool's own vocabulary and small numbers", () => {
    track("x", { strategy: "gitflow", platform: "single-org", teams: 9.6 });
    expect(sent[0][2]).toEqual({ strategy: "gitflow", platform: "single-org", teams: 10 });
  });

  it("does not repeat an identical event, so a slider drag sends one", () => {
    for (let i = 0; i < 20; i++) trackOnce("platform_changed", { platform: "k8s" });
    expect(sent).toHaveLength(1);
    trackOnce("platform_changed", { platform: "mobile" });
    expect(sent).toHaveLength(2);
  });

  it("is inert when the host page has no analytics at all", () => {
    vi.stubGlobal("window", {});
    expect(() => track("strategy_changed", { strategy: "trunk" })).not.toThrow();
  });
});
