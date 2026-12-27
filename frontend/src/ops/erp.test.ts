// Lists as companies export them: SAP as text, a table with decimal points, a shift plan from Excel. Three languages.
import { describe, expect, it } from "vitest";
// @ts-expect-error -- the project has no Node types
import { readFileSync } from "node:fs";
import orders from "../../../config/samples/company/orders_erp.csv?raw";
import stock from "../../../config/samples/company/stock_sap_german.txt?raw";
import { partOf } from "./adapters";
import { daysOf, kindOf, merge, readClock, readList, readTable, type Cell } from "./erp";
import { complete, PACKS, validate } from "./pack";
import { Session } from "./session";
import { readXlsx } from "./xlsx";

const pack = PACKS[0], plant = complete(pack), day = Date.UTC(2026, 11, 28, 6), sheet = () => { const b = readFileSync("../config/samples/company/shifts_french.xlsx") as Uint8Array; return readXlsx(b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer); };
const list = (t: Cell[][]) => readList(t, plant, day)!;

describe("lists of a company", () => {
  it("the stock list of SAP, German, as unconverted text", () => {
    const { rows, left, notes } = list(readTable(stock)).stock!, of = (part: string) => rows.filter((r) => r.part === part);
    expect(of("bearing")).toEqual([{ part: "bearing", stock: 1, price: 94.5, leadHours: 24, expressHours: 10, expressFee: 80, size: "6310", fits: ["CNC.bearing", "PRS.bearing"] }]);
    expect(notes.join()).toMatch(/No bearing for drum bearing in the list/);                                                     // a 6206: the 6208 with twelve on the shelf fits nowhere here
    expect(of("motor").map((r) => [r.size, r.stock, r.leadHours, r.fits])).toEqual([["15 kW", 0, 48, ["CNC.motor"]], ["30 kW", 0, 130, ["PRS.motor"]], ["5.5 kW", 1, 24, ["WLD.motor"]]]);
    expect(of("filter")[0].price).toBe(18.5); expect(of("cylinder").map((r) => r.price)).toEqual([2765, 165]);                    // the price of filters is for a hundred pieces
    expect(left[0]).toEqual({ row: 7, why: '"Rillenkugellager 6208 C3": another size than the 3 bearings here' }); expect(rows.some((r) => r.part === "pump")).toBe(true); expect(left.map((x) => x.why).join()).toMatch(/Schutzhandschuhe/); expect(notes.every((n) => !/undefined|NaN/.test(n))).toBe(true);
    expect(rows.every((r) => r.stock < 600)).toBe(true);                                                                        // the sum at the end is no material
    const full = complete(merge(pack, { stock: list(readTable(stock)).stock })), c = (k: string) => full.comps.find((x) => x.key === k)!;
    expect([c("CNC.bearing").spare, c("CNV.bearing").spare, full.spares["bearing 6310"].stock, full.spares.bearing.stock]).toEqual(["bearing 6310", "bearing", 1, 0]);
  });
  it("open orders: what is delivered or cancelled is no longer open", () => {
    const { rows, left } = list(readTable(orders)).orders!;
    expect(rows.map((r) => [r.id, r.units, r.dueHour])).toEqual([["0000118", 1100, 35], ["0000119", 1150, 59], ["0000120-10", 950, 83], ["0000120-20", 400, 131]]);
    expect(rows[0].customer).toBe("Car maker North"); expect(left.map((x) => x.why)).toEqual(["already delivered", "rejected in the ERP"]); expect(daysOf(readTable(orders))).toEqual([Date.UTC(2026, 11, 29), Date.UTC(2027, 0, 2)]);
  });
  it("the shift plan from Excel, French, one column per day", async () => {
    const t = await sheet(), { rows, left, notes } = list(t).crew!;
    expect(kindOf(t)?.kind).toBe("roster"); expect(rows.length).toBe(5); expect(left).toEqual([]);                             // one of six is on holiday all week
    expect(rows.every((p) => !p.authorised && !/Amal|Noor|Sacha|Yanis|Lou/.test(p.name))).toBe(true); expect(notes.join()).toMatch(/Names stay/);
    expect(rows[0]).toMatchObject({ name: "Mechanic 1", skills: ["mechanical"] }); expect(rows[2].skills).toEqual(["electrical", "mechanical"]);
    expect(rows[0].duty.slice(0, 4)).toEqual([[0, 8], [24, 32], [48, 56], [80, 88]]);                                           // three mornings, then an afternoon
  });
  it("a plant with the company's own lists is valid and runs, and who is on duty changes from day to day", async () => {
    const got = { ...list(readTable(stock)), ...list(readTable(orders)), ...list(await sheet()) }, mine = merge(pack, got, 500);
    expect(validate(mine).map((x) => x.text).join()).toMatch(/authorised/);                                                     // nobody may lock out until a person says who
    mine.crew = mine.crew.map((p) => ({ ...p, authorised: p.skills.includes("mechanical") })); expect(validate(mine)).toEqual([]);
    const full = complete(mine), { cal } = new Session(full, { id: "x", title: "", story: "", lesson: "", plant: mine.id, hours: 72, seed: 1, happenings: [] }).world, first = mine.crew[0];
    expect([1, 25, 49, 73, 81].map((h) => cal.onDuty(first, h * 60))).toEqual([true, true, true, false, true]); expect(mine.about).toMatch(/spares, orders, people/);
    const s = new Session(full, { id: "x", title: "", story: "", lesson: "", plant: mine.id, hours: 72, seed: 1, happenings: [] }); while (!s.over) s.step(); expect(s.world.orders[0].done).not.toBeNull();
  }, 30_000);
  it("words for parts and times of day", () => {
    expect(["Rillenkugellager 6310", "Pump seal 40 mm", "Joint de pompe", "Kugelgewindetrieb", "Getriebemotor", "Handschuhe"].map(partOf)).toEqual(["bearing", "seal", "seal", "screw", "motor", null]);
    expect(["06:00", "2:30 pm", "0600", "14h15"].map(readClock)).toEqual([360, 870, 360, 855]); expect(readClock(0.25)).toBe(360);
  });
});
