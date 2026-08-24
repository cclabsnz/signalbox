import type { Dim, Mitigation } from "./engine";

/**
 * The literature this model leans on.
 *
 * The rule this file exists to enforce: the sources justify the *direction* of
 * every claim, never the magnitude. "Coordination cost rises faster than team
 * count" is Reinertsen and Team Topologies talking. The 1.25 exponent that
 * encodes it is judgment, and no citation here should be read as calibrating
 * it. See "Honest limits" in the README.
 *
 * Claims are paraphrase, never quotation.
 */

export interface Source {
  id: string;
  title: string;
  authors: string;
  year: number;
  url?: string;
}

export const SOURCES: Source[] = [
  {
    id: "flow",
    title: "The Principles of Product Development Flow",
    authors: "Donald G. Reinertsen",
    year: 2009,
  },
  {
    id: "accelerate",
    title: "Accelerate: The Science of Lean Software and DevOps",
    authors: "Nicole Forsgren, Jez Humble, Gene Kim",
    year: 2018,
  },
  {
    id: "team-topologies",
    title: "Team Topologies",
    authors: "Matthew Skelton, Manuel Pais",
    year: 2019,
    url: "https://teamtopologies.com/key-concepts",
  },
  {
    id: "continuous-delivery",
    title: "Continuous Delivery",
    authors: "Jez Humble, David Farley",
    year: 2010,
  },
  {
    id: "conway",
    title: "How Do Committees Invent?",
    authors: "Melvin E. Conway",
    year: 1968,
  },
  {
    id: "brooks",
    title: "The Mythical Man-Month",
    authors: "Frederick P. Brooks Jr.",
    year: 1975,
  },
  {
    id: "mse",
    title: "Modern Software Engineering",
    authors: "David Farley",
    year: 2021,
  },
];

export interface Concept {
  id: string;
  name: string;
  source: string;
  /** What the source argues, in our words — never quoted. */
  claim: string;
  /** Same claim without the jargon, for the plain-English audience. */
  plainClaim: string;
  /** The problem it takes off the table. */
  removes: string;
  /** Which contention dimensions it bears on. */
  dims: Dim[];
  /** Which mitigations it provides the rationale for. */
  mitigations?: Mitigation[];
}

export const CONCEPTS: Concept[] = [
  {
    id: "queueing-utilisation",
    name: "Queues grow nonlinearly with utilisation",
    source: "flow",
    claim:
      "Wait time is not proportional to load. As a shared resource approaches capacity, queue length rises sharply rather than steadily, so the last increment of load costs far more than the first.",
    plainClaim:
      "Waiting doesn't grow steadily as you add work — it grows slowly, then suddenly. The busier a shared step already is, the more each extra team costs.",
    removes:
      "The planning assumption that two teams cost twice one team. It is why this board uses exponents above 1 rather than flat multipliers.",
    dims: ["merge", "deploy", "env", "coord"],
  },
  {
    id: "batch-size",
    name: "Small batches cut cycle time",
    source: "flow",
    claim:
      "Reducing batch size shortens cycle time and dampens variability, and it is usually the cheaper lever because it does not require reducing the amount of work in flight.",
    plainClaim:
      "Ship smaller pieces more often. It shortens the wait and makes the wait more predictable — and you don't have to do less work to get it.",
    removes:
      "Large, risky, infrequent releases whose failure is hard to attribute and expensive to unwind.",
    dims: ["merge", "deploy"],
    mitigations: ["mq", "flags"],
  },
  {
    id: "wip-limits",
    name: "Constrain work in progress",
    source: "flow",
    claim:
      "Capping the number of items in flight is the most direct control on queue size, because it bounds utilisation of the shared steps rather than trying to speed them up.",
    plainClaim:
      "Limit how many things are on the go at once. Starting less is the fastest way to finish more.",
    removes:
      "Silent queueing — work that looks 'in progress' on a board while it is actually waiting on a shared step.",
    dims: ["coord", "env"],
  },
  {
    id: "loose-coupling",
    name: "Loosely coupled architecture",
    source: "accelerate",
    claim:
      "The ability to test and deploy a part of the system independently — without coordinating with other teams or waiting for a release window — was among the strongest predictors of delivery performance in the research.",
    plainClaim:
      "Teams should be able to ship their piece without asking anyone else's permission or waiting for a shared release date.",
    removes:
      "Deploy-time collisions and release windows. This is the lever that structurally reduces contention rather than relocating it.",
    dims: ["deploy", "coord"],
    mitigations: ["pkg"],
  },
  {
    id: "short-lived-branches",
    name: "Short-lived branches",
    source: "accelerate",
    claim:
      "Working on trunk with branches that live less than a day correlates with higher delivery performance. Long-lived branches defer integration, and deferred integration accrues interest.",
    plainClaim:
      "Join work back together at least daily. The longer two people's work sits apart, the harder and riskier it gets to combine.",
    removes:
      "Big-bang merges and the back-promotion tax that follows them.",
    dims: ["merge"],
    mitigations: ["mq"],
  },
  {
    id: "deployment-pipeline",
    name: "One automated path to production",
    source: "continuous-delivery",
    claim:
      "Every change travels the same automated pipeline, and environments are provisioned on demand rather than booked. Manual promotion steps and hand-held environments are where serialisation hides.",
    plainClaim:
      "Every change goes through the same automatic route, and test environments are created on demand instead of booked like meeting rooms.",
    removes:
      "Environment booking queues and the drift between what was tested and what ships.",
    dims: ["env", "deploy"],
    mitigations: ["scratch"],
  },
  {
    id: "branch-by-abstraction",
    name: "Separate deploy from release",
    source: "continuous-delivery",
    claim:
      "Feature toggles and branch by abstraction let unfinished work be integrated continuously while staying dark in production, so integration frequency stops being governed by feature readiness.",
    plainClaim:
      "Ship the code switched off. That way work can be combined early and often without waiting for the whole feature to be finished.",
    removes:
      "The excuse for long-lived branches — 'we can't merge, it isn't finished'.",
    dims: ["merge", "deploy"],
    mitigations: ["flags"],
  },
  {
    id: "cognitive-load",
    name: "Limit cognitive load per team",
    source: "team-topologies",
    claim:
      "A team has a finite capacity for the amount of system it can hold in its head. Exceeding it degrades delivery in ways that look like process problems but are not fixable with more process.",
    plainClaim:
      "There's a limit to how much of a system one team can keep in its head. Past it, things get slower — and more meetings won't fix it.",
    removes:
      "The reflex to answer slow delivery with more coordination, which raises load rather than lowering it.",
    dims: ["coord"],
  },
  {
    id: "fracture-planes",
    name: "Split along natural seams",
    source: "team-topologies",
    claim:
      "Divide the system along genuine seams — domain, change cadence, risk, compliance — so that teams end up owning something they can change alone. Splits that ignore the seams produce ownership on paper and coupling in practice.",
    plainClaim:
      "Divide the system where it naturally wants to divide, so each team owns something it can change without touching anyone else's work.",
    removes:
      "Ownership boundaries that don't hold — the reason repository splits don't partition a shared runtime.",
    dims: ["merge", "deploy", "coord"],
    mitigations: ["pkg", "own"],
  },
  {
    id: "team-api",
    name: "Make the team boundary explicit",
    source: "team-topologies",
    claim:
      "Treat what a team owns and how others interact with it as a deliberate, published interface rather than something discovered through escalation.",
    plainClaim:
      "Write down what each team owns and how to work with them, instead of finding out by escalating when something breaks.",
    removes:
      "Ambiguous ownership of shared components, and the cherry-picking accidents that follow it.",
    dims: ["coord", "merge"],
    mitigations: ["own"],
  },
  {
    id: "x-as-a-service",
    name: "Prefer service over collaboration",
    source: "team-topologies",
    claim:
      "Collaboration is expensive and appropriate for genuine discovery. Where a capability is well understood, consuming it as a service removes ongoing coordination instead of institutionalising it.",
    plainClaim:
      "Working closely together is costly and worth it while you're figuring something out. Once it's understood, turn it into a service others just use.",
    removes:
      "Permanent standing coordination between teams that no longer need to be discovering anything together.",
    dims: ["coord"],
  },
  {
    id: "conways-law",
    name: "Conway's law",
    source: "conway",
    claim:
      "A system's structure tends to mirror the communication structure of the organisation that builds it. Change the team boundaries and the architecture follows; leave them and the old architecture reasserts itself.",
    plainClaim:
      "Systems end up shaped like the organisation that built them. Rearranging the code without rearranging the teams doesn't hold.",
    removes:
      "The belief that a repository layout can impose a boundary the runtime does not actually have.",
    dims: ["merge", "deploy", "coord"],
  },
  {
    id: "communication-paths",
    name: "Links grow faster than hands",
    source: "brooks",
    claim:
      "The number of pairs who must stay aligned rises as n(n-1)/2, so each person added brings more links to maintain than capacity to use. Coordination cost is superlinear in headcount for arithmetic reasons, before any question of process.",
    plainClaim:
      "Every person you add has to stay in step with everyone already there, so the number of conversations grows much faster than the number of people.",
    removes:
      "The expectation that a team which is behind can be helped by adding people to it. It is also the reason this board computes coordination from pairs rather than from headcount.",
    dims: ["coord"],
    mitigations: ["own"],
  },
  {
    id: "coupling-cohesion",
    name: "Manage coupling deliberately",
    source: "mse",
    claim:
      "Coupling is the property that determines how much of the system you must understand and coordinate to make a change. Treating it as a first-class design constraint is what keeps change local.",
    plainClaim:
      "How tangled things are decides how much you must understand — and how many people you must ask — to change anything.",
    removes:
      "Change blast radius that grows with the system rather than staying local to the thing being changed.",
    dims: ["merge", "deploy"],
    mitigations: ["pkg"],
  },
];

/**
 * Where the ideas compound. This is the part that is not in any single book:
 * each pairing does something neither concept achieves alone, and `alone`
 * names the specific failure of adopting one without the other.
 */
export interface Synergy {
  a: string;
  b: string;
  title: string;
  claim: string;
  alone: string;
}

export const SYNERGIES: Synergy[] = [
  {
    a: "short-lived-branches",
    b: "loose-coupling",
    title: "Trunk-based development needs somewhere to deploy to",
    claim:
      "Short-lived branches remove the merge queue; independent deployability removes the deploy queue. Together they shorten the whole path from change to production.",
    alone:
      "Trunk-based development over a tightly coupled runtime doesn't remove contention — it relocates it from Git, where you can see it, to the deploy queue, where you can't. This is the single most common way the practice is adopted and fails.",
  },
  {
    a: "loose-coupling",
    b: "fracture-planes",
    title: "The measured outcome and the mechanism that produces it",
    claim:
      "Accelerate establishes that independent deployability predicts performance; Team Topologies supplies the means — split along real seams so a team owns something it can change alone.",
    alone:
      "Loose coupling as an aspiration with no team boundary behind it decays back into coupling, because Conway's law is still running in the background.",
  },
  {
    a: "conways-law",
    b: "fracture-planes",
    title: "Diagnosis and prescription",
    claim:
      "Conway explains why an architecture keeps reverting to the shape of the org chart. Fracture planes turn that into a deliberate move: choose the team boundaries you want the architecture to have.",
    alone:
      "Knowing Conway's law without acting on team boundaries just explains the problem more precisely each time it recurs.",
  },
  {
    a: "queueing-utilisation",
    b: "batch-size",
    title: "Two levers on the same queue",
    claim:
      "Queue length responds to both how loaded a shared step is and how large each item is. Batch size is usually the available lever, because reducing the number of teams rarely is.",
    alone:
      "Cutting batch size while a shared step sits near capacity gives disappointing results — the wait is dominated by utilisation, not item size.",
  },
  {
    a: "communication-paths",
    b: "fracture-planes",
    title: "Why the boundary is the only real answer to coordination cost",
    claim:
      "If links scale as n(n-1)/2, the only way to bend the curve is to stop pairs needing to be linked at all — which is what splitting along a genuine seam does.",
    alone:
      "Knowing coordination grows superlinearly, with no change to team boundaries, produces better-run meetings about the same number of dependencies.",
  },
  {
    a: "cognitive-load",
    b: "x-as-a-service",
    title: "Why a platform reduces coordination rather than adding a team",
    claim:
      "Cognitive load explains why coordination cost climbs; consuming a capability as a service is the interaction mode that lowers it, by removing the need to hold that part of the system in mind at all.",
    alone:
      "Naming cognitive load without changing how teams interact turns it into vocabulary for the problem rather than a fix.",
  },
  {
    a: "batch-size",
    b: "deployment-pipeline",
    title: "Small batches only pay off through a fast path",
    claim:
      "Shrinking batches raises the number of trips through the pipeline, so the pipeline's speed and automation set the ceiling on the benefit.",
    alone:
      "Smaller batches pushed through a slow, partly manual promotion path multiply the manual work and can make throughput worse.",
  },
  {
    a: "branch-by-abstraction",
    b: "short-lived-branches",
    title: "Removes the last defence of the long-lived branch",
    claim:
      "Toggles decouple integration from feature completeness, so 'it isn't finished' stops being a reason to hold work on a branch.",
    alone:
      "Mandating short-lived branches without a way to ship unfinished work safely pushes teams into either premature release or covert long-lived branches.",
  },
];

const bySource = new Map(SOURCES.map((s) => [s.id, s]));
const byId = new Map(CONCEPTS.map((c) => [c.id, c]));

export const sourceOf = (c: Concept) => bySource.get(c.source);
export const conceptById = (id: string) => byId.get(id);

/** Concepts bearing on a contention dimension, e.g. for the gauge chips. */
export function conceptsForDim(dim: Dim): Concept[] {
  return CONCEPTS.filter((c) => c.dims.includes(dim));
}

/** The concept that provides a mitigation's rationale. */
export function conceptsForMitigation(m: Mitigation): Concept[] {
  return CONCEPTS.filter((c) => c.mitigations?.includes(m));
}

/** Short attribution for a citation chip: "Team Topologies (2019)". */
export function cite(c: Concept): string {
  const s = bySource.get(c.source);
  return s ? `${s.title} (${s.year})` : c.source;
}

export function synergiesFor(id: string): Synergy[] {
  return SYNERGIES.filter((s) => s.a === id || s.b === id);
}

/**
 * The one or two concepts named directly on each gauge. `conceptsForDim` returns
 * everything that bears on a dimension, which is too many for a chip row —
 * these are the anchors worth naming on the board itself.
 */
export const DIM_ANCHORS: Record<Dim, string[]> = {
  merge: ["short-lived-branches", "batch-size"],
  deploy: ["loose-coupling", "conways-law"],
  env: ["deployment-pipeline", "queueing-utilisation"],
  coord: ["communication-paths", "cognitive-load"],
};

/** The single concept named under each mitigation. Explicit, because array
 *  order otherwise gives two mitigations the same attribution. */
export const MIT_ANCHORS: Record<Mitigation, string> = {
  mq: "short-lived-branches",
  pkg: "loose-coupling",
  own: "team-api",
  scratch: "deployment-pipeline",
  flags: "branch-by-abstraction",
};
