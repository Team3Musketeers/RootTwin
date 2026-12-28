// Puts the parts of the long calculations (.github/workflows/numbers.yml) together:  node ops_together.mjs <folder with parts> <folder for the result>
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
const [from, to] = process.argv.slice(2), read = (f) => JSON.parse(readFileSync(`${from}/${f}`, "utf8")), files = readdirSync(from).sort(), bench = files.filter((f) => f.startsWith("benchmark-")).map((f) => [f, read(f)]);
mkdirSync(to, { recursive: true });
const write = (name, x) => { if (x) writeFileSync(`${to}/${name}`, JSON.stringify(x, null, 1) + "\n"); };
const usual = bench.filter(([f]) => f.startsWith("benchmark-usual-")).map(([, x]) => x), rough = bench.filter(([f]) => !f.startsWith("benchmark-usual-")).map(([, x]) => x), kinds = {};
for (const x of rough) for (const [k, v] of Object.entries(x.kinds)) kinds[k] = { name: v.name, plants: { ...kinds[k]?.plants, ...v.plants } };
write("ops_benchmark.json", usual.length && { ...usual[0], plants: Object.assign({}, ...usual.map((x) => x.plants)) });
write("ops_rough.json", rough.length && { note: rough[0].note, first: rough[0].first, kinds });
write("lead.json", files.includes("lead-usual.json") && read("lead-usual.json"));
write("ops_rough_lead.json", Object.assign({}, ...files.filter((f) => f.startsWith("lead-") && f !== "lead-usual.json").map(read)));
const weeks = files.filter((f) => f.startsWith("weeks-")).map(read), spans = {};
for (const x of weeks) for (const [k, v] of Object.entries(x.kinds)) spans[k] = { name: v.name, plants: { ...spans[k]?.plants, ...v.plants } };
write("ops_weeks.json", weeks.length && { ...weeks[0], kinds: spans });
// the plant that came when the agents were finished, see EXAMPLES in src/ops/pack.ts
const alone = (f) => (files.includes(f) ? read(f) : null), one = (x) => x && Object.values(x)[0], stranger = { usual: one(alone("stranger-usual.json")?.plants), real: one(alone("stranger-real.json")?.kinds.real.plants), weeks: one(alone("stranger-weeks-usual.json")?.kinds.usual.plants), weeksReal: one(alone("stranger-weeks-real.json")?.kinds.real.plants) };
write("ops_stranger.json", stranger.usual && { note: "Simulation with invented prices. config/plants/moulding-plant.json: it came when the agents were finished, nothing in them was adjusted to it.", ...stranger });
// one line per kind of plant, for the log
const sum = (plants, crew, key) => Object.values(plants).reduce((a, p) => a + p[crew][key], 0);
for (const [name, plants] of [["usual", Object.assign({}, ...usual.map((x) => x.plants))], ...Object.entries(kinds).map(([k, v]) => [k, v.plants])]) console.log(name.padEnd(9), `faults ${Object.values(plants).reduce((a, p) => a + p.faults, 0)}`, ...["rounds", "limits", "agents"].map((c) => `| ${c}: breakdowns ${sum(plants, c, "breakdowns")}, healthy parts swapped ${sum(plants, c, "wastedJobs")}, checks ${sum(plants, c, "checks")}, cost ${Object.values(plants).map((p) => p[c].costPerShift).join("/")}`));
for (const [name, { plants }] of Object.entries(spans)) for (const crew of Object.keys(Object.values(plants)[0]).filter((k) => typeof Object.values(plants)[0][k] === "object")) console.log(`weeks, ${name}`.padEnd(14), crew.padEnd(17), `worn ${Object.values(plants).reduce((a, p) => a + p.faults, 0)} | breakdowns ${sum(plants, crew, "breakdowns")} | healthy parts swapped ${sum(plants, crew, "swapped")} | checks ${sum(plants, crew, "checks")} | cost ${Object.values(plants).map((p) => p[crew].cost).join("/")}`);
