import type { Config, ImpactInputs, Mitigation, RepoModel, Strategy } from "./engine";
import { PLATFORMS } from "./platforms";
import type { Audience } from "./topology";

/**
 * Board state <-> URL hash.
 *
 * Only the board *settings* are ever serialised — strategy, team count, repo
 * model, deploy target, mitigations, audience, and the cost assumptions.
 * A loaded client context is never encoded: not its name, not its constraint
 * multipliers, not its annotations. main.ts additionally stops writing the
 * hash while a context is loaded, so a client's real team count and strategy
 * can't leak into a copied link either.
 */

export interface BoardState {
  cfg: Config;
  audience: Audience;
  impact: ImpactInputs;
}

const STRATEGIES: Strategy[] = ["trunk", "release", "gitflow", "envbr"];
const REPOS: RepoModel[] = ["mono", "multi", "hybrid"];
const MITIGATIONS: Mitigation[] = ["mq", "pkg", "own", "scratch", "flags"];
const AUDIENCES: Audience[] = ["plain", "expert"];

/** Mirrors the initial config in main.ts and the input defaults in index.html. */
export const DEFAULTS = {
  strategy: "trunk" as Strategy,
  repo: "mono" as RepoModel,
  teams: 4,
  runtime: "single-org",
  audience: "plain" as Audience,
  teamSize: 6,
  dayRate: 1200,
  workDays: 20,
};

/** Matches the min/max on the range and number inputs in index.html. */
const RANGES = {
  teams: [1, 12],
  teamSize: [1, 20],
  dayRate: [100, 5000],
  workDays: [10, 25],
} as const;

/** Values equal to the default are omitted, so a shared link stays short and readable. */
export function encodeBoard(s: BoardState): string {
  const p = new URLSearchParams();
  if (s.cfg.strategy !== DEFAULTS.strategy) p.set("s", s.cfg.strategy);
  if (s.cfg.teams !== DEFAULTS.teams) p.set("t", String(s.cfg.teams));
  if (s.cfg.repo !== DEFAULTS.repo) p.set("r", s.cfg.repo);
  if (s.cfg.runtime !== DEFAULTS.runtime) p.set("rt", s.cfg.runtime);

  const on = MITIGATIONS.filter((k) => s.cfg.mitigations.has(k));
  if (on.length) p.set("m", on.join(","));

  if (s.audience !== DEFAULTS.audience) p.set("a", s.audience);
  if (s.impact.teamSize !== DEFAULTS.teamSize) p.set("ts", String(s.impact.teamSize));
  if (s.impact.dayRate !== DEFAULTS.dayRate) p.set("dr", String(s.impact.dayRate));
  if (s.impact.workDays !== DEFAULTS.workDays) p.set("wd", String(s.impact.workDays));

  return p.toString();
}

function num(raw: string | null, [lo, hi]: readonly [number, number]): number | null {
  if (raw === null) return null;
  const n = Math.round(Number(raw));
  if (!Number.isFinite(n)) return null;
  return Math.min(hi, Math.max(lo, n));
}

function oneOf<T extends string>(raw: string | null, allowed: T[]): T | null {
  return raw !== null && (allowed as string[]).includes(raw) ? (raw as T) : null;
}

/**
 * Parse a hash into a patch. Unknown or out-of-range values are dropped rather
 * than throwing, so a mangled link still opens a usable board.
 */
export function decodeBoard(hash: string): Partial<BoardState & { hadAny: boolean }> {
  const q = hash.replace(/^#/, "");
  if (!q) return {};
  const p = new URLSearchParams(q);

  const strategy = oneOf(p.get("s"), STRATEGIES);
  const repo = oneOf(p.get("r"), REPOS);
  const audience = oneOf(p.get("a"), AUDIENCES);
  const teams = num(p.get("t"), RANGES.teams);

  const rtRaw = p.get("rt");
  // Pack ids intentionally reuse the old runtime ids, so links already in
  // circulation (rt=single-org, multi-org, independent) still resolve.
  const runtime = rtRaw && PLATFORMS.some((pk) => pk.id === rtRaw) ? rtRaw : null;

  const mRaw = p.get("m");
  const mitigations = mRaw
    ? new Set(mRaw.split(",").filter((k): k is Mitigation => (MITIGATIONS as string[]).includes(k)))
    : null;

  const teamSize = num(p.get("ts"), RANGES.teamSize);
  const dayRate = num(p.get("dr"), RANGES.dayRate);
  const workDays = num(p.get("wd"), RANGES.workDays);

  const cfg: Partial<Config> = {};
  if (strategy) cfg.strategy = strategy;
  if (repo) cfg.repo = repo;
  if (runtime) cfg.runtime = runtime;
  if (teams !== null) cfg.teams = teams;
  if (mitigations) cfg.mitigations = mitigations;

  const impact: Partial<ImpactInputs> = {};
  if (teamSize !== null) impact.teamSize = teamSize;
  if (dayRate !== null) impact.dayRate = dayRate;
  if (workDays !== null) impact.workDays = workDays;

  return {
    hadAny: [...p.keys()].length > 0,
    ...(Object.keys(cfg).length ? { cfg: cfg as Config } : {}),
    ...(audience ? { audience } : {}),
    ...(Object.keys(impact).length ? { impact: impact as ImpactInputs } : {}),
  };
}

export function boardUrl(s: BoardState): string {
  const q = encodeBoard(s);
  const base = location.origin + location.pathname + location.search;
  return q ? `${base}#${q}` : base;
}

/** Rewrites the address bar without pushing history entries. */
export function writeHash(s: BoardState) {
  const q = encodeBoard(s);
  const url = q ? `#${q}` : location.pathname + location.search;
  history.replaceState(null, "", url);
}

/** Clipboard API needs a secure context; fall back to a throwaway textarea. */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through to the legacy path */
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.cssText = "position:fixed;top:-1000px;opacity:0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}
