# How RootTwin fits any company and any machine

## 1. The idea

**Machines differ. Their components repeat.** A bottle filler, a car press and a city pump have nothing in common, except
that all of them are built from motors, couplings, gearboxes, bearings, seals, pumps, cylinders, valves, filters, belts, chains,
hoses, fans, brakes and so on. These parts wear out in the same ways everywhere.

So the knowledge sits in a **component library** that every company shares, and everything that belongs to one company sits in
one file, the **plant pack**.

```
 what the company has                one file per plant                 what is the same for everybody
┌──────────────────────┐   adapter  ┌────────────────────┐            ┌───────────────────────────────────┐
│ tag list (CSV, JSON) │──────────► │ PLANT PACK (JSON)  │──────────► │ plant engine: flow, wear, orders   │
│ OPC UA, MQTT         │            │ stations, parts,   │            │ agents: watch, diagnose, forecast, │
│ recorded readings    │            │ tags, people,      │  library   │   plan, guard, learn               │
│ ERP / CMMS export    │            │ spares, orders     │ ◄────────► │ 3D line and parts, control room,   │
│ nothing yet: synthetic│           └────────────────────┘ 20 parts,  │   game                             │
└──────────────────────┘              checked by a schema  29 failures└───────────────────────────────────┘
```

Nothing to the right of the plant pack knows the name of a machine or a company. A new plant is a new file, not new code.

**See it:** page `?ops=connect`. Choose *Bakery*, *Press shop* or *Dairy*: a tag list becomes a 3D line with working agents
in one click. Then *Run this plant*.

## 2. The plant pack

Files: [config/plants/](../config/plants). Schema: [config/schema/plant.schema.json](../config/schema/plant.schema.json)
(JSON Schema 2020-12). The browser and the server read the same files.

| Block | Says | If it is missing |
|---|---|---|
| `stations` | Order of the line, seconds per unit, buffer, kind of machine, its parts (`drive`), a second way to produce | Required |
| `signals` | Tag name in the PLC, what it is on (`FIL.bearing`), what it measures, unit, `scale` and `offset` | Virtual signals and rounds, see section 5 |
| `stations[].tells` | Tags in which the controller says whether the machine runs, how fast, how many units, and which product | The agents see from the signals whether it runs |
| `ambient` | Tag of the hall thermometer | What all housings have in common counts as the hall |
| `calendar` | Shifts and planned stops: work done there costs no production. Time zone of the plant | Required, zone of the computer |
| `crew` | Skills, shift or hours of duty, and who is authorised to lock out | Required, at least one authorised person |
| `spares` | Stock, price, delivery time, express delivery, and which parts it fits when there are several sizes | Nothing on the shelf, one day away |
| `orders` | Customer, units, due time, penalty | No penalty |
| `money` | Margin per unit, cost of an hour of work | Required |
| `life` | How many times longer parts last here than in the library, whose hours are squeezed for demonstrations | 24 for a real plant (an hour there is a day here), 1 for a demonstration |
| `illustrative` | `true` = invented values for a demonstration | Required, so that nobody mistakes a demo for data |

A station with everything the schema needs:

```json
{ "id": "FIL", "name": "Rotary filler", "cycleSec": 3, "buffer": 80, "machine": "carousel",
  "drive": [ { "id": "motor", "type": "motor", "kW": 11, "rpm": 1470 },
             { "id": "gearbox", "type": "gearbox", "teeth": [15, 60] },
             { "id": "bearing", "type": "bearing", "bearing": "6314" } ] }
```

and a tag: raw value 151 °F, engineering value 66.1 °C.

```json
{ "tag": "BKY1.MIXER.MTR_TEMP", "on": "MIXER.motor", "measures": "temperature", "unit": "°C", "scale": 0.5555556, "offset": -17.77778 }
```

**Two checks before anything runs.** First the form (the schema), then the sense: a tag on a part that does not exist, a
person on a shift that does not exist, a machine that needs three units when two are installed, nobody authorised to lock out.
Each mistake is named with its place. The same checks exist twice, in [pack.ts](../frontend/src/ops/pack.ts) and
[plant.py](../roottwin/plant.py), and a test keeps them in step.

```powershell
python -m roottwin.plant check config/plants/bottling-plant.json
```

## 3. Adapters: from what a company has to a pack

| Source | State | Where |
|---|---|---|
| **Tag list** of a PLC, SCADA or historian (CSV, TSV, JSON) | Built | [adapters.ts](../frontend/src/ops/adapters.ts), page `?ops=connect` |
| **Recorded readings** (time in the first column, one column per signal) | Built: the watcher agent reads them and marks what left its normal | [recorded.ts](../frontend/src/ops/recorded.ts), same page |
| **OPC UA** (Siemens, Beckhoff, Codesys, Factory I/O...) | Built: one line in `config/enterprise.yaml` reads every tag of a pack | [connector.py](../roottwin/enterprise/connector.py) |
| **MQTT** | Built, same way | same file |
| **Recorded raw values to normal units** | Built | `python -m roottwin.plant replay <pack> <log.csv>` |
| **Synthetic plant** | Built: the engine produces readings with noise, faults and lying sensors, and ten kinds of plants that do not keep to the library | [world.ts](../frontend/src/ops/world.ts), [sensors.ts](../frontend/src/ops/sensors.ts), [truth.ts](../frontend/src/ops/truth.ts) |
| **Stock, open orders, shift plan** (Excel, CSV, as SAP and others export them; English, French, German column names) | Built. Every row that is left out has a reason, and what no list can know stays open for a person | [erp.ts](../frontend/src/ops/erp.ts), pages `?ops=connect` and `?ops=live`, [samples](../config/samples/company) |
| **Work orders out**, to SAP, Maximo, MaintainX, Limble, Atlas | Built: one mapping file per system, each order leaves once and only once. Tried with our own stand-in only | [outbox.py](../roottwin/enterprise/outbox.py), [config/outbox](../config/outbox) |

### The agents on a plant that really talks

```
controller ──OPC UA──► connector ──► night watch: the same agents, day and night ──► every browser (?ops=live)
             or MQTT                  state survives a restart · journal: who decided what, when, why ──► outbox ──► maintenance system
```

`python -m roottwin.live` reads the block `live` of [enterprise.yaml](../config/enterprise.yaml). `python -m roottwin.live --simulate --open` (or `Start-Live-Plant.cmd`) does
the same with a simulated controller that speaks real OPC UA. Without any server the whole chain runs inside the page `?ops=live`.

- **What is normal** is learned from the plant itself: roughly in six hours, better after a day, three days and a week. Then it stays, so that slow wear is not learned as normal.
- **What a person has to do** because no program can or may (order the spare, turn a machine down, or back up) becomes an errand on the page. The agents count on
  it when somebody has said that it is done.
- **People** log in with a name and a role, and sign for nobody else. Without anybody entered only the computer of the server may give orders.
- **Silence, wrong clocks and nonsense** from a controller are reported to people. They neither stop the watch nor undo an approved repair.

A whole plant over OPC UA:

```yaml
sources:
  opcua:
    - endpoint: opc.tcp://192.168.0.10:4840
      pack: config/plants/bottling-plant.json      # published as factory/bottling-plant/<STATION>/telemetry
      prefix: "ns=2;s="
```

### How the tag list is read

1. **Any table.** Semicolon, comma or tab, decimal comma or point, UTF-8 or the Windows code page. The columns may be called
   *Tag Name*, *Symbol* or *Repère*.
2. **Words in three languages.** `BRG`, *bearing*, *Lager*, *palier* are the same part. German compounds work
   (*Motorlager* is a bearing, not a motor), and so does French word order (*palier de pompe* is a bearing, not a pump).
3. **ISA-5.1 letters** when there are no words: `PT-201` is a pressure in area 200, `VT-301` a vibration in area 300.
4. **Units** are converted: °F, psi, kPa, mbar, in/s, l/min, gpm, ms.
5. **What is not wear stays out**, with the reason: counters, on/off states, setpoints, fill levels, alarms. Signals of the
   **safety circuit are never used**.
6. **What the list does not say** is filled with what is usual for such a machine and drawn with a dashed border.
7. **Every guess shows its reason and can be changed** by a person. A correction always wins.

## 4. Four companies and three exports in this repository

All values are invented and marked so.

| Plant | Stations | Parts | Tags | Own sensor | Seen from a distance | Only on rounds |
|---|---|---|---|---|---|---|
| RootTwin demo line (car parts) | 5 | 22 | 23 | 12 | 8 | 2 |
| Spring water bottling, French tag names | 5 | 19 | 14 | 8 | 10 | 1 |
| City pumping station, nobody at night | 4 | 16 | 12 | 9 | 6 | 1 |
| Medicine caps, injection moulded, Spanish tag names, nobody at night | 5 | 22 | 15 | 10 | 12 | 0 |
| *Bakery* (CSV, English, °F and psi) | 5 | 15 | 16, of which 13 used | 8 | 5 | 2 |
| *Press shop* (CSV, German) | 4 | 13 | 17, of which 14 used | 11 | 2 | 0 |
| *Dairy* (CSV, French, ISA letters) | 5 | 16 | 16, of which 14 used | 13 | 3 | 0 |

The same agents, untouched, run on all seven. Nothing was tuned per plant. The medicine caps came last, when the agents were finished, with eight kinds of
parts that none of the others has: how they do there is the fairest test we have, see the [limits](PROTOTYPE_LIMITS.md), section 4.1.

## 5. When a sensor is missing

Few plants have a vibration sensor on every bearing. The agents step down a ladder and always say on which rung they stand.

| Rung | What the agents have | Example | What they can promise |
|---|---|---|---|
| 1. **Own sensor** | A signal on the part itself | Vibration on the input bearing | Early, and the right part |
| 2. **Seen from a distance** | A neighbour's signal, or a virtual one: motor current, and the **cycle time** that every PLC can measure without new hardware | The clamp needs 0.2 s longer | Early for the station. The part needs one check by hand |
| 3. **Only on rounds** | People. The agents ask for a measurement when a neighbour looks odd | Gearbox of the divider | As late as today |
| 4. **Library default** | Usual life and failure modes of such a part | | A plan for the spare, no forecast |

Rung 2 is what Ford does with "mini-terms" and BMW with its conveyors, see the
[research brief](RESEARCH_AND_VALUE_BRIEF.md). The page also names the **next sensor worth its price**: how often the part fails,
times what a breakdown costs there, times how well the sensor would show it.

## 6. New component, new failure, new kind of machine

| To add | Change | Nothing else |
|---|---|---|
| A bearing size, a gear ratio, a pump with 9 vanes | A number in the pack. The 3D model is generated from it | |
| A failure mode | One entry in [library.ts](../frontend/src/ops/library.ts), one effect in [damage.ts](../frontend/src/ops/scene/damage.ts) | Engine, agents and game pick it up |
| A failure that nobody had thought of | Nothing. The agents say that they do not know the pattern, a person looks and gives it a name, and from then on they look for it at every part of that kind in the plant | |
| A component type | One entry in the library, one model in [models.ts](../frontend/src/ops/scene/models.ts), the type in the schema | See the [checklist](COMPONENT_CHECKLIST.md) |
| A kind of machine | Its outline in [line.ts](../frontend/src/ops/scene/line.ts), its usual parts and names in the adapter | |
| A language | Words in the three lists of the adapter | |

## 7. The way into a real company

1. **Bring the tag list.** Read it on the page, correct the guesses with somebody who knows the line.
2. **Bring stock, open orders and the shift plan** as Excel or CSV. Then fill in what no list can say: margin per unit, who may lock out, what a late order costs.
   Set `illustrative` to `false`: from then on the agents count in days, not in hours.
3. **Look back.** Load recorded readings of a period with a known failure. Would the watcher have seen it, and when? This step
   needs no connection to the plant.
4. **Listen.** Connect read-only through OPC UA or MQTT. The agents watch and stay at level 0 of the autonomy ladder.
5. **Advise.** A person decides on every plan. The track record starts to count.
6. **Prepare and act within limits,** only for failure types whose record allows it, and only what can be undone.

Steps 1 to 3 work today with the data of a company. Steps 4 to 6 are built too, but only our own simulated controller and our own stand-in for a maintenance
system have gone through them, see the [limits](PROTOTYPE_LIMITS.md).

## 8. Limits of this design

- The dictionary of the adapter knows about 330 words. Free-form names (`X17_B`) end up as "not recognised" and need a person.
- The library has 20 parts and 29 failure modes. A vacuum gripper, an oven burner or a laser source is not in it.
- The numbers of the library follow maintenance practice, but they are **assumptions**. On a real plant the normal is learned from
  its own data, and every part that comes out corrects how fast parts wear there.
- A line is a chain: one station after the other. Branches, rework loops and shared machines are not modelled.
- One server watches one line. The history it looks back on is thirty days at the most.
