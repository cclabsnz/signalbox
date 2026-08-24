# Signal Box

Release strategy contention simulator. Branching strategies don't remove contention — they decide where it queues. Signal Box draws each strategy as a railway track diagram: branches are tracks, environments are stations, merges are junctions, and contention is signals at danger with changesets queuing behind them.

Modelled for Salesforce single-org development (where repo separation does not partition the org), extensible to any stack via the factor tables in `src/engine.ts`.

## Run it

```bash
pnpm install
pnpm dev         # local dev server
pnpm test        # concept-registry integrity tests
pnpm build       # type-check + tests + production build into dist/
pnpm preview     # serve the production build locally
pnpm reference   # regenerate reference.html from the concept registry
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

## What it's built on

Every claim the board makes names the work it leans on. `src/concepts.ts` is the
registry: concepts, the source each comes from, what problem each takes off the
table, and which contention dimension and mitigation it grounds. Citations appear
as chips on the insights and gauges; clicking one opens the concept with its
source, its claim, and what it compounds with.

The sources are Reinertsen's *Principles of Product Development Flow* (queueing —
why contention is superlinear in team count rather than proportional), *Accelerate*
(independent deployability and short-lived branches as measured predictors),
*Team Topologies* (cognitive load, fracture planes, team APIs), *Continuous Delivery*
(the deployment pipeline, separating deploy from release), Conway, and Farley's
*Modern Software Engineering*.

The more interesting layer is `SYNERGIES` — where the ideas compound, and what
specifically fails when a team adopts one half of a pairing. That part is in none
of the books individually. Trunk-based development over a tightly coupled runtime
is the canonical example: it doesn't remove contention, it relocates it from Git,
where you can see it, to the deploy queue, where you can't.

`pnpm reference` generates a standalone, shareable page of the whole lineage from
that same registry, so the client-facing artifact can't drift from what the tool
actually cites.

## What to do about it

The board answers three questions in order: what your structure looks like, what
is queueing in it, and what to do about that. The third is `src/remediate.ts` —
a sequenced path rather than a list of levers.

It walks a greedy search on value per week. The deltas are real: each candidate
is scored by actually running `computeScores` with that mitigation applied, so
the projection matches what the board would show if you toggled it.

**The ordering is the synergy layer read as dependencies.** "Loose coupling with
no team boundary behind it decays back into coupling" is the statement that an
ownership map precedes packages. Every prerequisite edge names the pairing it
comes from, and a test fails if one cites a pairing that isn't in `SYNERGIES`.

Prerequisites are costed as bundles. An ownership map barely moves the score on
its own, so evaluating moves in isolation would never recommend it and packages
would stay permanently blocked — a blocked move is priced as prerequisites plus
the move, and the first step is emitted labelled with what it unlocks.

Cautions are conditional. A merge queue on a shared runtime is flagged as moving
the wait rather than removing it; that warning disappears on a platform where
teams already deploy independently, because there it isn't true.

### Effort estimates

**These are judgment with no source behind them, and they are the weakest numbers
in the tool.** Unlike the exponents, a duration reads as a commitment. So they
render as a scale ("about a quarter") and never as a date, they are
platform-specific (carving up a shared org is not carving up a service), and the
sequence and relative size are the useful part. Treat the weeks as something to
argue with.

## The flow simulation

The moving dots are a small discrete queueing simulation, not decoration. Each
stage has a service time scaled by its contention score and a number of servers,
so changes physically stack up behind whatever can't keep up.

`Stage.servers` is what makes platforms feel different: a Salesforce validation
deploy serialises behind a full Apex test run (1), a CI runner pool does not (4).
At eleven teams the Salesforce board piles ten changes behind the validation
gate; Kubernetes at the same arrival rate has none, and below about six teams
neither queues at all. That knee is the point.

Nothing in the simulation feeds the score. The scores drive the service times and
the queues are the consequence — it is an illustration of the model, not a
second model.

## Honest limits

The sources justify the **direction** of every claim, never the **magnitude**. That
coordination cost rises faster than headcount, that queues grow nonlinearly as a
shared step approaches capacity, that independent deployability is the structural
lever rather than a branching pattern — those are the literature talking. The
exponents and multipliers that encode them are judgment shaped like the research,
not calibrated measurements.

Citing Team Topologies for a direction is legitimate. Citing it for a coefficient
would not be, and the concept layer must not be read as laundering the arithmetic
into something measured. Calibrate against real merge-conflict rates, deploy queue
waits, and sandbox booking data before betting a program on the numbers.

Claims in the registry are paraphrase, never quotation — there is a test asserting it.

### The scale saturates by design, and says so

Each dimension passes through a soft ceiling rather than being clipped at 100.
Below the danger threshold (70) nothing is altered at all; above it values
approach 100 asymptotically and stay ordered. Hard-clipping used to destroy the
ranking exactly where the argument matters most — at ten teams on a shared org,
deploy computed to 127 and coordination to 103 and both displayed as 100, so a
materially worse board looked identical to a merely bad one.

Where a dimension is past the end of the scale the gauge carries a `+` and the
uncompressed figure. `Scores.raw` keeps the uncompressed values so the board can
be honest about it rather than presenting a compressed number as the real one.

## Roadmap candidates

- Custom topology in context files (define your own branches/environments)
- Runtime presets beyond Salesforce (k8s microservices, data platforms, mobile release trains)
