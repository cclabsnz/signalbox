import { defineConfig } from "vite";

/**
 * The board is served from a sub-path on softwareinsights.dev, so assets have
 * to be emitted with that prefix. Local dev and a standalone deploy still want
 * the root, hence the env var rather than a hardcoded base.
 *
 *   pnpm build                              -> assets at /
 *   BASE=/tools/signalbox/ pnpm build       -> assets at /tools/signalbox/
 */
export default defineConfig({
  base: process.env.BASE || "/",
});
