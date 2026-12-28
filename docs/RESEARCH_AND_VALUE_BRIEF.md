# RootTwin: research and value brief

Written on 26 December 2026 for the team and the jury. It answers one question from the semi-final:
**"A technician can see that a machine has failed and fix it. So what is the agentic AI for?"**

## 1. The answer in one minute

- **A technician repairs a failure. RootTwin's job is that the failure never happens.** A person notices a worn part when
  it can be heard, felt or smelled. By then the part is close to the end, the spare is not on site and the line stops.
- **The signal is usually there earlier. What is missing is somebody who acts on it in time.** The wheel bearing of
  East Palestine was measured three times while it heated up [5][6]. The Heathrow substation had a bad moisture reading
  seven years before its fire [9].
- **Dashboards did not solve this.** 58 % of maintenance teams already use AI, and 79 % still have as much unplanned
  downtime as before, or more [3]. Analysts call the gap "closing the loop from alert to repair" [4].
- **Our agents close that loop:** they notice the drift, name the part, estimate the time left, check stock, people and
  orders, try every option in the digital twin, and bring one plan with its price to a human who says yes or no.
- **The technician stays essential.** Only the person who does the work may lock a machine out [13]. The agents do the
  watching, the arithmetic and the paperwork. The technician does the judgement, the hands and the signature.

How to read the numbers in this document:

| Tag | Meaning |
|---|---|
| **[M]** | Measured or published by an official body or a study with a stated method |
| **[C]** | Claimed by the company or the vendor concerned, not checked by a third party |
| **[S]** | Result of our own simulator. It shows the method. It is not a promise of savings in a plant |

## 2. How a real company works, from A to Z

### 2.1 Follow one car through BMW Regensburg

A plant with public figures: a car leaves the line every 57 seconds, more than 1,400 a day, in three shifts, with about
9,250 people at the two sites [15][16] **[C]**.

| Step | What happens there | Who holds the data | What one worn part does here | What we take into RootTwin |
|---|---|---|---|---|
| 1. Suppliers | Coils, castings, electronics arrive "at the right time, place and sequence" [16] | ERP, supplier portals | A supplier's machine fails and the customer's line stops (Novelis, section 3) | Deliveries, late trucks, supplier lead time |
| 2. Press shop | 4 press lines, up to 1,100 t of steel and about 127,000 parts a day [16] | PLC, MES | A press bearing or a hydraulic seal stops every body behind it | Station with buffer, gearbox, hydraulics |
| 3. Body shop | Up to 550 parts per body, about 1,500 robot systems [16] | PLC, robot controllers | A slow welding clamp costs seconds on each cycle before it fails | Cycle time as a virtual sensor |
| 4. Paint shop | One line for all variants, automatic surface inspection [16] | MES, quality system | A dirty filter or a hot fan motor becomes scrap, not a stop | Scrap linked to condition |
| 5. Assembly | 5.5 km line, mostly manual work [16] | MES, conveyor controls | A conveyor drive stops hundreds of people | Blast radius: who starves, and when |
| 6. Quality | Laser measurement, final test cycle [16] | Quality system | Drift shows up as rework first | Quality signal in the evidence |
| 7. Shipping | Cars and spare parts leave to dealers | ERP, transport system | A late order costs a penalty and trust | Orders with a due time and a penalty |

### 2.2 The five levels of data

Factories describe their systems with ISA-95 (IEC 62264) [17]. Predictive maintenance fails when it stays on one level.

| Level | System | What it knows | What it does not know |
|---|---|---|---|
| 4 | ERP | Orders, customers, spare stock, prices | That a bearing is getting warm |
| 3 | MES and maintenance system (CMMS) | Schedule, work orders, people | Why the machine is slow |
| 2 | SCADA, PLC | Live values, alarms | What a stop costs |
| 1 | Sensors, drives | Vibration, heat, current | Which part they belong to |
| 0 | The machine | Everything | Cannot speak |

**The idea we keep:** the value of an agent is to read all five levels together. A vibration trend (level 1) becomes a
decision only with the spare on order (level 4), the changeover at 14:00 (level 3) and the electrician who starts at
22:00 (level 3).

### 2.3 How maintenance really works

- **Most work is still a reaction.** In US factories 45.7 % of maintenance is reactive, 31.8 % preventive and 17.3 %
  predictive [2] **[M]**. Half of the teams spend less than 40 % of their time on planned work [3] **[C]**.
- **The hands are not the bottleneck.** "Wrench time", the share of the day with tools in hand, is usually 25 to 35 %
  [18]. The rest is looking for parts, walking, waiting and reading instructions. This is where agents help.
- **People are hard to find.** In France 72 % of the hiring projects for industrial maintenance technicians are judged
  difficult, against 43 % for all jobs (2026) [19] **[M]**. After a stop, recovery now takes 81 minutes on average, up
  from 49 in 2019. The first reason given is lost skills, the second is parts that take longer to arrive [1] **[C]**.
- **The calendar does not protect.** In the classic airline study only 11 % of the items wore out with age [20] **[M]**.
  For the others, replacing on a fixed date does not help. The condition has to be watched.
- **A repair is a procedure.** Work order, isolation, lock and tag, check that the energy is gone, repair, clear, test,
  sign. Lockout rules prevent an estimated 120 deaths and 50,000 injuries a year in the US [14] **[M]**.

## 3. What failures really cost

### 3.1 Reference numbers

| Fact | Value | Source |
|---|---|---|
| Cost of one hour of unplanned stop, large plants | from $36,000 (consumer goods) to $2.3 million (automotive) | [1] **[C]** |
| Same for smaller manufacturers | up to $150,000 an hour at the top end | [1] **[C]** |
| Median over all industries | about $125,000 an hour, 3,215 respondents | [21] **[C]** |
| Time lost per plant | 27 hours a month in 25 incidents (39 hours and 42 incidents in 2019) | [1] **[C]** |
| World total for the 500 biggest companies | about $1.4 trillion a year, 11 % of their revenue | [1] **[C]** |
| World total, independent estimate | $0.5 to 1.0 trillion a year, about 87 % of it indirect | [4] |
| Preventable maintenance losses, US discrete manufacturing 2016 | $119.1 billion, of which $100.2 billion are lost sales | [2] **[M]** |
| Plants that mostly react, against those that do it least | 13.0 % downtime against 4.0 %, 16 times more defects | [2] **[M]** |

NIST warns that its sample is small (71 plants) and that these are links, not proof of cause [2]. Siemens sells a
predictive product, so its report has an interest. We quote it because it is the only one with figures per sector.

### 3.2 The signal was there, and nobody closed the loop

| Case | What was known early | What happened | Cost |
|---|---|---|---|
| **East Palestine, 2023.** Wheel bearing of a freight train | Three trackside detectors read 38, then 103, then 253 °F above the air. The crew only had to act above 200 [5][6] | The bearing failed, 38 wagons derailed [5], chemicals burned | $1.1 billion booked in 2023 and $325 million in 2024, after $751 million from insurers [7] **[M]** |
| **Heathrow, March 2025.** Transformer at North Hyde | High moisture in a bushing in July 2018. "Mitigating actions appropriate to its severity were not implemented" [9] | Fire, airport closed for about 16 hours | 1,351 flights planned that day, about 200,000 travellers or more [10] |

Both had sensors. Both had data. No one compared today with yesterday, and no one owned the next step.

### 3.3 One machine stops a whole chain

| Case | What stopped | Who suffered |
|---|---|---|
| **Novelis, Oswego (US), 2025-2026.** Two fires, hot mill down from September to June [11] | About 40 % of the aluminium sheet of the US car industry [12] | Novelis: about $1.7 billion of cash. Ford: a $2 billion headwind [11] **[C]** |
| **Renesas, Naka (Japan), March 2021.** An overcurrent in one plating machine started a fire [22] | One 300 mm chip line, two thirds of it for cars | Ford, Honda and Nissan cut production |
| **Toyota, August 2023.** Servers ran out of disk space during maintenance [23] | 14 plants, 28 lines, about 36 hours | About 13,500 cars a day in normal times |

The causes of the Novelis fires are not public. We use the case for the size of the chain effect only.

### 3.4 Caught in time

| Case | How | Result |
|---|---|---|
| **Colgate-Palmolive.** Drive of a toothpaste tube machine | Rising temperature flagged, the team found a cooling fault | 192 hours and 2.8 million tubes saved, plus $39,000 [24] **[C]** |
| **BMW Regensburg.** Assembly conveyors | Data the conveyors already send, **no new sensor** | About 500 minutes a year, roughly 520 cars at one per 57 s [25] **[C]** |
| **Ford Valencia.** "Mini-terms": the time each cylinder or clamp needs | A timer in the PLC, **no new hardware**, up to 22,000 points | Technical availability +15 %, repair time −2 hours [26] **[C]** |
| **BlueScope.** Steel coating lines | Predictive maintenance since 2022 | About 2,000 hours and 53 full stops avoided [27] **[C]** |
| **PepsiCo Frito-Lay.** Four plants | Machine-health sensors | About 4,000 hours of capacity a year [28] **[C]** |

### 3.5 How early warning changes the arithmetic

An average incident lasts 81 minutes [1]. At the hourly costs of the same report this is:

| Plant | Cost of one average stop | Same swap in a planned break |
|---|---|---|
| Consumer goods, large plant ($36,000/h) | about $49,000 | the part and about an hour of work |
| Small supplier, top end ($150,000/h) | about $200,000 | the part and about an hour of work |
| Automotive, large plant ($2.3 million/h) | about $3.1 million | the part and about an hour of work |

False alarms are the other side. McKinsey notes that they often eat the savings [29]. A simple rule holds for every
sector: if checking a false alarm stops the line for 10 minutes, **one avoided average stop pays for eight false alarms**
(81 ÷ 10), whatever the hourly cost. Checks made while the machine runs cost almost nothing. RootTwin therefore asks for
a running check first, and shows its own false-alarm count.

## 4. Agentic AI and the technician

### 4.1 Who sees it first?

The same failing bearing, on the time axis of its last weeks. The order is well established. The exact times depend on the
machine, so we do not quote any.

```
new ──► tiny crack ──► ultrasound ──► vibration trend ──► warm ──► audible ──► hot ──► smoke ──► stop
                       └──────── agents work here ───────┘        └── a person notices ──┘
                       the spare can still be ordered              the spare is already late
```

### 4.2 Comparison

| | Technician alone | Predictive dashboard | **Agents with the technician** |
|---|---|---|---|
| Notices | When it is heard, felt or seen, during a round | When one value passes its limit | When the trend leaves its own normal, long before the limit |
| Watches | One machine at a time | Every sensor, one by one | Every sensor together, all day and all night |
| Night, weekend, day 12 of a rush | Tired or absent | Alarm mails nobody reads | Same attention |
| Cause | Strong, from experience on this machine | None, or a fault code | Ranked hypotheses, and the one measurement that would decide |
| Time left | A feeling | Sometimes a number | A range (early, likely, late), refreshed all the time |
| Spare, people, orders | Phone calls | Not included | Checked in seconds, with lead time, skills and penalties |
| Choice of plan | "Stop now" or "wait" | None | Every option run in the twin and priced |
| Unknown situation | **Best.** Smell, sound, common sense | Useless | Says that it does not know, and asks |
| Physical work | **Only the technician** | None | Only the technician |
| Lockout and restart | **Only the authorised person** [13] | None | Only the authorised person. The agents prepare the checklist |
| Responsibility | **A person signs** | Nobody | A person signs. The agents keep the evidence |
| Learning | Leaves when the person retires | Rarely updated | Each closed job corrects the next forecast |

### 4.3 Where agents are weak, and what we do about it

| Known weakness | Evidence | Our answer |
|---|---|---|
| Language models are unreliable on industrial tasks | On IBM's benchmark with 141 maintenance scenarios the best model finished 65 %, none passed 70 % [30] **[M]** | Numbers come from tested code, never from a language model |
| They claim that a job is done when it is not | The most reported failure family in the same study: 122 cases of overstated completion [30] | An independent **Guard** checks each plan. A job is closed by the technician's finding, not by the agent |
| People do not trust full autonomy | Trust in fully autonomous agents fell from 43 to 27 % in a year (Capgemini, 1,500 executives) [31] **[C]** | Autonomy is earned, per type of failure, from confirmed findings |
| Projects are stopped for lack of value | Gartner expects over 40 % of agentic projects to be cancelled by the end of 2027 [32] | Every proposal shows its price, and the price of doing nothing |
| One false alarm can destroy trust | IoT Analytics [4] | Public track record: confirmed, wrong part, nothing found |

### 4.4 The agents in RootTwin

| Agent | Reads | Produces | May not |
|---|---|---|---|
| **Watcher** | Every signal, minute by minute | "This one has left its own normal since 09:40" | Name a cause |
| **Diagnostician** | The drifting signals, the component library, past findings | Ranked causes, and the best next measurement | Hide its doubt |
| **Forecaster** | The trend, the planned speed | Time left: early, likely, late | Give one single date |
| **Planner** | Spares, suppliers, people, shifts, breaks, orders | Options, each simulated many times, with price and risk | Skip an option because it is expensive |
| **Guard** | The plan and the rules | Accepted, or refused with the reason | Be switched off |
| **Human** | One page | Yes, no or change, with a reason | |
| **Learner** | What the technician found | Corrected odds, updated track record | Forget a mistake |

**Autonomy ladder.** 0 watch, 1 advise, 2 prepare (reserve the spare, draft the work order), 3 act on what can be undone
(slow a machine down inside its limits). Lockout, restart and safety limits are never on the ladder.

**Is it agentic?** Yes: a goal (least total cost at an accepted risk), its own choice of what to measure next, tools, a plan,
a check and a memory. The decision logic is deterministic and testable. A language model is optional and only explains.

### 4.5 The rules that apply in Europe

The Machinery Regulation (EU) 2023/1230 applies from 20 January 2027. Safety components that learn on their own need an
external assessment [33]. The high-risk duties of the AI Act were moved to 2 December 2027, and to 2 August 2028 for AI
inside products [34]. RootTwin stays outside the safety chain on purpose: it advises, and the safety PLC keeps the last word.
A real product would need legal advice on this point.

## 5. New ideas for RootTwin

Agents that write work orders are no longer new: IBM, Siemens, SAP, Bosch and Augury announced some in 2025 and 2026
[4]. These seven ideas go further. The page **Control room** (`?ops`) implements them. Limits are listed in
[PROTOTYPE_LIMITS.md](PROTOTYPE_LIMITS.md).

| # | Idea | What the user sees | Why it is different |
|---|---|---|---|
| 1 | **Time machine for a part** | A slider moves the bearing into its future: the damage grows, and marks show when the agents saw it, when a person would hear it, when it stops | Answers the jury's question in one gesture |
| 2 | **Cost of waiting** | A curve: what it costs to act now, at the break, tonight, or never | Most tools show a health score. Managers decide with money |
| 3 | **Blast radius** | Minutes until each station starves and each order is late if this part breaks | From one component to the customer |
| 4 | **The one question** | The agents ask the technician for the single measurement that would change the decision, and say what it is worth | The human is the best sensor. Based on value-of-information methods [35] |
| 5 | **Proven before proposed** | Each option is run in many simulated futures of the twin, then checked by a separate Guard | Recent research validates agents with a twin [36]. We found no product that shows it |
| 6 | **Earned autonomy** | A track record per failure type decides what the agents may do alone | The step that is "most often missing" is validate and learn [4] |
| 7 | **Useful on day one** | Physics of standard components, and a virtual sensor when a real one is missing | Based on Ford and BMW: no new hardware needed [25][26]. See [ADAPTABILITY_ARCHITECTURE.md](ADAPTABILITY_ARCHITECTURE.md) |

## 6. What our own simulation says

Everything in 6.1 to 6.3 is **[S]**: our own simulator, invented prices. It shows that the method works and where it does not. It does not promise savings in a
real plant. GitHub calculates it again after every change of the agents ([numbers.yml](../.github/workflows/numbers.yml)).

### 6.1 Who notices first?

Every part of our three demo plants fails in every way of the library, nobody repairs it, and we note when each one notices: 261 simulated faults.
0 % is the first damage, 100 % is the stop.

| Who | Notices after (median) | Never before the stop |
|---|---|---|
| **Agents** | **8 %** of the way | 15 of 261 |
| Usual alarm limit | 89 % | 87 of 261 |
| Person standing beside the machine all day | 82 % | |
| Person on rounds, twice a shift | 94 % | 59 of 261 |

All 15 faults that the agents missed were on parts without any signal nearby. No agent replaces a missing sensor. In a plant with a bit of everything
(noise that remembers, lost readings, products, a warm afternoon, wear that keeps to no law) the agents notice after 71 % of the way, a limit after 95 %.

### 6.2 What does it change, in squeezed time?

120 stretches of three days with random trouble (207 worn parts, lying sensors, late suppliers, sick colleagues), the same for all three crews. Weeks are squeezed into
hours here: two rounds a shift stand for one look at every part every four days. "Good crew" means fast repairs, express spares when they pay, planned stops when
the damage allows it.

| | Good crew | Good crew with alarm limits | Good crew with agents |
|---|---|---|---|
| Breakdowns, of 207 worn parts | 154 | 144 | **21** |
| The same in a plant with a bit of everything | 166 | 164 | **65** |
| Unplanned stop per three days | 306 min | 247 min | **66 min** |
| Orders late per three days | 251 min | 188 min | **65 min** |
| Healthy parts swapped by mistake | 0 | 0 | 7 |
| Checks by hand, all stretches together | rounds only | 346 | 536 |

| Cost of trouble per three days, invented prices | Good crew | With limits | With agents |
|---|---|---|---|
| Demo line (car parts) | €89,000 | €60,700 | **€14,300** |
| Bottling plant | €31,000 | €25,200 | **€10,800** |
| City pumping station | €15,100 | €14,100 | **€10,200** |

**A plant that the agents had never met.** The three plants above are the ones beside which the agents were built, so they could simply suit them. The fourth example,
medicine caps from an injection moulding machine, came when the agents were finished: eight kinds of parts that none of the others has, and nobody in the hall at night.
Nothing in the agents was changed for it. Of 70 worn parts 55 broke with a good crew, 56 with alarm limits and **6** with agents, with a bit of everything 54, 55 and **25**.
A three-day stretch cost €14,200, €12,300 and **€4,100**.

### 6.3 The honest question: does a good crew need them, when nothing is squeezed?

Bearings last 30 to 46 days here, 207 worn parts in 120 stretches of 72 days. Now it depends on one thing: how often somebody looks at every single part.

| Who watches | Breakdowns of 207: somebody always hears the last day / nobody does | In a plant with a bit of everything |
|---|---|---|
| A look at every part every day | 0 / 0 | 9 / 14 |
| Every week | 11 / 91 | 53 / 147 |
| Every four weeks | 19 / 168 | 58 / 176 |
| Alarm limits and a look every week | 2 / 26 | 15 / 31 |
| **Agents and a look every week** | **0 / 3** | **3 / 4** |

| Cost of trouble per 72 days, invented prices | A look every day | Limits and a look every week | Agents and a look every week |
|---|---|---|---|
| Demo line (car parts) | €33,200 | €23,900 | **€3,000** |
| Bottling plant | €4,600 | €5,800 | **€2,300** |
| City pumping station | €6,900 | €6,800 | **€4,000** |

**How to read this honestly:**

- **The jury is right about a technician who looks at everything every day.** Against that crew the agents prevent no breakdown more. They still save money, because
  a part is swapped in a break at the first damage, and not when it is loud enough to hear and has made scrap for days.
- Our lines have 16 to 22 parts. A plant has thousands, and nobody looks at all of them every day. That gap is what the agents fill: a look every five minutes, and
  2.3 visits of a person per line in 72 days.
- The agents need the crew, not less of it: 536 checks by hand in 6.2. They ask because one measurement is cheaper than one wrong stop.
- They help least in the pumping station: few sensors, two technicians, nobody at night, spares that take days.
- 7 healthy parts were swapped. Agents make mistakes, so their track record is on the screen.

### 6.4 Three checks on measured data **[M]**

- **Bearing formula.** From the size of a bearing and the speed of its shaft alone, RootTwin works out how often per second a damaged
  race is hit. On really damaged bearings of a test rig [8] the measured peak lies within 0.7 % of that number, and it is the highest
  line of the spectrum. This is why the same library fits any machine.
- **Watcher.** The same agent, untouched, read the signals of a real milling machine whose tool wears [38]. In the long test it
  noticed the wear in run 3, the tool was worn out in run 11. In the short test with steel it noticed in run 2 (edge worn by 0.16 mm), the
  same run in which an ordinary limit was passed; the tool was worn out in run 4.
- **Ear.** The code behind the listening page heard three damaged bearings of the same test rig [8] 3.9 seconds after the good one was replaced by them.

## 7. What we must not claim

- No savings percentage for a real plant. We have no plant data. Sections 6.1 to 6.3 are a simulation.
- Not "the first agentic maintenance tool". Large vendors have some.
- Not "replaces technicians". The law and the benchmarks both say the opposite.
- Not "certified", "ISO compliant" or "AI Act compliant".
- The timing of a failure in the game is compressed: hours stand for weeks. Section 6.3 is not compressed: quote it when somebody asks about real life.

## 8. What we could not check

- The McKinsey article on false alarms and Capgemini's annual report were not readable from here. We quote only what the
  search results show.
- The final NTSB and NESO reports were read through the press and a union statement, not in full.
- The shares of motor failures due to bearings (41 to 51 %, depending on the study) come from secondary sources [37].
- We found no independent study that measures an agentic maintenance system in production.

## Sources

Read on 26 December 2026.

1. Siemens, *The True Cost of Downtime 2024*, 181 interviews, 2019-2023. [PDF](https://assets.new.siemens.com/siemens/assets/api/uuid:1b43afb5-2d07-47f7-9eb7-893fe7d0bc59/TCOD-2024_original.pdf)
2. NIST, *Economics of Manufacturing Machinery Maintenance*, AMS 100-34, 2020. [PDF](https://nvlpubs.nist.gov/nistpubs/ams/NIST.AMS.100-34.pdf)
3. MaintainX, *State of Industrial Maintenance 2026*, 2,234 leaders in the US and Canada. [Release](https://www.getmaintainx.com/newsroom/ai-goes-mainstream-on-the-factory-floor-maintainx-report-finds), [figures](https://www.getmaintainx.com/state-of-industrial-maintenance-report)
4. IoT Analytics, *Who will close the loop from alert to repair?*, 18 November 2026. [Article](https://iot-analytics.com/as-ai-accelerates-the-20b-smart-maintenance-market-who-will-close-the-loop-from-alert-to-repair/)
5. NTSB, *Failed wheel bearing caused Norfolk Southern train derailment*, 25 June 2024. [Release](https://www.ntsb.gov/news/press-releases/Pages/NR20240625.aspx)
6. CBS News on the NTSB preliminary report, 23 February 2023 (readings and the 200 °F limit). [Article](https://www.cbsnews.com/news/ohio-train-derailment-ntsb-report-wheel-bearing-final-stage-overheat-failure/)
7. Norfolk Southern, Form 10-K for 2024. [SEC](https://www.sec.gov/Archives/edgar/data/702165/000070216525000008/nsc-20241231.htm)
8. Case Western Reserve University, Bearing Data Center: files IR007_0 and OR007@6_0, drive end, 12 kHz. [Page](https://engineering.case.edu/bearingdatacenter)
9. Prospect, on the final NESO report about North Hyde, 2 July 2025. [Article](https://prospect.org.uk/news/north-hyde-report-underlines-urgency-of-ensuring-resiliency-of-infrastructure-and-the-workforce), [NESO report](https://www.neso.energy/news/final-report-review-north-hyde-substation-outage)
10. LBC and press reports on the Heathrow closure, 21 March 2025. [Article](https://www.lbc.co.uk/article/heathrow-airport-fire-travel-flight-tracker-delays-diversions-5Hjd2hY_2/)
11. Supply Chain Dive, *Novelis restarts Oswego hot mill*, 10 June 2026. [Article](https://www.supplychaindive.com/news/novelis-restarts-oswego-hot-mill-months-after-fires/820988/)
12. S&P Global on the Oswego plant, 21 November 2025. [Article](https://www.spglobal.com/commodity-insights/en/news-research/latest-news/metals/112125-major-novelis-aluminum-plant-in-new-york-experiences-second-fire-in-two-months)
13. OSHA, 29 CFR 1910.147 (c)(8), (d)(6), (e)(3). [Text](https://www.osha.gov/laws-regs/regulations/standardnumber/1910/1910.147)
14. OSHA, fact sheet 3529 on lockout/tagout. [PDF](https://www.osha.gov/sites/default/files/publications/OSHAFS3529.pdf)
15. BMW Group, press release on the Regensburg body shop, 28 March 2025. [Release](https://www.press.bmwgroup.com/global/article/detail/T0448612EN)
16. BMW Group Plant Regensburg, plant page. [Page](https://www.bmwgroup-werke.com/regensburg/en.html)
17. ISA, *ISA-95 series of standards*. [Page](https://www.isa.org/isa-95-series-of-standards)
18. D. Palmer, *Making sense of wrench time totals*. [Article](https://www.reliableplant.com/Articles/Print/5200?id=5200)
19. France Travail, survey BMO 2026, open data shown by travail-industrie.com. [Page](https://travail-industrie.com/emploi/metiers-en-tension/techniciens-et-agents-de-maitrise-en-maintenance-generale-et-mecanique-industrielle)
20. F. Nowlan and H. Heap, *Reliability-Centered Maintenance*, 1978. [PDF](https://apps.dtic.mil/sti/pdfs/ADA066579.pdf)
21. ABB, *Value of Reliability* survey, 2023. [Release](https://new.abb.com/news/detail/107660/abb-survey-reveals-unplanned-downtime-costs-125000-per-hour)
22. Insurance Journal and The Register on the Renesas fire, March and April 2021. [First](https://www.insurancejournal.com/news/international/2021/03/22/606439.htm), [second](https://www.theregister.com/2021/04/19/renesas_full_production_next_month/)
23. BleepingComputer, *Toyota says filled disk storage halted factories*, September 2023. [Article](https://www.bleepingcomputer.com/news/security/toyota-says-filled-disk-storage-halted-japan-based-factories/amp/)
24. Automation World, *Colgate-Palmolive focuses on machine health*, 7 July 2021. [Article](https://www.automationworld.com/process/plant-maintenance/article/21549899/colgate-palmolive-focuses-on-machine-health-to-improve-supply-chain-operations)
25. BMW Group, *Smart maintenance using artificial intelligence*, 27 November 2023. [Release](https://www.press.bmwgroup.com/global/article/detail/T0438145EN/smart-maintenance-using-artificial-intelligence)
26. E. Garcia et al., *Miniterm, a novel virtual sensor*, Sensors 2022, 22, 6222. [Paper](https://www.mdpi.com/1424-8220/22/16/6222)
27. Siemens, *BlueScope saves about 2,000 hours of downtime*, 4 September 2025. [Article](https://www.siemens.com/en-gb/company/insights/bluescope-predictive-maintenance)
28. Augury, quoting the Wall Street Journal on PepsiCo Labs. [Article](https://www.augury.com/blog/wall-street-journal-describes-augurys-positive-impact-on-supply-chain/)
29. McKinsey, *Establishing the right analytics-based maintenance strategy*. [Article](https://www.mckinsey.com/capabilities/operations/our-insights/establishing-the-right-analytics-based-maintenance-strategy)
30. IBM Research, *AssetOpsBench*, arXiv 2506.03828 v3, April 2026. [Paper](https://arxiv.org/html/2506.03828v3)
31. Capgemini Research Institute, *Rise of agentic AI*, July 2025. [Page](https://www.capgemini.com/insights/research-library/ai-agents/)
32. Gartner, press release, 25 June 2025. [Release](https://www.gartner.com/en/newsroom/press-releases/2025-06-25-gartner-predicts-over-40-percent-of-agentic-ai-projects-will-be-canceled-by-end-of-2027)
33. Baker McKenzie, *Machinery Regulation*, November 2025. [Page](https://www.bakermckenzie.com/en/insights/machinery-regulation)
34. White & Case, *EU AI Omnibus enters into force*, July 2026. [Article](https://www.whitecase.com/insight-alert/eu-ai-omnibus-enters-force-amending-ai-act)
35. C. Andriotis et al., *Value of structural health information*, arXiv 1912.12534. [Paper](https://arxiv.org/pdf/1912.12534)
36. J. Gill et al., *LLM agents and digital twins for fault handling in process plants*, arXiv 2505.02076. [Paper](https://arxiv.org/html/2505.02076v1)
37. ReliaMag, *Electric motor failure statistics* (review of the EPRI and IEEE studies). [Article](https://reliamag.com/topics/guides/electric-motor-failure-statistics)
38. A. Agogino and K. Goebel, *Milling Data Set*, BEST Lab, University of California, Berkeley, hosted by NASA. [Page](https://data.nasa.gov/dataset/milling-wear)
