# Signal Box

Release strategy contention simulator. Branching strategies don't remove contention — they decide where it queues. Signal Box draws each strategy as a railway track diagram: branches are tracks, environments are stations, merges are junctions, and contention is signals at danger with changesets queuing behind them.

Modelled for Salesforce single-org development (where repo separation does not partition the org), extensible to any stack via the factor tables in `src/engine.ts`.

## Design

The board follows the host site's design system. `software-insights-blog/DESIGN.md`
is the source of truth; the tokens are mirrored at the top of `src/style.css` and
should be updated there when it changes. Bodoni Moda for display, Newsreader for
reading, IBM Plex Mono for labels and figures, the archived-paper palette, and
`border-radius: 0` throughout. The site's own nav and footer wrap the tool so it
is part of the site rather than an orphaned page.

Fonts are self-hosted from `src/fonts/` (latin subsets, OFL licensed). The site's
Content Security Policy allows `font-src 'self'` and `style-src 'self'
'unsafe-inline'` only, so a Google Fonts stylesheet and its font files would both
be refused — and self-hosting removes a third-party request, which suits a tool
that advertises keeping your data local.

### Severity is ink, not colour

On the old dark panel, severity was a signal aspect: green, amber, red. That does
not survive the move to paper. A red lamp on archived paper stops reading as
"danger" and starts competing with the site's correction red, which already means
something else.

Severity is now carried by **ink density and mark state** — an open disc is clear,
mid-grey is caution, solid ink is serious — with correction red spent only on the
worst case, which is exactly what a proofreader's red is for. Because correction
red is *lighter* than lead-depth, danger would read softer than serious in
greyscale, so the ring weight grows with severity too and the worst mark carries
the heaviest ink ring. The level is also always stated in words. The result reads
correctly printed, photocopied, or by someone who cannot distinguish the hues.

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

The public tool ships with generic strategies only. Client-specific reality is loaded at runtime as a JSON file via the drop zone. **Files are read with the browser FileReader API and never leave the machine** — there is no server and no storage. Keep confidential context files out of this repo.

The hosted copy at `softwareinsights.dev/tools/signalbox/` inherits that site's
Google Analytics and its Consent Mode v2 banner, which defaults every signal to
denied until a visitor accepts. **No measurement ever touches a context file.**
`src/analytics.ts` enforces this structurally rather than by convention: events
carry only ids from the tool's own fixed vocabulary, free text is dropped by a
guard rather than trusted, and while a context is loaded no event fires at all.
A locally-run copy has no analytics of any kind.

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

### Where the numbers come from

Contention is computed from queueing maths, not from fitted curves. Each shared
step has an arrival rate, a service time and a number of servers; the wait comes
from Sakasegawa's approximation for M/M/c, which reduces to the exact M/M/1
result at a single server. The "grows slowly then suddenly" shape the board
argues for is that formula's rho/(1-rho) term, not a chosen exponent — at 50%
utilisation a change waits about one service time, at 90% nine, at 95% nineteen.

Coordination is the one dimension that isn't a queue. It comes from Brooks:
pairwise links across n teams grow as n(n-1)/2, scaled by how much of the system
is actually shared.

This replaced roughly sixty opaque constants — four base coefficients, four
exponents, four divisors, sixteen branch factors, twelve repo factors and eleven
mitigation multipliers. What remains lives in `src/model.ts` and is deliberately
expressed in units a person can check: how many changes a team merges a week,
how long a branch lives, how long a validation deploy takes, how many run at
once. **These are still judgment.** The difference is that "our branches live
three weeks, not one" is a conversation a client can have, and "our exponent is
1.42" is not. A context file can override any of them per engagement.

Two anchors come from published work rather than assertion: the baseline merge
conflict rate (~1 in 5, measured across 143 open-source projects) and the finding
that branch duration, changed files and committer count are the strongest
predictors of conflict (182,273 merge scenarios across 80 projects). Neither was
measured on a ten-team Salesforce org, so treat them as order-of-magnitude
anchors rather than calibration.

### Over capacity is a state, not a score

When more work arrives at a step than it can clear, the queue never settles and
the textbook wait is undefined. The board says so explicitly rather than
reporting a saturated number: those dimensions read "over capacity — backlog
keeps growing", and the stages responsible are named. Ranking still works, via
how much backlog a week of load builds.

### The scale saturates by design, and says so

Each dimension passes through a soft ceiling rather than being clipped at 100.
Below the danger threshold (70) nothing is altered; above it values approach 100
asymptotically and stay ordered. Hard-clipping used to destroy the ranking
exactly where the argument matters most. Where a dimension is past the end of the
scale the gauge carries a `+` and the uncompressed figure.

### Cost is derived, and split by kind

The money figure used to be `total/100 * 0.35` — a flat guess that scaled the
whole number linearly. It is now computed from the predicted waits, as three
things that are each what they claim to be:

- **conflict rework** — hours engineers genuinely spend resolving conflicts
- **coordination** — hours genuinely spent keeping cross-team links alive
- **blocked waiting** — time a team cannot use because it has no environment,
  net of what it redirects elsewhere

The deploy queue is deliberately **absent** from the money figure. A change
queueing for production does not consume the team's hours — they move on to the
next thing. It costs **lead time**, which is reported separately, because it is
a time-to-market cost rather than a payroll one. This distinction is what the
flat model could not express: moving off a single shared org barely changes
engineer-days and improves lead time by an order of magnitude.

One guess remains, and it is at least nameable: how much of blocked time a team
successfully redirects (`blockedRecovery`, currently 0.7). Effort durations in
the plan are judgment too, as stated there.

The absolute numbers have no external meaning. The ordering, the relative sizes
and the shape are the defensible parts; calibrate against real merge-conflict
rates, deploy queue waits and environment booking data before betting a
programme on any of it.

## Roadmap candidates

- Custom topology in context files (define your own branches/environments)
- Runtime presets beyond Salesforce (k8s microservices, data platforms, mobile release trains)
