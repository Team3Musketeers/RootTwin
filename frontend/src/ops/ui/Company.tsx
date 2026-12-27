// Lists of a company: stock, open orders, shift plan, as SAP, Excel or any other system exports them. They are read here in the
// browser, and everything that was left out is on the table before anything counts.
import { useCallback, useMemo, useRef, useState } from "react";
import orders from "../../../../config/samples/company/orders_erp.csv?raw";
import shifts from "../../../../config/samples/company/shifts_french.xlsx?url";
import stock from "../../../../config/samples/company/stock_sap_german.txt?raw";
import { daysOf, kindOf, readList, readTable, type Cell, type Got, type Kind, type Lists } from "../erp";
import type { Comp } from "../pack";
import { readXlsx } from "../xlsx";
import { plain } from "./bits";

const DAY = 86_400_000, NAME: Record<Kind, string> = { stock: "Stock list", orders: "Open orders", shifts: "Shift plan", roster: "Shift plan" }, UNIT: Record<Kind, [string, string]> = { stock: ["spare", "spares"], orders: ["open order", "open orders"], shifts: ["person", "people"], roster: ["person", "people"] };
/** The table in a file: an Excel sheet, or text in any of the usual shapes. */
export async function tableOf(f: File): Promise<Cell[][]> {
  const bytes = await f.arrayBuffer();
  if (new Uint8Array(bytes, 0, Math.min(2, bytes.byteLength)).join() === "80,75") return readXlsx(bytes);                          // "PK": a zip
  let text: string;
  try { text = new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch { text = new TextDecoder("windows-1252").decode(bytes); }       // what a spreadsheet saves by default in Europe
  return readTable(text);
}
/** `start`: the wall clock time at which the day of the plant begins (ms as if UTC). `trusted`: who may lock out already, by name. */
export function useCompany(comps: Comp[], start: number, o: { names: boolean; trusted?: string[] }) {
  const [files, setFiles] = useState<{ name: string; kind: Kind; table: Cell[][] }[]>([]), [day, setDay] = useState<number | null>(null), [locks, setLocks] = useState<Record<string, boolean>>({}), anchor = day ?? start, { names } = o;
  const add = useCallback((name: string, table: Cell[][]): boolean => {
    const k = kindOf(table); if (!k) return false;
    const days = daysOf(table), today = Math.floor(start / DAY) * DAY, plan = k.kind === "shifts" || k.kind === "roster";
    setFiles((all) => [...all.filter((f) => NAME[f.kind] !== NAME[k.kind]), { name, kind: k.kind, table }]);
    // a list from another time is read as if it were that day: the first one of a shift plan, the one before the first order is due
    if (days && (days[1] < today || (plan && days[0] > today) || days[0] > today + 60 * DAY)) setDay((d) => (plan ? days[0] : d ?? days[0] - DAY + start - today) + (plan ? start - today : 0));
    return true;
  }, [start]);
  const lists = useMemo<Lists | null>(() => {
    if (!files.length || !comps.length) return null;
    const all: Lists = Object.assign({}, ...files.map((f) => readList(f.table, { comps }, anchor, { names })));
    if (all.crew) all.crew = { ...all.crew, rows: all.crew.rows.map((p) => ({ ...p, authorised: locks[p.id] ?? !!o.trusted?.includes(p.name) })) };
    return all;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- trusted is only a first guess
  }, [files, comps, anchor, locks, names]);
  const samples = async () => { add("stock_sap_german.txt", readTable(stock)); add("orders_erp.csv", readTable(orders)); add("shifts_french.xlsx", await readXlsx(await (await fetch(shifts)).arrayBuffer())); };
  return { files, lists, anchor, add, samples, setDay, lock: (id: string, on: boolean) => setLocks((x) => ({ ...x, [id]: on })), clear: () => { setFiles([]); setDay(null); setLocks({}); } };
}
const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export function Company({ c, note }: { c: ReturnType<typeof useCompany>; note?: string }) {
  const input = useRef<HTMLInputElement>(null), [why, setWhy] = useState(""), { lists } = c;
  const take = async (f: File | undefined) => { if (!f) return; setWhy(""); try { if (f.size > 4_000_000) throw new Error("This file is larger than 4 MB."); if (!c.add(f.name, await tableOf(f))) throw new Error("This is no stock list, no list of open orders and no shift plan. The titles of the columns decide."); } catch (e) { setWhy(`${f.name}: ${(e as Error).message}`); } };
  return (
    <div className="text-body text-hmi-muted" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); e.stopPropagation(); for (const f of e.dataTransfer.files) void take(f); }}>
      <p>{note ?? "Stock, open orders and the shift plan, as SAP, Excel or any other system exports them. They take the place of the assumptions."}</p>
      <input ref={input} type="file" multiple accept=".xlsx,.csv,.txt,.tsv" className="hidden" onChange={(e) => { for (const f of e.target.files ?? []) void take(f); e.target.value = ""; }} />
      <div className="mt-2 flex flex-wrap gap-2"><button className={`${plain} h-8`} onClick={() => input.current?.click()}>Add a list</button><button className={`${plain} h-8`} onClick={() => void c.samples().catch(() => setWhy("The sample lists cannot be loaded."))}>Try our samples</button>{c.files.length > 0 && <button className={`${plain} h-8`} onClick={c.clear}>Take them out</button>}</div>
      {why && <p role="alert" className="mt-2 text-warn">{why}</p>}
      {c.files.map((f) => { const got = (f.kind === "stock" ? lists?.stock : f.kind === "orders" ? lists?.orders : lists?.crew) as Got<unknown> | undefined, n = got?.rows.length ?? 0; return (
        <details key={f.name} className="mt-2.5 border-t border-hmi-line pt-2"><summary className="cursor-pointer"><span className="text-hmi-text">{NAME[f.kind]}</span>, {n} {UNIT[f.kind][n === 1 ? 0 : 1]}{got?.left.length ? `, ${got.left.length} rows left out` : ""}</summary>
          <p className="mt-1 truncate text-meta text-hmi-dim" title={f.name}>{f.name}</p>
          <ul className="mt-1 space-y-0.5 text-meta">{got?.notes.map((x) => <li key={x}>{x}.</li>)}{got?.left.slice(0, 12).map((x) => <li key={`${x.row}${x.why}`} className="text-hmi-dim">Row {x.row}: {x.why}.</li>)}{got && got.left.length > 12 && <li className="text-hmi-dim">And {got.left.length - 12} more.</li>}</ul></details>); })}
      {lists?.crew && <fieldset className="mt-3"><legend className="text-hmi-text">Who may lock a machine out?</legend><p className="text-meta">No shift plan knows it. Without anybody no repair can be planned.</p><div className="mt-1 grid grid-cols-2 gap-x-3 gap-y-0.5">{lists.crew.rows.map((p) => <label key={p.id} className="flex items-center gap-2"><input type="checkbox" className="accent-sel" checked={p.authorised} onChange={(e) => c.lock(p.id, e.target.checked)} /><span className="truncate" title={p.skills.join(" and ")}>{p.name}</span></label>)}</div></fieldset>}
      {(lists?.orders || lists?.crew) && <label className="mt-3 flex items-center justify-between gap-3">The lists are from<input type="date" className="rounded-[4px] border border-hmi-line bg-hmi-bg px-1.5 py-1 text-hmi-text [color-scheme:dark]" value={day(c.anchor)} onChange={(e) => { const d = Date.parse(e.target.value); if (!Number.isNaN(d)) c.setDay(d + (((c.anchor % DAY) + DAY) % DAY)); }} /></label>}
    </div>
  );
}
