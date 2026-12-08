// Play mode (T27): you are the maintenance supervisor for one 8-hour shift; the AI plays the same shift.
// Same HMI language as the twin: neutral cards, colour and shape only for abnormal machine states.
import { useEffect, useState } from "react";
import { api } from "./api";
import { Btn, Dot, type Level } from "./ui/common";

const LOTO_STEPS = [
  "Machine stopped and isolator switched OFF",
  "My padlock and tag are on the isolator",
  "Zero energy verified (START pressed, voltage measured)",
];
/** Machine state -> state mark and accent (none for normal states, ISA-101). */
const STATE: Record<string, { level: Level; accent?: string; text: string }> = {
  working: { level: "ok", text: "Working" }, idle: { level: "off", text: "Idle" }, stopped: { level: "off", text: "Stopped" },
  starved: { level: "warning", accent: "var(--color-warn)", text: "Starved" }, blocked: { level: "warning", accent: "var(--color-warn)", text: "Blocked" },
  down: { level: "critical", accent: "var(--color-alarm)", text: "Down" }, maintenance: { level: "advice", accent: "var(--color-sel)", text: "In maintenance" },
};

interface Game {
  session: string; seed: number; done: boolean; score: number; safety_violations: number; last_message: string;
  loto_required: boolean[]; sensors: Record<string, number>[]; ai?: Record<string, number>;
  snapshot: { t_min: number; kpi: Record<string, number>; machines: { id: string; status: string; wear: number; worker: string | null }[];
    workers: { id: string; skill: string; task: unknown }[] };
}

const card = "rounded-[6px] border border-hmi-line bg-hmi-panel";

function Readout({ label, value, unit, tone }: { label: string; value: string | number; unit?: string; tone?: string }) {
  return (
    <div className="leading-none">
      <div className="text-cap text-hmi-dim">{label}</div>
      <div className={`cond num mt-1 text-readout font-semibold ${tone ?? "text-hmi-text"}`}>{value}{unit && <span className="text-meta font-medium text-hmi-muted"> {unit}</span>}</div>
    </div>
  );
}

export default function Play() {
  const [g, setG] = useState<Game | null>(null);
  const [seed, setSeed] = useState(7);
  const [pending, setPending] = useState<number | null>(null);
  const [checks, setChecks] = useState<number[]>([]);
  const [auto, setAuto] = useState(false);
  const [err, setErr] = useState("");

  const start = () => api<Game>("/play/new", { seed }).then((r) => { setG(r); setAuto(false); setErr(""); }).catch((e) => setErr(e.message));
  const step = (action: number, loto = false) =>
    g && api<Game>(`/play/${g.session}/step`, { action, loto_confirmed: loto }).then(setG).catch((e) => setErr(e.message));

  useEffect(() => {
    if (!auto || !g || g.done) return;
    const t = setTimeout(() => step(0), 600);
    return () => clearTimeout(t);
  }, [auto, g]);

  const act = (action: number) => {
    if (g?.loto_required[action]) { setPending(action); setChecks([]); return; }
    step(action);
  };

  if (!g) return (
    <div className="flex-1 overflow-y-auto">
      <div className={`${card} rt-in mx-auto mt-14 max-w-[560px] p-6`}>
        <h2 className="cond text-[22px] font-semibold leading-tight">Run the maintenance of one shift</h2>
        <p className="mt-3 max-w-[64ch] text-hmi-muted">Machines wear out and break. Each turn is 5 minutes. Send workers to repair, or plan preventive
          maintenance. Every minute of line stop costs money; good parts earn money. Before any locked-out intervention you confirm the
          lockout/tagout (LOTO) steps. At the end your profit is compared with the AI and the classic strategies on exactly the same shift.</p>
        <div className="mt-5 flex items-end gap-3">
          <label className="label block">Shift number
            <input type="number" min={0} max={10000} value={seed} onChange={(e) => setSeed(+e.target.value)}
                   className="num mt-1 block w-28 rounded-[4px] border border-hmi-line bg-hmi-bg px-2 py-1.5 font-sans text-body text-hmi-text outline-none focus:border-sel" />
          </label>
          <Btn c="sky" className="h-[34px] px-4 text-body" onClick={start}>Start the shift</Btn>
        </div>
        {err && <p className="mt-4 flex items-start gap-2 text-alarm"><span className="mt-1"><Dot level="critical" /></span>
          <span>Could not reach the game server ({err}). Start the API with <code className="rounded-[3px] bg-hmi-raised px-1 text-hmi-text">docker compose up</code>, then try again.</span></p>}
      </div>
    </div>
  );

  const s = g.snapshot;
  return (
    <div className="flex-1 overflow-y-auto p-4">
      <div className={`${card} mb-3 flex flex-wrap items-center gap-x-6 gap-y-3 px-4 py-3`}>
        <div className="cond text-title font-semibold">Shift {g.seed}</div>
        <Readout label="Time" value={Math.round(s.t_min)} unit="/ 480 min" />
        <Readout label="Score" value={g.score} unit="€" tone={g.score < 0 ? "text-alarm" : undefined} />
        <Readout label="Good parts" value={s.kpi.parts_ok} />
        <Readout label="Line downtime" value={Math.round(s.kpi.line_down_min)} unit="min" />
        {g.safety_violations > 0 && <span className="flex items-center gap-1.5 text-alarm"><Dot level="critical" />{g.safety_violations} LOTO violation{g.safety_violations > 1 ? "s" : ""}</span>}
        <span className="flex-1" />
        <Btn onClick={() => step(0)} disabled={g.done}>Wait 5 min</Btn>
        <Btn onClick={() => setAuto(!auto)} disabled={g.done} aria-pressed={auto}>{auto ? "Pause" : "Auto-play"}</Btn>
        <Btn c="sky" onClick={() => setG(null)}>New shift</Btn>
      </div>
      {g.last_message && <div className="mb-3 rounded-[4px] border border-hmi-line bg-hmi-panel px-3 py-2 shadow-[inset_3px_0_0_var(--color-warn)]">{g.last_message}</div>}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-3">
        {s.machines.map((m, i) => {
          const st = STATE[m.status] ?? { level: "off" as Level, text: m.status };
          return (
            <div key={m.id} className={`${card} flex flex-col gap-1.5 p-3`} style={st.accent ? { boxShadow: `inset 3px 0 0 ${st.accent}` } : undefined}>
              <h3 className="cond flex items-center gap-2 text-title font-semibold">{m.id}
                <span className="ml-auto flex items-center gap-1.5 text-meta font-medium text-hmi-muted"><Dot level={st.level} />{st.text}</span></h3>
              <div className="text-meta text-hmi-muted">{m.worker ? `Worker ${m.worker} on it` : "No worker assigned"}</div>
              <div className="flex items-center gap-2 text-meta">
                <span className="text-hmi-dim">Wear</span>
                <span className="h-1 flex-1 overflow-hidden rounded-full bg-white/[.07]"><span className={`block h-full rounded-full ${m.wear > 0.8 ? "bg-alarm" : m.wear > 0.6 ? "bg-warn" : "bg-hmi-muted"}`} style={{ width: `${Math.round(m.wear * 100)}%` }} /></span>
                <span className="num w-9 text-right">{Math.round(m.wear * 100)} %</span>
              </div>
              <dl className="mt-0.5 text-meta">{Object.entries(g.sensors[i] ?? {}).map(([k, v]) => (
                <div key={k} className="flex justify-between border-b border-hmi-line py-0.5"><dt className="text-hmi-dim">{k}</dt><dd className="num">{v}</dd></div>))}</dl>
              <div className="mt-1.5 grid grid-cols-2 gap-1.5">
                <Btn c="sky" disabled={g.done} onClick={() => act(1 + i)}>Send worker</Btn>
                <Btn disabled={g.done} onClick={() => act(7 + i)}>Preventive</Btn>
              </div>
            </div>
          );
        })}
      </div>
      <p className="mt-3 text-meta text-hmi-muted">Workers: {s.workers.map((w) => `${w.id} (${w.skill}, ${w.task ? "busy" : "free"})`).join(", ")}</p>

      {pending !== null && (
        <div role="dialog" aria-modal="true" aria-label="Lockout tagout" className="rt-fade fixed inset-0 z-20 grid place-items-center bg-black/60 p-4">
          <div className={`${card} rt-pop max-w-md p-5 shadow-2xl`}>
            <h3 className="cond text-title font-semibold">Lockout / tagout required</h3>
            <p className="mb-3 mt-1 text-meta text-hmi-muted">Confirm each step before you touch the machine.</p>
            {LOTO_STEPS.map((t, k) => (
              <label key={k} className="mb-2 flex items-start gap-2">
                <input type="checkbox" className="mt-1 accent-ok" checked={checks.includes(k)}
                       onChange={(e) => setChecks(e.target.checked ? [...checks, k] : checks.filter((c) => c !== k))} /> {t}
              </label>
            ))}
            <div className="mt-4 flex flex-wrap gap-2">
              <Btn c="green" disabled={checks.length < LOTO_STEPS.length} onClick={() => { step(pending, true); setPending(null); }}>Confirm and intervene</Btn>
              <Btn c="red" onClick={() => { step(pending, false); setPending(null); }}>Skip LOTO</Btn>
              <Btn c="ghost" onClick={() => setPending(null)}>Cancel</Btn>
            </div>
          </div>
        </div>
      )}

      {g.done && (
        <div className={`${card} rt-in mt-4 max-w-md p-4`}>
          <h2 className="cond text-title font-semibold">Shift over: your score is <span className="num">{g.score} €</span></h2>
          <table className="mt-2 w-full"><tbody>
            {Object.entries(g.ai ?? {}).sort((a, b) => b[1] - a[1]).map(([k, v]) => <tr key={k} className="border-b border-hmi-line"><td className="py-1 text-hmi-muted">{k}</td><td className="num text-right">{v} €</td></tr>)}
            <tr className="font-semibold"><td className="py-1">You</td><td className="num text-right">{g.score} €</td></tr>
          </tbody></table>
        </div>
      )}
    </div>
  );
}
