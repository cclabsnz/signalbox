/**
 * Escape text destined for an innerHTML template.
 *
 * Context files are author-supplied JSON — constraint labels, notes, and
 * environment annotations all land in HTML and SVG templates. They are loaded
 * from the user's own disk, but "someone sent me a context file" is a plausible
 * enough route that these strings are treated as untrusted.
 */
export function esc(v: unknown): string {
  return String(v)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
