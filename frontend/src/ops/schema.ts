// A small JSON Schema checker for the parts of the standard that plant.schema.json uses, so the browser and Python judge a
// plant pack by the same file and no package is added. Messages are written for the person who fills the file in.
export interface Problem { at: string; text: string }
interface S {
  type?: string; const?: unknown; enum?: unknown[]; $ref?: string; required?: string[]; properties?: Record<string, S>; additionalProperties?: boolean;
  items?: S; minItems?: number; maxItems?: number; minimum?: number; maximum?: number; exclusiveMinimum?: number; minLength?: number; pattern?: string; description?: string;
}
const kind = (v: unknown) => (v === null ? "null" : Array.isArray(v) ? "array" : typeof v);

export function check(root: unknown, value: unknown): Problem[] {
  const out: Problem[] = [], defs = (root as { $defs?: Record<string, S> }).$defs ?? {};
  const say = (at: string, text: string) => out.push({ at: at || "file", text });
  const visit = (s0: S, v: unknown, at: string) => {
    const s = s0.$ref ? defs[s0.$ref.replace("#/$defs/", "")] : s0, k = kind(v);
    if (s.const !== undefined && v !== s.const) return void say(at, `must be ${JSON.stringify(s.const)}`);
    if (s.enum && !s.enum.includes(v)) return void say(at, `${JSON.stringify(v)} is not one of ${s.enum.join(", ")}`);
    if (s.type && !(s.type === k || (s.type === "integer" && k === "number"))) return void say(at, `must be ${s.type === "integer" ? "a whole number" : `of type ${s.type}`}, not ${k}`);
    if (typeof v === "number") {
      if (s.type === "integer" && !Number.isInteger(v)) say(at, "must be a whole number");
      if (s.minimum !== undefined && v < s.minimum) say(at, `must be at least ${s.minimum}`);
      if (s.maximum !== undefined && v > s.maximum) say(at, `must be at most ${s.maximum}`);
      if (s.exclusiveMinimum !== undefined && v <= s.exclusiveMinimum) say(at, `must be more than ${s.exclusiveMinimum}`);
    } else if (typeof v === "string") {
      if (s.minLength !== undefined && v.length < s.minLength) say(at, "must not be empty");
      if (s.pattern && !new RegExp(s.pattern).test(v)) say(at, `"${v}" has the wrong form`);
    } else if (Array.isArray(v)) {
      if (s.minItems !== undefined && v.length < s.minItems) say(at, `needs at least ${s.minItems}`);
      if (s.maxItems !== undefined && v.length > s.maxItems) say(at, `can have at most ${s.maxItems}`);
      if (s.items) v.forEach((x, i) => visit(s.items!, x, `${at}[${i}]`));
    } else if (k === "object") {
      const o = v as Record<string, unknown>;
      for (const r of s.required ?? []) if (!(r in o)) say(at, `"${r}" is missing`);
      for (const [name, x] of Object.entries(o)) {
        const p = s.properties?.[name], here = at ? `${at}.${name}` : name;
        if (p) visit(p, x, here); else if (s.additionalProperties === false) say(here, "is not a known field");
      }
    }
  };
  visit(root as S, value, "");
  return out;
}
