// A plant that really runs, for the same screens as the game. What a person does here goes to the night watch and comes back as
// a new state. The six steps of the lockout stay on this device: they are a checklist for the person at the machine, and only
// their end ("locked out, work begins") is reported.
import { Board, handsOf, LOCKOUT, type Act, type Connected, type Shift, type Work } from "../game";
import { low, MODES } from "../library";
import type { Bench, Source } from "./source";
import type { LiveAct } from "./live";

const shuffled = (n: number) => { const a = [...Array(n).keys()]; for (let i = n - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
export class LivePlay implements Shift {
  readonly live: Connected; readonly scenario = { hours: 48, title: "Live", lesson: "" }; readonly pace = 1; readonly tempo = 1; readonly paused = false; skipping = false; autopilot = false; show = false; readonly link = null; readonly behind = 0; readonly over = false;
  work: Work | null = null; version = 0;
  /** A sentence from the server, when something was not possible. */
  trouble = "";
  /** What came off the machine, as far as a simulated one can say. */
  out: Bench | null = null;
  private readonly board: Board; private seen = -1; private who = ""; private called = new Set<string>();
  constructor(readonly source: Source) {
    this.live = { hand: source.hand, me: source.me, source: source.from, simulated: source.simulated, get state() { return source.state; } };
    this.board = new Board(source.live.plant, source.live as unknown as ConstructorParameters<typeof Board>[1]);
  }
  get session() { return this.source.live as unknown as Shift["session"]; }
  get plant() { return this.source.live.plant; }
  get agents() { return this.source.live.agents; }
  get t() { return Number.isNaN(this.source.live.t) ? 0 : this.source.live.t; }
  get running() { return this.source.state === "open"; }
  get alerts() { return this.board.alerts; }
  get spans() { return this.board.spans; }
  hands() { return handsOf(this.session); }
  bench() { return this.out?.[0] ?? true; }
  strange() { return this.out?.[2] ? { name: this.out[2], seen: this.out[2] } : null; }
  inside(comp: number) {
    const w = this.session.world, x = this.out;
    if (x && this.work?.job.comp === comp) return x[0] && !x[2] ? { mode: this.work.job.mode, d: x[1] } : null;
    const f = this.agents.open().find((c) => c.forecast?.comp === comp)?.forecast, mode = w.jobs.find((j) => j.comp === comp && j.state !== "done" && j.state !== "cancelled")?.mode ?? f?.mode;
    return mode ? { mode, d: w.down[this.plant.comps[comp].station] === comp ? 1 : f?.d ?? 0.6 } : null;
  }

  advance(): boolean {
    if (this.source.rev === this.seen) return false;
    const first = this.seen < 0; this.seen = this.source.rev;
    if (first) this.recall();
    this.board.look();
    const { comps, stations } = this.plant, w = this.session.world;
    for (const j of w.jobs) if (j.state === "planned" && j.at <= this.t && (w.stock[comps[j.comp].spare] ?? 0) > 0 && this.fresh(`job${j.id}`)) this.board.alert("job", `Lock out the ${low(stations[comps[j.comp].station].name)} and swap the ${low(comps[j.comp].name)}`, "technician", comps[j.comp].station, j.comp);
    for (const k of this.session.tasks) if (this.fresh(`task${k.id}`)) this.board.alert("ask", `${this.session.name(k.who)} is at the ${low(stations[comps[k.comp].station].name)}. What do they find?`, "technician", comps[k.comp].station, k.comp, k.caseId);
    if (first) this.board.alerts.length = 0;             // what was there before this page was opened is no news
    this.version++;
    return true;
  }
  /** Who has logged in, if that is somebody of the crew. */
  get me() { const { name } = this.live.me; return this.plant.pack.crew.find((p) => p.id === name || p.name === name); }
  /** The lists of the company. Null: the agents plan with them now. */
  async bring(a: Extract<Act, { do: "import" }>) { const why = await this.source.act(a, "The lead"); this.trouble = why ?? ""; this.version++; this.source.rev++; return why; }
  private fresh(k: string) { const x = !this.called.has(k); this.called.add(k); return x; }
  /** Stops of the last days, from the readings: the page may have been opened long after them. */
  private recall() {
    const { times, ran } = this.source.live.sensors, { cal } = this.session.world;
    ran.forEach((a, station) => { let from = -1; a.forEach((v, i) => { const still = v === 0 && !cal.inStop(times[i] - 1); if (still && from < 0) from = i; if (from >= 0 && (!still || i === a.length - 1)) { if (i - from >= 2) this.board.spans.push({ station, from: times[from] - 5, to: times[i], kind: "stop" }); from = -1; } }); });
  }
  private send(a: LiveAct, who: string) { this.trouble = ""; void this.source.act(a, who).then((why) => { if (why) this.trouble = why; this.version++; this.source.rev++; }); }

  act(a: Act) {
    const lead = "The lead", w = this.work, task = "task" in a ? this.session.tasks.find((k) => k.id === a.task) : undefined;
    switch (a.do) {
      case "approve": case "decline": case "risk": case "ceiling": case "arrived": case "normal": case "broke": case "import": case "withdraw": case "done": this.send(a, a.do === "risk" || a.do === "ceiling" ? "The manager" : lead); return;
      case "check": this.send({ do: "send", case: a.case, who: a.who, comp: a.comp, tool: a.tool }, a.who); return;
      case "answer": case "explain": case "settle": this.send(a, task?.who ?? lead); return;
      case "sensor": { const c = this.agents.open().find((x) => x.id === a.case), tag = c && this.plant.signals[c.suspects[0].signal]?.tag; void (tag && this.live.hand ? this.live.hand("NewSensor", tag) : Promise.resolve(true)).then((bad) => this.send({ do: "sensor", case: a.case, bad: bad !== false }, a.who)); return; }
      case "begin": {
        const job = this.session.world.jobs.find((j) => j.id === a.job); if (!job) return;
        this.trouble = "";
        const mine = this.me, free = this.hands().filter((p) => p.authorised);                              // who has logged in signs for nobody else; without a login the planned person, or whoever is there and may
        this.who = job.state === "working" ? job.who ?? "" : mine?.id ?? (free.some((p) => p.id === job.who) ? job.who! : free.find((p) => p.skills.includes(MODES[job.mode]?.skill))?.id ?? free[0]?.id ?? job.who ?? "");
        if (!this.who) { this.trouble = "Nobody who may lock out is on duty."; this.version++; return; }
        const skill = MODES[job.mode]?.skill, able = this.plant.pack.crew.find((p) => p.id === this.who)?.skills;
        if (job.state === "planned" && skill && able && !able.includes(skill)) { this.trouble = `This work needs ${skill} skills.`; this.version++; return; }            // said before the six steps, not after them
        this.work = { job: { ...job }, stage: job.state === "working" ? "swap" : "lock", done: 0, wrong: 0, order: shuffled(LOCKOUT.length), hurt: false }; this.out = null; this.version++; return;
      }
      case "lock":
        if (!w || w.stage !== "lock") return;
        if (a.step < w.done) return;                       // tapped twice
        if (a.step !== w.done) { w.wrong++; this.version++; return; }
        if (++w.done === LOCKOUT.length) { void this.source.act({ do: "start", job: w.job.id }, this.who).then((why) => { if (why) { this.trouble = why; this.work = null; } else { w.stage = "swap"; void this.live.hand?.("Lock", this.plant.comps[w.job.comp].key); } this.version++; }); }
        this.version++; return;
      case "takeover": this.send(a, this.me?.id ?? this.who); return;
      case "swapped": if (w?.stage === "swap") { w.stage = "report"; void this.live.hand?.("Swap", this.plant.comps[w.job.comp].key).then((x) => { this.out = x as Bench; this.version++; }); } this.version++; return;
      case "report": if (!w) return; this.send({ do: "finish", job: w.job.id, worn: a.worn, other: a.other ?? "", far: this.out?.[1] ?? a.far ?? 0.4 }, this.who); this.work = null; this.out = null; this.version++; return;
      default: return;                                   // clocks, speeds and shortcuts belong to the game
    }
  }
}
