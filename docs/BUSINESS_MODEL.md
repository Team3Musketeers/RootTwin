# RootTwin: business model

Updated on 30 December 2026. **Prices here are hypotheses.** They sit between public prices of other products (section 4) and no customer has
seen them. A pilot has to confirm them. Say so before the jury asks.

| Tag | Meaning |
|---|---|
| **[P]** | Public price or fact, with its source |
| **[S]** | Result of our own simulation, invented prices |
| **[H]** | Our hypothesis, to be tested with a customer |

## 1. Who has the problem

**Plants with one to ten lines, a small maintenance team and nobody who analyses data.** [H] A bearing costs a hundred euros, the stop it causes costs a day of
orders. They have signals in the controller, spare parts in a list and people on a shift plan. Nobody has the time to bring the three together at 3 a.m.

Large groups already have platforms and teams for this. We do not start there.

Who decides: the maintenance manager wants it, the plant manager pays, the IT and safety people can stop it. So the product reads only, runs on a computer inside the
plant, and stays outside the safety chain ([limits](PROTOTYPE_LIMITS.md)).

## 2. What they buy

Not another dashboard. **One decision at a time, ready to approve:** which part, how long it still holds, who swaps it, when, what it costs, and what it costs to do nothing.

| Offer | For whom | What they get | Price [H] |
|---|---|---|---|
| **Pilot** | A plant that wants proof | One line, six weeks, reading only (section 5) | **€9,900** once |
| **Line** | The same plant afterwards | Agents day and night, plans to approve, work orders to their own system, updates | **€450 per line and month**, up to ten machines |
| **Training** | Schools, training centres, new technicians | The 3D factory and the control room with faults to find, lockout to practise, and the same shift against the agents | **€120 per seat and year** |

We start with the pilot. Training needs no connection to a machine, so it can earn first.

## 3. When does it pay?

€450 a month are **€5,400 a year**. It is paid back when the agents prevent this much stopped time in a year:

| One hour of stop costs the plant | Stop to prevent per year |
|---|---|
| €300 | 18 hours |
| €1,000 | 5 hours 24 minutes |
| €5,000 | 65 minutes |
| €36,000 (consumer goods, large plant, Siemens 2024 [1]) | 9 minutes |

An average stop lasts 81 minutes [1]. From about €4,000 an hour **one prevented stop pays for the year**. Below €300 an hour we are too expensive, and we should
say so. The number that counts is the customer's own: [the interview guide](FIELD_KIT.md) shows how to ask for it.

### What the simulation says about the gain [S]

| 207 worn parts, 120 stretches of three days | Good crew | with alarm limits | with agents |
|---|---|---|---|
| Breakdowns | 154 | 144 | **21** |
| Breakdowns in a plant with a bit of everything | 166 | 164 | **65** |
| Unplanned stop per three days | 306 min | 247 min | **66 min** |

This is a comparison in our own simulator, with weeks squeezed into hours. **It is not a promise of savings.** The jury's objection belongs next to it: whoever really
looks at every part every day misses next to nothing ([limits, 4.2](PROTOTYPE_LIMITS.md)). The agents are worth their price where nobody can do that.

## 4. Why these prices: what others publish [P]

Checked on 30 December 2026.

| Product | Public price | What it covers |
|---|---|---|
| Amazon Monitron [2] | $50 per sensor and year, five sensors $575 | Sensor and alert. Closed to new customers since 31 October 2024 [3] |
| ifm, monitoring by subscription [4] | $20 to $75 per measuring point and month (Australian page) | Values and limits |
| IoTFlows SenseAI [5] | $714 to $1,428 per device and year, device $149 | Machine status, stops, vibration trend, alerts, work orders |
| MaintainX [6] | $20 to $75 per user and month | Work orders, no diagnosis from signals |
| TRACTIAN [7] | On request, per monitored machine | Sensors, diagnosis, work orders |
| Factory I/O [8] | €40 to €278 per licence and year | 3D factory for training, no maintenance agents |

Ten machines cost $7,140 to $14,280 a year at IoTFlows. Four Monitron sensors on each of ten machines cost $2,000 a year, after $4,600 for the sensors. Our €5,400 lie in between, and
the plant uses the signals it already has. A training seat at €120 lies inside the range of Factory I/O.

Amazon has also ended Lookout for Equipment, its service that found anomalies in machine data, on 7 October 2026 [9]. Its customers need something else now.

### What is different about us

- **From signal to plan.** Sensor makers stop at the alert, maintenance systems start at the work order. We work in the gap.
- **It starts with a list of tags.** Standard parts carry their own physics, so the first day does not need a year of failures.
- **It shows its mistakes.** Track record on the screen, a Guard that can refuse, a person who approves.
- **Open doors:** OPC UA, MQTT, Excel, and work orders to systems the plant already has. All tried with our own stand-ins only.

What others have and we do not: customers, years of measured failures, their own sensors, certificates.

## 5. The pilot: six weeks, and it may fail

| Week | What happens | What the plant gives |
|---|---|---|
| 1 | Read-only connection to one line. Tag list, spare list, shift plan | One contact in IT, one in maintenance |
| 2 | The agents learn what is normal here | Nothing |
| 3 to 6 | The agents run **silently beside the crew**. Each notice is written down with its time. Nobody acts on it without a check by hand | Five minutes a day |
| End | We lay our list beside the maintenance log | One meeting |

**It has worked if** the agents named a real defect before the crew noticed it, and called for a check without need less than once a week. **If neither happens we say so,
and there is no subscription.** Six weeks can pass without a single defect on a healthy line. Then the pilot has only measured false alarms, and that has to be in the contract.

## 6. What it costs us [H]

| | Estimate |
|---|---|
| Pilot | About 20 days of work. At €450 a day that is €9,000: the pilot pays for itself and earns nothing |
| Line, running | A small computer in the plant. The agents need no cloud and no language model |
| Language model, if the plant wants one | Roughly two to three cents per question, estimated from the length of the texts. Switched off by default |
| Support | The open question. More than half a day per line and month makes €450 too little |

## 7. Who sells it

An integrator is already in the plant, has its trust and knows its controllers. **For a company like Capgemini RootTwin would be a reason to talk:** the pilot is small, and connection,
security, SAP and training follow from it. [H] Without such a partner we begin with training centres, where no machine has to be connected.

## 8. What has to be true

1. A maintenance manager says "I would have wanted to know that" about a real notice. **Not tested.**
2. Reading from a real controller takes days, not months. **Tested with a simulated controller only.**
3. Plants pay per line rather than per sensor. **Nobody asked yet.**

The next step is the same for all three: one line, one crew, six weeks.

## 9. In one breath, for the pitch

> "A pilot is one line and six weeks, reading only. After that €450 a month per line: our hypothesis, between what sensor makers and software makers charge. If an hour of
> stop costs you €4,000, one prevented stop pays for the year. And if the pilot finds nothing, you pay no subscription."

## Sources

1. Siemens, *The True Cost of Downtime 2024*. Figures and page numbers in [RESEARCH_AND_VALUE_BRIEF.md](RESEARCH_AND_VALUE_BRIEF.md), section 3
2. Amazon, [Monitron pricing](https://aws.amazon.com/monitron/pricing/), US East
3. Amazon, [Maintain access and consider alternatives for Amazon Monitron](https://aws.amazon.com/blogs/machine-learning/maintain-access-and-consider-alternatives-for-amazon-monitron)
4. ifm, [Condition monitoring by subscription](https://www.ifm.com/au/en/au/actions/sentinel-simple-condition-monitoring)
5. IoTFlows, [SenseAi](https://iotflows.com/products/senseai/specs)
6. MaintainX, [Pricing](https://www.getmaintainx.com/pricing)
7. TRACTIAN, [How much does condition monitoring cost?](https://tractian.com/en/blog/condition-monitoring-sensor-cost)
8. Real Games, [Factory I/O](https://factoryio.com/buy), yearly licences
9. Amazon, [Preserve access and explore alternatives for Amazon Lookout for Equipment](https://aws.amazon.com/blogs/machine-learning/preserve-access-and-explore-alternatives-for-amazon-lookout-for-equipment)
