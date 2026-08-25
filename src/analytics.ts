/**
 * Usage measurement, with one rule that is not negotiable.
 *
 * **Nothing derived from a loaded client context is ever sent, and no event is
 * sent at all while a context is loaded.** The tool's whole proposition is that
 * a client's reality stays on the machine it was opened on. Measuring which
 * strategies people explore is fine; measuring anything about someone's actual
 * org is not, and the difference is enforced here rather than remembered at
 * each call site.
 *
 * Consent is inherited from the host site's Consent Mode v2 banner
 * (/consent.js), which defaults every signal to denied. Until a visitor
 * accepts, gtag buffers and sends nothing.
 */

type Params = Record<string, string | number | boolean>;

declare global {
  interface Window {
    gtag?: (...args: unknown[]) => void;
  }
}

/**
 * Set whenever a context file is open. While true, `track` is inert — the
 * board is showing a real client's shape and none of it is ours to count.
 */
let contextLoaded = false;

export function setContextLoaded(loaded: boolean) {
  contextLoaded = loaded;
}

/** Keys a payload may contain. Anything else is dropped rather than trusted. */
const ALLOWED_KEYS = new Set(["strategy", "platform", "repo", "teams", "audience", "mitigation", "on"]);

/**
 * Values are only ever ids from the tool's own fixed vocabulary or small
 * integers. Free text never reaches this function, but the guard means a future
 * call site cannot introduce it by accident.
 */
function safe(params: Params): Params {
  const out: Params = {};
  for (const [k, v] of Object.entries(params)) {
    if (!ALLOWED_KEYS.has(k)) continue;
    if (typeof v === "number") out[k] = Math.round(v);
    else if (typeof v === "boolean") out[k] = v;
    else if (/^[a-z0-9_-]{1,32}$/i.test(v)) out[k] = v;
  }
  return out;
}

export function track(event: string, params: Params = {}) {
  if (contextLoaded) return;
  if (typeof window === "undefined" || typeof window.gtag !== "function") return;
  window.gtag("event", event, safe(params));
}

/**
 * Fire once per distinct value rather than on every keystroke or drag — a
 * teams slider would otherwise emit an event per pixel.
 */
const lastSeen = new Map<string, string>();

export function trackOnce(event: string, params: Params = {}) {
  const key = event + JSON.stringify(safe(params));
  if (lastSeen.get(event) === key) return;
  lastSeen.set(event, key);
  track(event, params);
}
