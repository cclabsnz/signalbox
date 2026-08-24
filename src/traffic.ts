interface Lane { y: number; x1: number; x2: number; holdX: number; score: number; }
interface Dot { x: number; lane: number; held: number; }

export class Traffic {
  private dots: Dot[] = [];
  private lanes: Lane[] = [];
  private raf = 0;
  private last = 0;
  private spawnAcc = 0;
  private density = 4;
  private reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

  constructor(private svgHost: HTMLElement) {}

  setLanes(lanes: Lane[], teams: number) {
    this.lanes = lanes;
    this.density = teams;
    this.dots = this.dots.filter((d) => d.lane < lanes.length);
    if (this.reduced) this.renderStatic();
  }

  start() {
    if (this.reduced) { this.renderStatic(); return; }
    cancelAnimationFrame(this.raf);
    this.last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(50, now - this.last);
      this.last = now;
      this.step(dt);
      this.draw();
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  stop() { cancelAnimationFrame(this.raf); }

  private step(dt: number) {
    if (!this.lanes.length) return;
    this.spawnAcc += dt;
    const interval = Math.max(260, 2400 / this.density);
    if (this.spawnAcc > interval) {
      this.spawnAcc = 0;
      const lane = Math.floor(Math.random() * this.lanes.length);
      const l = this.lanes[lane];
      const blocked = this.dots.some((d) => d.lane === lane && d.x < l.x1 + 26);
      if (!blocked) this.dots.push({ x: l.x1, lane, held: 0 });
    }
    const speed = 0.075;
    for (const d of this.dots) {
      const l = this.lanes[d.lane];
      const ahead = this.dots
        .filter((o) => o !== d && o.lane === d.lane && o.x > d.x)
        .reduce((min, o) => Math.min(min, o.x), Infinity);
      const stopAt = Math.min(ahead - 18, d.held > 0 ? Infinity : l.holdX);
      const next = d.x + speed * dt;
      if (d.x < l.holdX && next >= l.holdX && d.held === 0 && ahead - 18 > l.holdX) {
        d.x = l.holdX;
        d.held = 220 + l.score * 26;
      } else if (d.held > 0) {
        d.held -= dt;
        if (d.held <= 0) d.held = -1;
      } else {
        d.x = Math.min(next, stopAt === Infinity ? next : Math.max(d.x, stopAt));
      }
    }
    this.dots = this.dots.filter((d) => d.x < this.lanes[d.lane].x2);
  }

  private g(): SVGGElement | null {
    return this.svgHost.querySelector("#traffic");
  }

  private draw() {
    const g = this.g();
    if (!g) return;
    g.innerHTML = this.dots
      .map((d) => {
        const l = this.lanes[d.lane];
        const waiting = d.held > 0;
        return `<circle cx="${d.x.toFixed(1)}" cy="${l.y}" r="4" class="dot${waiting ? " dot-held" : ""}"/>`;
      })
      .join("");
  }

  private renderStatic() {
    const g = this.g();
    if (!g) return;
    const out: string[] = [];
    for (let i = 0; i < this.lanes.length; i++) {
      const l = this.lanes[i];
      const q = Math.min(6, Math.max(1, Math.round((l.score / 100) * (this.density / 2) + 1)));
      for (let j = 0; j < q; j++) {
        out.push(`<circle cx="${l.holdX - j * 16}" cy="${l.y}" r="4" class="dot dot-held"/>`);
      }
    }
    g.innerHTML = out.join("");
  }
}
