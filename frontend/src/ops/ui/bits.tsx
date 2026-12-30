// Small pieces shared by the screens of the control room.
import type { ReactNode } from "react";
import { money } from "../agents";
import type { Shift } from "../game";
import { mayUse, type Tool } from "../library";

/** Money for people: a plan that costs a little less than nothing (the futures differ by chance) costs nothing. */
export const cash = (g: Shift, v: number) => money(Math.max(0, v), g.plant.pack.money.currency);
export const when = (g: Shift, t: number) => g.session.world.cal.label(t);
/** "1,868 good parts", or "2,040 × 100 m³" for a product that is a quantity itself. */
export const goods = (n: number, product: string) => `${Math.round(n).toLocaleString("en-US")} ${/^\d/.test(product) ? `× ${product}` : `good ${product}s`}`;
/** A length of time in words: 35 min, 4 h, 2 days. */
export const span = (min: number) => { const m = Math.max(0, Math.round(min)); return m < 60 ? `${m} min` : m < 600 ? `${Math.floor(m / 60)} h${m % 60 >= 5 ? ` ${m % 60} min` : ""}` : m < 2880 ? `${Math.round(m / 60)} hours` : `${Math.round(m / 1440)} days`; };
export const pct = (x: number) => `${Math.round(x * 100)} %`;
/** 1, or a small number while a check plays the whole show in a few seconds. */
export const hurry = () => (import.meta.env.DEV && (window as unknown as { __quick?: boolean }).__quick ? 0.06 : 1);
/** Why nobody can go now. */
export const nobody = (g: Shift, tool?: Tool) => {
  const there = g.plant.pack.crew.filter((p) => g.session.world.cal.onDuty(p, g.t) && !g.session.world.isAway(p.id));
  return !there.length ? "Nobody is on duty" : tool && !there.some((p) => mayUse(p, tool)) ? "No electrician is on duty" : "Everybody is busy";
};

export function Section({ title, right, children, className = "" }: { title?: ReactNode; right?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`shrink-0 border-b border-hmi-line px-4 py-3 last:border-b-0 ${className}`}>
      {title && <div className="mb-2 flex items-baseline justify-between gap-2"><h3 className="cond text-body font-semibold text-hmi-text">{title}</h3>{right && <div className="text-meta text-hmi-dim">{right}</div>}</div>}
      {children}
    </section>
  );
}
/** Share of a whole as a thin bar. */
export const Meter = ({ value, color = "var(--color-hmi-muted)", label }: { value: number; color?: string; label: string }) => (
  <div className="h-1.5 overflow-hidden rounded-[2px] bg-white/10" role="meter" aria-label={label} aria-valuenow={Math.round(value * 100)} aria-valuemin={0} aria-valuemax={100}>
    <div className="h-full" style={{ width: `${Math.max(0, Math.min(1, value)) * 100}%`, background: color }} />
  </div>
);
export const Tick = ({ ok, ask }: { ok: boolean; ask?: boolean }) => (
  <svg width="13" height="13" viewBox="0 0 13 13" className="mt-[2px] shrink-0" role="img" aria-label={ok ? "met" : ask ? "your decision" : "not met"}>
    {ok ? <path d="M2 7 L5.2 10 L11 3.2" fill="none" stroke="var(--color-hmi-muted)" strokeWidth="1.8" /> : ask ? <path d="M6.5 1.5 L12 11.5 L1 11.5 Z" fill="none" stroke="var(--color-warn)" strokeWidth="1.5" /> : <path d="M2.5 2.5 L10.5 10.5 M10.5 2.5 L2.5 10.5" stroke="var(--color-alarm)" strokeWidth="1.8" />}
  </svg>
);
export const primary = "cond inline-flex h-9 items-center justify-center rounded-[4px] bg-brand px-4 text-body font-semibold text-[#15181d] transition-colors hover:bg-[#ffd21f] disabled:pointer-events-none disabled:opacity-35";
export const plain = "cond inline-flex h-9 items-center justify-center rounded-[4px] border border-hmi-line bg-hmi-raised px-3 text-body font-medium text-hmi-text transition-colors hover:border-white/25 disabled:pointer-events-none disabled:opacity-35";
