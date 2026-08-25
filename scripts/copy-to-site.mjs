/**
 * Copies the built board into the blog's public directory.
 *
 * Signal Box ships as static files inside softwareinsights.dev rather than as
 * its own deployment: no DNS to change, one consent story, and the links point
 * at your own domain instead of a hosting provider's.
 *
 *   pnpm deploy:site   (builds with the right base, then copies)
 */
import { cp, mkdir, rm, readdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { resolve } from "node:path";

const SITE = resolve(process.cwd(), "../software-insights-blog");
const TARGET = resolve(SITE, "public/tools/signalbox");

if (!existsSync(SITE)) {
  console.error(`Blog repo not found at ${SITE}\nClone it alongside this one, or copy dist/ across by hand.`);
  process.exit(1);
}

await rm(TARGET, { recursive: true, force: true });
await mkdir(TARGET, { recursive: true });
await cp(resolve(process.cwd(), "dist"), TARGET, { recursive: true });

const files = await readdir(TARGET, { recursive: true });
console.log(`Copied ${files.length} entries to ${TARGET}`);
console.log("Commit and deploy the blog to publish.");
