// Playing together: the laptop shows a code, phones join with it. What happens between the devices is in shared.ts.
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { ROLE } from "../game";
import { joinUrl, network, Shared } from "../shared";
import { plain, primary } from "./bits";
import { qr, qrPath } from "./qr";

const NARROW = "(max-width: 820px)";
/** A phone, or a window that is as narrow as one. */
export const useNarrow = () => useSyncExternalStore((l) => { const m = matchMedia(NARROW); m.addEventListener("change", l); return () => m.removeEventListener("change", l); }, () => matchMedia(NARROW).matches);
export const useShared = (s: Shared | null) => useSyncExternalStore(s?.subscribe ?? nobody, s?.snapshot ?? zero, zero);
const nobody = () => () => undefined, zero = () => 0;
export const myName = { get: () => { try { return localStorage.getItem("roottwin.name") ?? ""; } catch { return ""; } }, set: (n: string) => { try { localStorage.setItem("roottwin.name", n); } catch { /* private window */ } } };

export function Qr({ text, size = 208 }: { text: string; size?: number }) {
  const m = useMemo(() => qr(text), [text]), n = m.length + 8;
  return <svg width={size} height={size} viewBox={`-4 -4 ${n} ${n}`} shapeRendering="crispEdges" role="img" aria-label={`QR code: ${text}`} className="shrink-0 rounded-[4px] bg-white"><rect x={-4} y={-4} width={n} height={n} fill="#fff" /><path d={qrPath(m)} fill="#000" /></svg>;
}

/** Code, QR code and who is there. */
export function Invite({ s, started, onClose }: { s: Shared; started: boolean; onClose: () => void }) {
  useShared(s);
  const [net, setNet] = useState<{ phones: boolean; address: string | null } | null>(null), url = joinUrl(s.code, net?.address ?? null), local = /^(localhost|127\.)/.test(location.hostname), reach = !local || net?.phones;
  useEffect(() => { void network().then(setNet); }, []);
  useEffect(() => { const on = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); }; window.addEventListener("keydown", on); return () => window.removeEventListener("keydown", on); }, [onClose]);
  return (
    <div className="absolute inset-0 z-40 grid place-items-center overflow-y-auto bg-black/60 p-4" role="dialog" aria-modal="true" aria-label="Play this shift together">
      <div className="w-[min(620px,100%)] rounded-[6px] border border-hmi-line bg-hmi-panel p-5">
        <h2 className="cond text-[22px] font-semibold leading-7">Play this shift together</h2>
        <p className="mt-1 text-body text-hmi-muted">Everybody sees the same plant. The technician gets the question of the agents on the phone, right at the machine.</p>
        <div className="mt-4 flex flex-wrap gap-5">
          {reach ? <Qr text={url} /> : <div className="grid h-[208px] w-[208px] shrink-0 place-items-center rounded-[4px] border border-dashed border-hmi-line p-4 text-center text-body text-hmi-muted">Phones cannot reach this computer yet</div>}
          <div className="min-w-[220px] flex-1 text-body">
            <p className="text-hmi-muted">Code</p><p className="cond text-[34px] font-semibold leading-10 tracking-[.12em]">{s.code}</p>
            {reach ? <p className="mt-2 text-hmi-muted">Same Wi-Fi as this computer, then scan, or open <span className="break-all text-hmi-text">{url}</span></p> : <p className="mt-2 text-hmi-muted">Start the page with <span className="text-hmi-text">Start-Control-Room.cmd --phones</span>. Windows then asks once whether Python may accept connections: allow it for private networks only. A second window on this computer can join now: <a className="break-all text-hmi-text underline" href={url} target="_blank" rel="noreferrer">open it</a></p>}
            <p className="mt-3 text-hmi-muted">Here now</p>
            <ul className="mt-0.5">{s.people.map((p) => <li key={p.id} className="flex justify-between gap-3"><span>{p.name}{p.id === s.you ? ", this device" : ""}</span><span className="text-hmi-muted">{ROLE[p.desk]}</span></li>)}</ul>
          </div>
        </div>
        <div className="mt-5 flex gap-2"><button className={started ? plain : primary} onClick={onClose} autoFocus>{started ? "Back to the shift" : "Start the shift"}</button></div>
      </div>
    </div>
  );
}

/** What a phone shows after the QR code was scanned. */
export function Join({ code: first, onIn }: { code: string; onIn: (s: Shared) => void }) {
  const [name, setName] = useState(myName.get), [code, setCode] = useState(first.toUpperCase()), [s, set] = useState<Shared | null>(null);
  useShared(s);
  useEffect(() => { if (s?.game && s.state === "open") onIn(s); });
  const go = () => { s?.leave(); myName.set(name.trim()); set(new Shared(code.trim(), name.trim())); }, field = "mt-1 w-full rounded-[4px] border border-hmi-line bg-hmi-bg px-3 py-2.5 text-title text-hmi-text";
  return (
    <main className="grid flex-1 place-items-center overflow-y-auto bg-hmi-bg p-5">
      <form className="w-[min(380px,100%)]" onSubmit={(e) => { e.preventDefault(); go(); }}>
        <h1 className="cond text-[26px] font-semibold leading-8">Join the shift</h1>
        <p className="mt-1.5 text-body text-hmi-muted">Your phone becomes the technician's desk. When the agents need a pair of hands, they ask here.</p>
        <label className="mt-5 block text-body text-hmi-muted">Your name<input className={field} value={name} onChange={(e) => setName(e.target.value)} maxLength={24} autoComplete="given-name" autoFocus required /></label>
        <label className="mt-3 block text-body text-hmi-muted">Code<input className={`${field} uppercase tracking-[.12em]`} value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} maxLength={4} autoCapitalize="characters" autoComplete="off" required /></label>
        <button className={`${primary} mt-5 h-12 w-full text-title`} disabled={!name.trim() || code.trim().length !== 4 || s?.state === "joining"}>{s?.state === "joining" ? "Joining" : "Join"}</button>
        {s && s.state !== "joining" && !s.game && <p role="alert" className="mt-3 text-body text-warn">{s.state === "over" ? s.why : "The computer does not answer. Are you in the same Wi-Fi?"}</p>}
      </form>
    </main>
  );
}

/** One line under the header when this device is not in step. */
export function Link({ s }: { s: Shared }) {
  useShared(s);
  if (s.state === "open" || s.state === "joining") return null;
  return <p role="status" className="relative z-20 border-b border-hmi-line bg-warn/15 px-3 py-1.5 text-body text-hmi-text">{s.state === "lost" ? "Connection lost. Trying again, nothing is forgotten." : "The server was started again. You play on alone from here."}</p>;
}
