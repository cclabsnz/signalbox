import type { Dim, Mitigation } from "./engine";

/**
 * Platform packs — the flavour of where development actually sits.
 *
 * A pack describes the complete flow, not just a coupling number: where work
 * starts, what gates every change passes through, which environments it lands
 * in, and what queues at each of those points. The same branching strategy over
 * a single Salesforce org and over independently deployable services produces
 * very different boards, and the difference lives here.
 *
 * Pack ids are load-bearing: `single-org`, `multi-org` and `independent` are the
 * ids the old runtime control used, so board links already in circulation keep
 * resolving. Don't rename them.
 */

export type StageKind = "workspace" | "gate" | "env" | "prod";

export interface Stage {
  id: string;
  label: string;
  plain: string;
  kind: StageKind;
  /** What actually waits here — shown under the station or gate. */
  queue: string;
  plainQueue: string;
  /** Which contention dimension this stage loads. */
  dim: Dim;
  /** Relative contention weight at this stage, 0–1. */
  weight: number;
  /**
   * How many changes this stage can process at once. This is the number that
   * makes platforms feel different on the board: a Salesforce validation deploy
   * serialises behind a full test run (1), a CI runner pool does not (4+).
   * Queues form when arrivals outpace servers — the visible form of the
   * queueing-utilisation concept the board cites.
   */
  servers: number;
}

export interface PlatformPack {
  id: string;
  label: string;
  plain: string;
  /**
   * How much a shared runtime couples teams together. 1 = one org everyone
   * deploys into; 0.2 = independently deployable units.
   */
  coupling: number;
  stages: Stage[];
  /**
   * Mitigation labels for this platform. The `key` is what the scoring model
   * uses, so it stays constant — only the naming changes, because "unlocked
   * packages" and "service boundaries" are the same move in different worlds.
   */
  mitigations: Array<{
    key: Mitigation;
    label: string;
    plain: string;
    /**
     * Rough calendar weeks for a team to get this in place on this platform.
     *
     * This is judgment, and unlike the scoring exponents it will be read as a
     * commitment — so it is surfaced as a scale ("weeks" / "a quarter"), never
     * as a date, and a context file can override it per engagement. No source
     * in the concept registry backs these numbers.
     */
    effortWeeks: number;
  }>;
  /**
   * Prose fragments the board's captions splice in. Caption copy is written
   * against a branching shape but has to name *this* platform's shared step —
   * "one final check" is a Salesforce UAT sentence, not a Kubernetes one.
   */
  phrases: {
    /** The single most-shared step, named the way a person would say it. */
    bottleneck: string;
    /** Why hand-carrying a change between branches is risky here. */
    cherryPick: string;
  };
}

type MitNames = Array<{ key: Mitigation; label: string; plain: string }>;

const GENERIC_NAMES: MitNames = [
  { key: "mq", label: "Merge queue / CI gating", plain: "Automated safe-join queue" },
  { key: "pkg", label: "Independently deployable units", plain: "Split the system into owned modules" },
  { key: "own", label: "Ownership map", plain: "Clear map of who owns what" },
  { key: "scratch", label: "Ephemeral environments", plain: "Give each team its own workspace" },
  { key: "flags", label: "Feature flags", plain: "Ship dark, switch on later" },
];

const SALESFORCE_NAMES: MitNames = [
  { key: "mq", label: "Merge queue / CI gating", plain: "Automated safe-join queue" },
  { key: "pkg", label: "Unlocked packages", plain: "Split the org into owned modules" },
  { key: "own", label: "Metadata ownership map", plain: "Clear map of who owns what" },
  { key: "scratch", label: "Scratch org pools", plain: "Give each team its own workspace" },
  { key: "flags", label: "Feature flags / custom settings", plain: "Ship dark, switch on later" },
];

/** Effort is platform-specific: carving up a shared org is not carving up a service. */
const withEffort = (names: MitNames, weeks: Record<Mitigation, number>): PlatformPack["mitigations"] =>
  names.map((m) => ({ ...m, effortWeeks: weeks[m.key] }));

export const PLATFORMS: PlatformPack[] = [
  {
    id: "single-org",
    phrases: { bottleneck: "one shared final check", cherryPick: "risky on shared metadata" },
    label: "Salesforce — single org",
    plain: "One Salesforce system everyone shares",
    coupling: 1.0,
    mitigations: withEffort(SALESFORCE_NAMES, { mq: 4, pkg: 26, own: 3, scratch: 6, flags: 5 }),
    stages: [
      {
        id: "sf-workspace", label: "Scratch org / dev sandbox", plain: "Where each team builds",
        kind: "workspace", dim: "env", servers: 2, weight: 0.55,
        queue: "Allocation limits and refresh cadence",
        plainQueue: "Waiting for a workspace to be free or refreshed",
      },
      {
        id: "sf-validate", label: "CI validation deploy", plain: "Automatic safety check",
        kind: "gate", dim: "deploy", servers: 1, weight: 0.9,
        queue: "Validations serialise behind full Apex test runs",
        plainQueue: "Every change queues here — the checks run one at a time",
      },
      {
        id: "sf-int", label: "Integration", plain: "Where work joins",
        kind: "env", dim: "deploy", servers: 1, weight: 0.75,
        queue: "Profiles, layouts and flexipages collide at deploy time",
        plainQueue: "Shared settings clash when teams arrive together",
      },
      {
        id: "sf-qa", label: "Partial copy / QA", plain: "Quality checks",
        kind: "env", dim: "env", servers: 1, weight: 0.6,
        queue: "Refresh cadence and data seeding",
        plainQueue: "Waiting for a refresh and for test data to be set up",
      },
      {
        id: "sf-uat", label: "Full copy / UAT", plain: "Final business check",
        kind: "env", dim: "env", servers: 1, weight: 0.85,
        queue: "Booked sequentially, often across programmes",
        plainQueue: "One booking calendar shared by everyone",
      },
      {
        id: "sf-prod", label: "Production org", plain: "Live — customers here",
        kind: "prod", dim: "deploy", servers: 1, weight: 0.7,
        queue: "Deployment windows and change freezes",
        plainQueue: "Shipping only happens in agreed windows",
      },
    ],
  },
  {
    id: "multi-org",
    phrases: { bottleneck: "one shared test calendar", cherryPick: "risky on shared metadata" },
    label: "Salesforce — multiple orgs",
    plain: "Several Salesforce systems, split by business area",
    coupling: 0.55,
    mitigations: withEffort(SALESFORCE_NAMES, { mq: 4, pkg: 20, own: 3, scratch: 5, flags: 5 }),
    stages: [
      {
        id: "mo-workspace", label: "Scratch org per team", plain: "Where each team builds",
        kind: "workspace", dim: "env", servers: 3, weight: 0.4,
        queue: "Allocation limits per dev hub",
        plainQueue: "Waiting for a workspace to be free",
      },
      {
        id: "mo-validate", label: "CI validation per org", plain: "Automatic safety check",
        kind: "gate", dim: "deploy", servers: 2, weight: 0.6,
        queue: "Serialises per target org rather than globally",
        plainQueue: "Checks queue per system, not across all of them",
      },
      {
        id: "mo-int", label: "Integration (per org)", plain: "Where each area joins",
        kind: "env", dim: "deploy", servers: 2, weight: 0.5,
        queue: "Collisions are contained within an org, cross-org contracts are not",
        plainQueue: "Clashes stay local — until systems must agree with each other",
      },
      {
        id: "mo-uat", label: "UAT (shared)", plain: "Final business check",
        kind: "env", dim: "env", servers: 1, weight: 0.8,
        queue: "Cross-org release alignment forces one cadence",
        plainQueue: "Separate systems still share one test calendar",
      },
      {
        id: "mo-prod", label: "Production orgs", plain: "Live — customers here",
        kind: "prod", dim: "coord", servers: 2, weight: 0.6,
        queue: "Coordinated releases where orgs share integrations",
        plainQueue: "Systems that talk to each other must ship together",
      },
    ],
  },
  {
    id: "k8s",
    phrases: { bottleneck: "the one shared cluster", cherryPick: "usually cheap to re-apply" },
    label: "Kubernetes microservices",
    plain: "Independently deployable services",
    coupling: 0.22,
    mitigations: withEffort(GENERIC_NAMES, { mq: 2, pkg: 16, own: 3, scratch: 2, flags: 3 }),
    stages: [
      {
        id: "k8s-workspace", label: "Local / dev namespace", plain: "Where each team builds",
        kind: "workspace", dim: "env", servers: 8, weight: 0.15,
        queue: "Namespaces are cheap — little waiting here",
        plainQueue: "Workspaces are cheap to create, so barely any waiting",
      },
      {
        id: "k8s-ci", label: "CI build and test", plain: "Automatic safety check",
        kind: "gate", dim: "deploy", servers: 4, weight: 0.4,
        queue: "Runner concurrency and image build time",
        plainQueue: "Waiting for a build machine",
      },
      {
        id: "k8s-preview", label: "Ephemeral preview", plain: "A copy per change",
        kind: "env", dim: "env", servers: 6, weight: 0.2,
        queue: "Cluster capacity only",
        plainQueue: "Only limited by how much cluster you have",
      },
      {
        id: "k8s-staging", label: "Staging cluster", plain: "Shared rehearsal",
        kind: "env", dim: "env", servers: 2, weight: 0.55,
        queue: "The one genuinely shared step in this flow",
        plainQueue: "The one place everyone still shares",
      },
      {
        id: "k8s-prod", label: "Production", plain: "Live — customers here",
        kind: "prod", dim: "deploy", servers: 4, weight: 0.3,
        queue: "Per-service rollout, no shared window",
        plainQueue: "Each service ships on its own, no shared window",
      },
    ],
  },
  {
    id: "mobile",
    phrases: { bottleneck: "one release train", cherryPick: "risky once a build is signed" },
    label: "Mobile release train",
    plain: "App versions shipped on a fixed schedule",
    coupling: 0.85,
    mitigations: withEffort(GENERIC_NAMES, { mq: 3, pkg: 14, own: 3, scratch: 4, flags: 6 }),
    stages: [
      {
        id: "mob-workspace", label: "Local build / simulator", plain: "Where each team builds",
        kind: "workspace", dim: "env", servers: 4, weight: 0.2,
        queue: "Build times and device availability",
        plainQueue: "Waiting for builds and test devices",
      },
      {
        id: "mob-ci", label: "CI build and signing", plain: "Automatic build and signing",
        kind: "gate", dim: "deploy", servers: 2, weight: 0.5,
        queue: "Signing credentials and build farm capacity",
        plainQueue: "Waiting for a build machine and signing to complete",
      },
      {
        id: "mob-internal", label: "Internal / dogfood", plain: "Staff testing",
        kind: "env", dim: "env", servers: 2, weight: 0.35,
        queue: "Build distribution lag",
        plainQueue: "Waiting for the build to reach testers",
      },
      {
        id: "mob-beta", label: "Beta (TestFlight / Play)", plain: "Outside testers",
        kind: "env", dim: "coord", servers: 1, weight: 0.6,
        queue: "Everything must be on the train before it departs",
        plainQueue: "Miss the train and you wait for the next one",
      },
      {
        id: "mob-store", label: "Store release", plain: "Live — customers here",
        kind: "prod", dim: "coord", servers: 1, weight: 0.85,
        queue: "Review time and a fixed release cadence you don't control",
        plainQueue: "An outside review step you can't speed up",
      },
    ],
  },
  {
    id: "independent",
    phrases: { bottleneck: "a brief shared step", cherryPick: "usually cheap to re-apply" },
    label: "Independent runtimes",
    plain: "Separate systems that ship on their own",
    coupling: 0.2,
    mitigations: withEffort(GENERIC_NAMES, { mq: 2, pkg: 12, own: 3, scratch: 2, flags: 3 }),
    stages: [
      {
        id: "ind-workspace", label: "Developer workspace", plain: "Where each team builds",
        kind: "workspace", dim: "env", servers: 8, weight: 0.15,
        queue: "Provisioned per developer",
        plainQueue: "Each developer has their own",
      },
      {
        id: "ind-ci", label: "CI pipeline", plain: "Automatic safety check",
        kind: "gate", dim: "deploy", servers: 3, weight: 0.35,
        queue: "Pipeline concurrency",
        plainQueue: "Waiting for a build machine",
      },
      {
        id: "ind-test", label: "Test environment", plain: "Quality checks",
        kind: "env", dim: "env", servers: 3, weight: 0.3,
        queue: "Provisioned per team",
        plainQueue: "Each team has its own",
      },
      {
        id: "ind-staging", label: "Staging", plain: "Final rehearsal",
        kind: "env", dim: "env", servers: 2, weight: 0.4,
        queue: "Shared, but briefly",
        plainQueue: "Shared, but not for long",
      },
      {
        id: "ind-prod", label: "Production", plain: "Live — customers here",
        kind: "prod", dim: "deploy", servers: 3, weight: 0.25,
        queue: "Deployed independently per system",
        plainQueue: "Each system ships on its own",
      },
    ],
  },
];

const byId = new Map(PLATFORMS.map((p) => [p.id, p]));

export const platformById = (id: string) => byId.get(id);
export const DEFAULT_PLATFORM = "single-org";

export function platformOr(id: string): PlatformPack {
  return byId.get(id) ?? byId.get(DEFAULT_PLATFORM)!;
}

/** Stations drawn along the bottom of the board. */
export const stationsOf = (p: PlatformPack) =>
  p.stages.filter((s) => s.kind === "env" || s.kind === "prod");

export const gatesOf = (p: PlatformPack) => p.stages.filter((s) => s.kind === "gate");
export const workspaceOf = (p: PlatformPack) => p.stages.find((s) => s.kind === "workspace");
