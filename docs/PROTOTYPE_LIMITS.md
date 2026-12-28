# What is real, what is simulated, what is missing

RootTwin is a hackathon prototype. This page says exactly where the demo ends, so that nobody has to guess in front of a jury or a
customer.

## 1. Demo and production

| Topic | In this prototype | Needed in a real plant |
|---|---|---|
| **Data for the agents** | Readings of a simulated plant, with noise, neighbours that disturb each other, and sensors that lie | Live readings. The connector (OPC UA, MQTT) already converts them to the names of the plant pack, **but the agents of the control room do not listen to it yet** |
| **Measured data** | Two checks, see section 3 | Months of readings from the plant itself, with known failures |
| **Component library** | 20 parts, 29 failure modes. Shapes follow maintenance practice, **numbers are assumptions** | Values from the maker, from the maintenance history, corrected by the learner |
| **Time** | Hours stand for weeks: a bearing wears out in about 30 to 46 hours | Real wear takes weeks or months. The method does not depend on the scale, the thresholds would be tuned again |
| **Prices, people, orders** | Invented, marked `illustrative` in every plant pack | From ERP, MES and maintenance system. No such interface is built |
| **Work orders** | Exist only in the page | Written back into SAP PM, Maximo or another system |
| **Lockout** | A game step that teaches the order | The company's own procedure, a real lock, the authorised person. Software never replaces it |
| **Agents that act alone** | May order a spare and slow a machine down, in the simulation, after enough confirmed findings | Only with the plant's approval, only inside limits that the PLC enforces |
| **Security** | No login, no roles on the server. The OPC UA server runs without security in the demo network | Users and rights, encrypted OPC UA, a zone model such as IEC 62443, an audit log |
| **Availability** | One browser tab, or one Docker host | Redundancy, monitoring, updates without a stop |
| **Rules** | No certification of any kind | Machinery Regulation (EU) 2023/1230, AI Act, works council, legal advice |

RootTwin stays **outside the safety chain** on purpose. It reads, calculates and advises. It never reads or writes a safety signal.

## 2. Assumptions behind the simulation

- **Wear** grows by the same factor in the same time (exponential), faster at higher speed, with random jitter. Real damage
  can pause or jump.
- **Signals** follow the wear in proportion, with normal noise, one reading every five minutes, and ±20 % difference between machine and
  library. Real signals drift with the product, the weather and the operator.
- **A person on a round** notices a part when its damage passes a level set per failure mode, on two rounds per shift. Because time is
  squeezed, four hours between two rounds weigh more than in reality. The lab therefore also shows when a person
  *standing beside the machine all day* could notice.
- **The two crews without agents are good crews.** They repair as fast, order express when it pays, and wait for a planned stop when the
  damage allows it. One of them also has a dashboard with fixed limits.
- **A breakdown** takes longer than a planned swap (1.7 times the work, 1.8 times the parts), because it damages its neighbours.
- **The line** is a chain of stations with buffers. No branches, no rework loops, no quality model beyond a scrap share.
- **The planner** tries 24 futures per option. Its risks are therefore steps of about 4 %.
- **Checks by hand** find a real fault in about 95 % of the cases once the damage is above 6 %, and give a false hit in 4 %.

## 3. What was checked on measured data

| Check | Data | Result |
|---|---|---|
| **Does the bearing formula hold?** From size and speed alone it gives the frequency at which a damaged bearing knocks | Case Western Reserve University, bearing 6205 with a pit of 0.18 mm, about 1,797 rpm ([bearing_spectrum.py](../scripts/bearing_spectrum.py)) | Outer race: formula 106.9 Hz, measured 107.7 Hz. Inner race: 162.6 and 161.5 Hz. Within 0.7 %, and in both cases the highest line of the spectrum |
| **Does the watcher work on a real machine?** The same agent, untouched, reads the four signals of a milling machine whose cutting edge wears | University of California, Berkeley, two tools ([recorded.ts](../frontend/src/ops/recorded.ts), page `?ops=connect`) | Tool with 17 runs: first signal in run 3, motor current in run 5, edge worn out (0.3 mm) in run 11. Tool with 6 runs: noticed in run 2, worn out in run 4. **An ordinary limit was passed in run 2 as well: no advantage there** |

Two checks are an indication, not a proof. The diagnosis, the forecast and the planner were tested on simulated plants only.

## 4. What is not built

- The control room on live data. The missing piece is a source that fills the agents' observation from telemetry instead of
  from the simulated plant.
- Interfaces to ERP, MES and maintenance systems.
- A language model in the control room. All sentences there come from templates, all decisions from tested code. The maintenance
  copilot of the 3D factory can use one, see the README.
- Learning of new failure modes. The learner corrects odds, it does not invent.
- More than one line at a time, more than one user in the control room.
- Phones. The pages are made for a screen of at least 1280 pixels.

## 5. Known weak spots

- **Few sensors, no night crew:** in the city pumping station the agents help least. Without a signal nearby they are as blind as everybody.
- **6 % of the simulated faults** were not seen by the agents before the stop (27 of 435, see [lead.json](../frontend/src/ops/lead.json)).
  25 of them were on parts without any signal nearby.
- **Eight parts stand in none of the example plants** (fan, chain, brake, gripper, heater, hose, guide, cooler). Who notices their failures
  first was simulated on a test bench: beside a motor, each with the sensor that suits it best. That is kinder to the agents than a real
  line, so these 260 runs are not in the 435.
- **The simulator and the agents share one component library** (with ±20 % difference per machine). This flatters the agents. Only data
  from a plant can show by how much.
- **Two causes with the same pattern** cannot be told apart without a check by hand. The agents then ask instead of guessing.
- **Very fast failures,** faster than a few readings, are a job for the protection relay, not for agents.
