import { WEB } from "../web";
import replay from "./replay.json";

export const names: Record<string, string> = {
  M1: "Vision", M2: "CNC", M3: "Press", M4: "Welding", M5: "Palletizer", M6: "Conveyors",
};
export const stations = Object.keys(names);
export const cases = Object.keys(replay) as CaseId[];
export type CaseId = keyof typeof replay;
export type Phase = "ready" | "choose" | "diagnosis" | "part" | "compare";
export type Route = typeof replay.A.routes.M1;
type Sensors = typeof replay.A.readings.M1;
export type Incident = Omit<typeof replay.A, "routes" | "readings" | "status"> & {
  routes: Record<string, Route>;
  readings: Record<string, Sensors>;
  status: Record<string, string>;
};
export function compare(data: Incident, pick: string) {
  const root = data.diagnosis.root;
  const matched = root === pick;
  // A correct guess is the guided route. Use the first station for the explicitly labelled alternative.
  const alternate = data.routes[matched ? stations[0] : pick], direct = data.routes[root];
  return { matched, alternate, direct, saved: alternate.down - direct.down,
    extra: direct.parts[data.horizon] - alternate.parts[data.horizon] };
}

export function usable(data: Incident, id: CaseId) {
  const local = replay[id];
  return data?.case === id && data.horizon === local.horizon && data.component === local.component &&
    data.diagnosis?.root === local.diagnosis.root && Array.isArray(data.diagnosis.path) &&
    data.diagnosis.path.length === stations.length - 1 &&
    data.diagnosis.path.every(edge => Array.isArray(edge) && edge.length === 2 && edge.every(mid => stations.includes(mid))) &&
    Number.isFinite(data.nominal?.vibration) && Number.isFinite(data.nominal?.temperature) &&
    Array.isArray(data.buffers) && Array.isArray(data.capacity) &&
    stations.every(mid => {
      const route = data.routes?.[mid], row = data.readings?.[mid];
      return data.status?.[mid] === local.status[mid as keyof typeof local.status] && Number.isFinite(row?.vibration) && Number.isFinite(row?.temperature) &&
        Array.isArray(route?.parts) && route.parts.length === data.horizon + 1 && Array.isArray(route.phases) &&
        route.phases[0]?.at === 0 && route.phases.every(p => Number.isFinite(p?.at)) &&
        Array.isArray(route.route) && route.route[0] === mid &&
        Number.isFinite(route.firstGood) && Number.isFinite(route.down) && route.parts.every(Number.isFinite);
    });
}
export async function loadIncident(id: CaseId, signal: AbortSignal) {
  const offline = { data: replay[id], source: "Offline replay" };
  if (WEB || new URLSearchParams(location.search).has("replay")) return offline;
  try {
    const response = await fetch("/futures/" + id, { cache: "no-store", signal });
    if (response.ok && response.headers.get("content-type")?.includes("application/json")) {
      const data: Incident = await response.json();
      if (usable(data, id)) return { data, source: "Local simulation" };
    }
  } catch { /* The verified local bundle also covers startup timeouts and disconnected demos. */ }
  return offline;
}
