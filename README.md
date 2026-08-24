# Signal Box

Release strategy contention simulator. Branching strategies don't remove contention — they decide where it queues. Signal Box draws each strategy as a railway track diagram: branches are tracks, environments are stations, merges are junctions, and contention is signals at danger with changesets queuing behind them.

Modelled for Salesforce single-org development (where repo separation does not partition the org), extensible to any stack via the factor tables in `src/engine.ts`.

## Run it

```bash
pnpm install
pnpm dev       # local dev server
pnpm build     # type-check + production build into dist/
pnpm preview   # serve the production build locally
```

Static output — deploy `dist/` anywhere (Vercel, Netlify, GitHub Pages, an S3 bucket).

## Client contexts

The public tool ships with generic strategies only. Client-specific reality is loaded at runtime as a JSON file via the drop zone. **Files are read with the browser FileReader API and never leave the machine** — there is no server, no analytics, no storage. Keep confidential context files out of this repo.

### Schema (version 1)

```jsonc
{
  "version": 1,
  "name": "Client name",           // shown in the UI
  "confidential": true,             // shows a badge as a reminder
  "defaults": {                     // optional — preset the controls
    "teams": 6,
    "strategy": "release",          // trunk | release | gitflow | envbr
    "repo": "mono",                 // mono | multi | hybrid
    "runtime": "single-org",        // single-org | multi-org | independent
    "mitigations": ["own", "mq"]    // mq | pkg | own | scratch | flags
  },
  "constraints": [                  // optional — client-specific multipliers
    {
      "id": "vendor-rbc",
      "label": "Human-readable constraint name",
      "affects": { "merge": 1.2, "deploy": 1.1 },  // per-dimension multipliers
      "note": "Shown in the 'reading the board' insights."
    }
  ],
  "annotations": [                  // optional — relabel environment boxes
    { "target": "uat", "text": "shared with CRM program" }
  ]
}
```

`public/contexts/example-meridian.json` is a fictional worked example.

## Sharing a board

**Copy a link to this board** puts the current settings in the URL — strategy, teams,
repo model, deploy target, mitigations, audience, and the cost assumptions:

```
https://your-host/#s=gitflow&t=7&r=multi&m=own,flags&a=expert&dr=1500
```

Values matching the defaults are left out, so a lightly-tuned board makes a short link.
Anything unrecognised or out of range is dropped or clamped on open, so a hand-edited
link still lands on a usable board.

**A loaded client context is never encoded** — not its name, its constraints, or its
annotations. While a context is loaded, link sharing is switched off entirely and any
settings already in the address bar are cleared, so a client's real team count and
strategy can't leave the machine in a copied link either.

## Honest limits

The exponents and multipliers are judgment shaped like the research (trunk-based scales roughly linearly with teams, long-lived branches superlinearly) — not calibrated measurements. Directionally useful for a conversation; calibrate against real merge-conflict rates, deploy queue waits, and sandbox booking data before betting a program on the numbers.

## Roadmap candidates

- Custom topology in context files (define your own branches/environments)
- Runtime presets beyond Salesforce (k8s microservices, data platforms, mobile release trains)
