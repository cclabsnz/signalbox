import type { FlowLane, FlowStop } from "./topology";

/**
 * Changes moving through the flow, as a small discrete queueing simulation.
 *
 * This is the board's argument made visible. Each dot is a change. Every stop
 * has a service time and a number of servers, so when arrivals outpace capacity
 * a queue physically stacks up behind it — which is the queueing-utilisation
 * concept the board cites, happening on screen rather than being asserted.
 *
 * Nothing here feeds the score. The scores drive the service times; the queues
 * are the consequence. It is an illustration, not a second model.
 */

type DotState = "run" | "queue" | "serve" | "descend" | "leave";

interface Dot {
  lane: number;
  x: number;
  y: number;
  state: DotState;
  /** index into the lane's gate list; equals gates.length once past them all */
  stopIdx: number;
  /** which station this change is heading for */
  station: FlowStop | null;
  timer: number;
  /** slot in the queue behind the current stop, 0 = next to be served */
  slot: number;
  fade: number;
}

const DOT_GAP = 13;
const MAX_QUEUE = 9;
/** Station queues stack up toward the tracks; past this they overlap in place. */
const STATION_SLOTS = 5;
const MAX_DOTS = 70;
const SPEED = 0.085; // px per ms

export class Traffic {
  private dots: Dot[] = [];
  private lanes: FlowLane[] = [];
  private raf = 0;
  private last = 0;
  private spawnAcc = 0;
  private teams = 4;
  private reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  /** stop id -> dots currently being served there */
  private busy = new Map<string, number>();

  constructor(private svgHost: HTMLElement) {}

  setLanes(lanes: FlowLane[], teams: number) {
    this.lanes = lanes;
    this.teams = teams;
    this.dots = this.dots.filter((d) => d.lane < lanes.length);
    // Rebuild from what is actually in service. Clearing it would free servers
    // whose changes are still being processed, inflating throughput.
    this.busy.clear();
    for (const d of this.dots) {
      if (d.state === "serve") {
        const st = this.currentStop(d);
        if (st) this.busy.set(st.id, (this.busy.get(st.id) ?? 0) + 1);
      }
    }
    if (this.reduced) this.renderStatic();
  }

  start() {
    if (this.reduced) {
      this.renderStatic();
      return;
    }
    cancelAnimationFrame(this.raf);
    this.last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(50, now - this.last);
      this.last = now;
      this.tick(dt);
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  stop() {
    cancelAnimationFrame(this.raf);
  }

  /** Advance the simulation by dt ms. Public so it can be driven deterministically. */
  tick(dt: number) {
    this.step(dt);
    this.draw();
  }

  /** Queue depth at each stop — how the board's contention is actually measured. */
  queueReport(): Array<{ id: string; label: string; servers: number; waiting: number; serving: number }> {
    const stops = new Map<string, FlowStop>();
    for (const lane of this.lanes) for (const st of [...lane.gates, ...lane.stations]) stops.set(st.id, st);
    return [...stops.values()].map((st) => ({
      id: st.id,
      label: st.label,
      servers: st.servers,
      waiting: this.dots.filter((d) => this.currentStop(d)?.id === st.id && d.state === "queue").length,
      serving: this.dots.filter((d) => this.currentStop(d)?.id === st.id && d.state === "serve").length,
    }));
  }

  /** Gates first, then the dot's chosen station. */
  private stopsFor(d: Dot): FlowStop[] {
    const lane = this.lanes[d.lane];
    return d.station ? [...lane.gates, d.station] : lane.gates;
  }

  private currentStop(d: Dot): FlowStop | null {
    return this.stopsFor(d)[d.stopIdx] ?? null;
  }

  private queueAt(stopId: string): Dot[] {
    return this.dots.filter((d) => {
      const st = this.currentStop(d);
      return st?.id === stopId && (d.state === "queue" || d.state === "serve");
    });
  }

  private step(dt: number) {
    if (!this.lanes.length) return;

    // Arrivals scale with team count — more teams, more changes in flight.
    this.spawnAcc += dt;
    const interval = Math.max(150, 1600 / Math.max(1, this.teams));
    if (this.spawnAcc > interval) {
      this.spawnAcc = 0;
      this.trySpawn();
    }

    for (const d of this.dots) {
      const lane = this.lanes[d.lane];
      const stop = this.currentStop(d);

      if (d.state === "serve") {
        d.timer -= dt;
        if (d.timer <= 0) {
          if (stop) this.busy.set(stop.id, Math.max(0, (this.busy.get(stop.id) ?? 1) - 1));
          if (stop?.kind === "station") {
            d.state = "leave";
            d.fade = 260;
          } else {
            d.stopIdx++;
            d.state = "run";
          }
        }
        continue;
      }

      if (d.state === "leave") {
        d.fade -= dt;
        continue;
      }

      if (d.state === "descend") {
        // Drop from the track down to the station, then queue there.
        const target = (stop?.y ?? 0) - 14 - Math.min(d.slot, STATION_SLOTS) * DOT_GAP;
        d.y = Math.min(target, d.y + SPEED * 1.4 * dt);
        if (d.y >= target - 0.5) {
          d.y = target;
          d.state = "queue";
        }
        continue;
      }

      if (!stop) {
        // Past everything with nowhere to go — run off the end of the lane.
        d.x += SPEED * dt;
        if (d.x > lane.x2) d.state = "leave";
        continue;
      }

      if (d.state === "queue") {
        this.tryAdmit(d, stop);
        // Shuffle forward as the queue drains.
        if (d.state === "queue") {
          const target =
            stop.kind === "station"
              ? { x: stop.x, y: (stop.y ?? 0) - 14 - Math.min(d.slot, STATION_SLOTS) * DOT_GAP }
              : { x: stop.x - 10 - d.slot * DOT_GAP, y: lane.y };
          d.x += Math.sign(target.x - d.x) * Math.min(Math.abs(target.x - d.x), SPEED * dt);
          d.y += Math.sign(target.y - d.y) * Math.min(Math.abs(target.y - d.y), SPEED * dt);
        }
        continue;
      }

      // Running along the lane toward the next stop. Aim at the back of the
      // queue rather than the stop itself, so changes form a line as they
      // arrive instead of converging and then spreading backwards.
      const depth = this.queueAt(stop.id).length;
      const holdX =
        stop.kind === "station" ? stop.x : stop.x - 10 - Math.min(depth, MAX_QUEUE) * DOT_GAP;
      const ahead = holdX - d.x;
      if (ahead > 0.5) {
        d.x = Math.min(holdX, d.x + SPEED * dt);
      } else if (stop.kind === "station") {
        d.slot = this.queueAt(stop.id).length;
        d.state = "descend";
      } else {
        d.slot = this.queueAt(stop.id).length;
        d.state = "queue";
        this.tryAdmit(d, stop);
      }
    }

    // Re-pack queue slots so gaps close as changes are served.
    for (const lane of this.lanes) {
      for (const st of [...lane.gates, ...lane.stations]) {
        const waiting = this.dots
          .filter((d) => this.currentStop(d)?.id === st.id && d.state === "queue")
          .sort((a, b) => (st.kind === "station" ? a.y - b.y : b.x - a.x));
        waiting.forEach((d, i) => (d.slot = i));
      }
    }

    this.dots = this.dots.filter((d) => !(d.state === "leave" && d.fade <= 0));
  }

  /** Move a queued change into service if this stop has a free server. */
  private tryAdmit(d: Dot, stop: FlowStop) {
    const inService = this.busy.get(stop.id) ?? 0;
    if (inService >= stop.servers) return;
    const queue = this.dots
      .filter((o) => this.currentStop(o)?.id === stop.id && o.state === "queue")
      .sort((a, b) => a.slot - b.slot);
    if (queue[0] !== d) return;
    this.busy.set(stop.id, inService + 1);
    d.state = "serve";
    d.timer = stop.service;
  }

  private trySpawn() {
    if (this.dots.length >= MAX_DOTS) return;
    const laneIdx = Math.floor(Math.random() * this.lanes.length);
    const lane = this.lanes[laneIdx];
    if (!lane) return;

    // Back-pressure: if the first stop is already saturated, the change simply
    // doesn't start. Work that can't enter the system is real, and pretending
    // otherwise would grow the queue without bound.
    const first = lane.gates[0] ?? lane.stations[0];
    if (first && this.queueAt(first.id).length >= MAX_QUEUE) return;
    if (this.dots.some((d) => d.lane === laneIdx && d.x < lane.x1 + 10)) return;

    const station = lane.stations.length
      ? lane.stations[Math.floor(Math.random() * lane.stations.length)]
      : null;
    this.dots.push({
      lane: laneIdx, x: lane.x1, y: lane.y,
      state: "run", stopIdx: 0, station, timer: 0, slot: 0, fade: 0,
    });
  }

  private g(): SVGGElement | null {
    return this.svgHost.querySelector("#traffic");
  }

  private draw() {
    const g = this.g();
    if (!g) return;
    g.innerHTML = this.dots
      .map((d) => {
        const cls =
          d.state === "serve" ? "dot dot-serving"
          : d.state === "queue" ? "dot dot-held"
          : "dot";
        const op = d.state === "leave" ? Math.max(0, d.fade / 260) : 1;
        return `<circle cx="${d.x.toFixed(1)}" cy="${d.y.toFixed(1)}" r="4" class="${cls}"${op < 1 ? ` opacity="${op.toFixed(2)}"` : ""}/>`;
      })
      .join("");
  }

  /**
   * Reduced-motion fallback: draw the queues the simulation would settle at,
   * so the contention is still legible without anything moving.
   */
  private renderStatic() {
    const g = this.g();
    if (!g) return;
    const out: string[] = [];
    for (const lane of this.lanes) {
      for (const st of lane.gates) {
        const depth = Math.min(MAX_QUEUE, Math.round((st.service / 260) * (this.teams / st.servers)));
        for (let i = 0; i < depth; i++)
          out.push(`<circle cx="${st.x - 10 - i * DOT_GAP}" cy="${lane.y}" r="4" class="dot dot-held"/>`);
      }
      for (const st of lane.stations) {
        const depth = Math.min(MAX_QUEUE, Math.round((st.service / 300) * (this.teams / st.servers)));
        for (let i = 0; i < depth; i++)
          out.push(`<circle cx="${st.x}" cy="${(st.y ?? 0) - 14 - i * DOT_GAP}" r="4" class="dot dot-held"/>`);
      }
    }
    g.innerHTML = out.join("");
  }
}
