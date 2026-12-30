# What is real, what is simulated, what is missing

RootTwin is a hackathon prototype. This page says exactly where the demo ends, so that nobody has to guess in front of a jury or a
customer.

## 1. Demo and production

| Topic | In this prototype | Needed in a real plant |
|---|---|---|
| **Data for the agents** | In the game: readings of a simulated plant, with noise, sensors that lie, products that change. On the page `?ops=live`: messages of a controller over **OPC UA** or MQTT. The agents listen day and night, also when no browser is open. **Tried from end to end with our own simulated controller only** | A real controller: one block in [enterprise.yaml](../config/enterprise.yaml), and a week in which the agents learn what is normal |
| **Measured data** | Three checks, see section 3 | Months of readings from the plant itself, with known failures |
| **Component library** | 20 standard parts, 29 ways to fail. Shapes follow maintenance practice, **numbers are assumptions**. A second agent read it as a maintenance engineer would and had forty objections to checks, repair steps and two effects; all were dealt with. **No practitioner has read it yet.** A failure that is not in it is learned when a person finds it and gives it a name | A review by people who repair such machines, values from the maker and from the maintenance history |
| **Time** | The game squeezes weeks into hours: a bearing lasts 30 to 46 hours. A plant file says how much longer parts really last (`life`). Without a word a real plant gets 24: an hour of the library is a day there. Section 4 has the numbers for both | The real speed of wear. The agents correct it with every part that comes out |
| **Prices, people, orders** | Invented, marked `illustrative` in every plant pack. Stock, open orders and the shift plan can be read from Excel or CSV exports, with the column names of SAP and others in three languages. **Tried with sample files that we made ourselves** | The lists of the company, and two things that no list knows: who may lock out, and what a late order costs |
| **Work orders** | In the game they exist only in the page. From the live page an approved order leaves once, and only once, for SAP, Maximo, MaintainX, Limble or Atlas ([mapping files](../config/outbox)). **None of these systems was ever asked: we tried it with our own stand-in** | Access, a test client, and somebody who checks every field |
| **Lockout** | A step that teaches the order | The company's own procedure, a real lock, the authorised person. Software never replaces it |
| **Agents that act alone** | They may write one thing to a controller: a lower speed, if the plant names the node for it, the manager has allowed it and the record of the agents is good enough. Back up only when a person says so. Everything else is an errand for a person | The plant's approval, and limits that the PLC enforces |
| **Security** | Login with roles that may do as little as their work needs, encrypted OPC UA with certificates, a journal in which a changed entry shows. A second agent that had not written the code reviewed it and found fifteen faults, all repaired | Certificates for the web page, the user directory of the company, a zone model such as IEC 62443, a test by outsiders |
| **Availability** | One program that starts again by itself and goes on where it stopped | Redundancy, monitoring, updates without a stop |
| **Languages** | English and French on all pages of the control room. A test draws every desk, dialog and page of it in French, in nine shifts, on the live plant and with three tag lists, and fails when a word stays English. A second agent read the wording as a French maintenance engineer would and had forty corrections; no real one has read it. The 3D factory and *The Last Warning* are English only | A review by the people who use it, more languages |
| **Rules** | No certification of any kind | Machinery Regulation (EU) 2023/1230, AI Act, works council, legal advice |

RootTwin stays **outside the safety chain** on purpose. It reads, calculates and advises. It never reads or writes a safety signal.

## 2. Assumptions behind the simulation

- **A person on a round** notices a part when its damage passes a level set per failure mode. Somebody who is beside the machine hears the last
  stage (over 90 % damage) in any case. That is generous: section 4 shows what it is worth.
- **All crews are good crews.** They repair equally fast, order express when it pays, and wait for a planned stop when the damage allows it.
- **A breakdown** takes longer than a planned swap (1.7 times the work, 1.8 times the parts), because it damages its neighbours.
- **The line** is a chain of stations with buffers. No branches, no rework loops, no quality model beyond a scrap share.
- **The planner** tries 24 futures per option, and takes the chance of a breakdown from 120 versions of the truth.
- **Checks by hand** find a real fault in about 95 % of the cases once the damage is above 6 %, and give a false hit in 4 %.

## 3. What was checked on measured data

| Check | Data | Result |
|---|---|---|
| **Does the bearing formula hold?** From size and speed alone it gives the frequency at which a damaged bearing knocks | Case Western Reserve University, bearing 6205 with a pit of 0.18 mm, about 1,797 rpm ([bearing_spectrum.py](../scripts/bearing_spectrum.py)) | Outer race: formula 106.9 Hz, measured 107.7 Hz. Inner race: 162.6 and 161.5 Hz. Within 0.7 %, and in both cases the highest line of the spectrum |
| **Does the watcher work on a real machine?** The same agent, untouched, reads the four signals of a milling machine whose cutting edge wears | University of California, Berkeley, two tools ([recorded.ts](../frontend/src/ops/recorded.ts), page `?ops=connect`) | Tool with 17 runs: noticed in run 3, edge worn out (0.3 mm) in run 11. Tool with 6 runs: noticed in run 2, worn out in run 4. **An ordinary limit was passed in run 2 as well: no advantage there** |
| **Does the ear of the listening page work?** The same code that listens to the microphone (`?ops=listen`) gets the sound of a good bearing, then of a damaged one | The same bearings of Case Western Reserve University, three damaged ones | The change was heard after 3.9 seconds each time. No false alarm in the ten seconds before. **Never tried with a microphone at a real machine** |

Three checks are an indication, not a proof. The diagnosis, the forecast and the planner were tested on simulated plants only.

## 4. What we calculated, and what it is worth

All of it is simulated, with invented prices. GitHub repeats it after every change of the agents ([numbers.yml](../.github/workflows/numbers.yml)).

### 4.1 Plants that do not keep to the library

A simulator that shares its library with the agents flatters them. So the same 207 worn parts were run again in plants that go their own way.

| The plant | Breakdowns: good crew | with alarm limits | with agents | Healthy parts swapped | Stop within the range given (80 % would be right) |
|---|---|---|---|---|---|
| As the library of the agents believes | 154 | 144 | 24 | 6 | 98 % |
| Noise that remembers | 154 | 146 | 46 | 7 | 99 % |
| Hall ±4 °C over the day | 154 | 149 | 19 | 3 | 98 % |
| Four products | 154 | 144 | 21 | 7 | 94 % |
| A fifth of the readings lost, outages | 154 | 148 | 19 | 3 | 97 % |
| Effects off by up to a half, some with the other sign | 154 | 140 | 40 | 8 | 88 % |
| Wear that runs away at the end | 167 | 171 | 20 | 7 | 98 % |
| Wear that pauses and jumps | 167 | 157 | 43 | 9 | 73 % |
| Parts last half as long | 181 | 180 | 51 | 5 | 71 % |
| The load of one station changes for good | 154 | 147 | 18 | 20 | 96 % |
| **A bit of everything** | 166 | 164 | **70** | 6 | 88 % |

The agents hold up well when the hall gets warm, readings are lost, products change or a load changes. They suffer when parts **wear twice as fast** as usual,
when the noise of a signal **remembers itself**, and when wear **rests and jumps**. "A bit of everything" is the line to quote.

**A plant that they did not know.** All of the above are the three plants beside which the agents were built. The fourth example, medicine caps from an injection
moulding machine ([moulding-plant.json](../config/plants/moulding-plant.json)), came when they were finished. It has eight kinds of parts that none of the others has, and
nobody in the hall at night. Nothing in the agents was adjusted to it: what changed since then changed for all plants alike (who may measure in a cabinet, two effects in the library). Breakdowns with a good crew / alarm limits / agents, of 70 worn parts: 55 / 56 / **5**, with
a bit of everything 54 / 57 / **26**. In real time spans (section 4.2), with a look at every part every week: 9 to 40 without agents,
2 to 10 with alarm limits, **0** with agents.

### 4.2 Does a good crew need agents at all?

The jury's question, and the game does not answer it: two rounds a shift in squeezed time are like one look at every part every four days. So nothing is
squeezed here: a bearing lasts 30 to 46 days, 207 worn parts in 120 stretches of 72 days. The first number holds when somebody always hears the last day
of a part, the second when nobody does.

| Who watches | Breakdowns of 207, plant as the library believes | A bit of everything |
|---|---|---|
| Somebody looks at every single part every four hours | 0 | 0 |
| Somebody looks at every single part every day | 0 | 9 to 14 |
| Somebody looks at every single part every week | 11 to 91 | 53 to 147 |
| Somebody looks at every single part every four weeks | 19 to 168 | 58 to 176 |
| Alarm limits, and a look every week | 2 to 26 | 14 to 34 |
| Agents alone, nobody makes rounds | 8 | 9 |
| **Agents, and a look every week** | **0 to 3** | **3 to 8** |

**The jury is right: whoever really looks at every part every day misses next to nothing.** With agents one look a week is about as good: 0 to 3 breakdowns of 207, and in the plant
with a bit of everything 3 to 8 against 9 to 14. Our lines have 16 to 22 parts, a plant has thousands, and nobody looks at all of them every day. The agents look
every five minutes and called a person 2.2 times in 72 days per line. In the first column everything that broke with agents alone was a part without any sensor nearby: that is what the weekly look is for.

## 5. What is not built, and what was never tried

- A real controller, a real maintenance system, a real ERP. All three doors are built and were opened with our own stand-ins only.
- The live page on a phone in a real Wi-Fi, a GitHub Codespace, a microphone at a real machine.
- The start files do work on a computer that has never seen the project: GitHub starts `Start-Live-Plant.cmd` on a fresh Windows computer after every change
  ([fresh-computer.yml](../.github/workflows/fresh-computer.yml)), and after about a minute the page, the agents and the simulated controller were there.
- **The real language model in the control room.** Without credentials all sentences come from templates. With them a model may pick the question and put the answer into words, never
  decide. That was tested with a stand-in that answers in the same format, not with the real model. The guard compares numbers, times and shares with the facts. **It does not check the
  meaning of a sentence:** a right number in a wrong sentence would pass. That is why the calculated answer always stays below.
- A test at a real machine and a talk with a technician. Both are prepared in [FIELD_KIT.md](FIELD_KIT.md).
- The prices. No customer has seen them ([BUSINESS_MODEL.md](BUSINESS_MODEL.md)).
- More than one line per server.
- Branches, rework loops and machines that two lines share.

## 6. Known weak spots

- **The eight newest kinds of parts** (fan, chain, brake, gripper, heater, hose, guide, cooler) stand in one example plant only. Who notices their failures first was
  measured on a test bench: each beside a motor, with the sensor that suits it best. That is kinder than a real line, so these 260 runs are not among the 261 below.
- **Without a signal nearby the agents are as blind as everybody.** 18 of 261 simulated faults were not seen before the stop, and all of them were on such
  parts ([lead.json](../frontend/src/ops/lead.json)).
- **They swap healthy parts too:** 6 in 120 stretches of three days, and 20 when the load of a machine changes for good and nobody says so. That is why the record is on
  the screen and a person decides.
- **Two causes with the same pattern** cannot be told apart without a check by hand. The agents then ask instead of guessing.
- **Very fast failures,** faster than a few readings, are a job for the protection relay, not for agents.
- **Forecasts are ranges.** For parts that last half as long as usual the real stop lay inside the range in 71 % of the cases, not in 80 %.
