# Sixty seconds for the jury

One person speaks, one clicks. Page: `?ops`, scenario **The quiet bearing**, setting chosen before (Eco or Auto), charger plugged in.
The story is the same every time: same random numbers, same prices. *Next event* is always one step, and it stops before a question
that waits for an answer. Plan B: `?ops=show` plays the same story by itself.

## Français (60 secondes)

| Temps | Clic | Texte |
|---|---|---|
| 0 s | *Start the shift*, puis *Next event* : une alerte sur la presse | « Vous nous avez dit : un technicien voit la panne et la répare. **C'est vrai. Mais à ce moment-là, la ligne est déjà arrêtée.** |
| 10 s | *Next event* : le roulement s'ouvre | La presse tourne encore. Aucune alarme. Mais nos agents ont vu un roulement quitter **sa propre normale**. Et ils nomment la pièce. |
| 20 s | *Go as Amal* (le plan arrive tout seul) | Un seul signal peut mentir. Alors ils posent **une seule question** au technicien : une mesure, machine en marche. C'est confirmé. |
| 30 s | Tirer le curseur du temps vers la droite | Regardez l'avenir de cette pièce. Ici les agents l'ont vue. Là, un technicien l'entendrait. **Et là, tout s'arrête.** |
| 40 s | Montrer la liste des plans | 168 futurs calculés. Dans cette simulation, ne rien faire coûte 40 000 euros. Demain, au changement d'équipe : 150. Et c'est un humain qui dit oui. |
| 50 s | *Approve this plan* | Le technicien garde ses mains, son jugement et son cadenas. **L'agent lui donne du temps.** |
| 56 s | *Connect a plant → Dairy* | Et votre usine ? Donnez-nous la liste de vos capteurs. La voilà. » |

## English (60 seconds)

| Time | Click | Words |
|---|---|---|
| 0 s | *Start the shift*, then *Next event*: a note on the press | "You told us: a technician sees the failure and fixes it. **True. But by then the line has already stopped.** |
| 10 s | *Next event*: the bearing opens | The press is still running. No alarm. But our agents saw one bearing leave **its own normal**. And they name the part. |
| 20 s | *Go as Amal* (the plan comes by itself) | One signal can lie. So they ask the technician **one question**: a single measurement, machine running. Confirmed. |
| 30 s | Drag the time slider to the right | Look into the future of this part. Here the agents saw it. Here a technician would hear it. **And here everything stops.** |
| 40 s | Point at the list of plans | 168 futures tried. In this simulation, doing nothing costs 40,000 euros. Tomorrow at the changeover: 150. And it is a human who says yes. |
| 50 s | *Approve this plan* | The technician keeps the hands, the judgement and the lock. **The agent gives them time.** |
| 56 s | *Connect a plant → Dairy* | And your plant? Give us your list of sensors. Here it is." |

Keep the words "in this simulation": the prices are invented, and the jury respects who says so first.

## If they ask

| Question | Answer in one breath | Show |
|---|---|---|
| **Is it only talk?** | "Same shift, same faults, same crew. Without agents one breakdown and €48,900. With agents none and €160. Simulated, and you can play against it." | Report at the end of the shift |
| **Why not just a dashboard?** | "58 % of maintenance teams already use AI, 79 % have as much downtime as before. A dashboard shows a value. Nobody orders the spare." | [Brief](RESEARCH_AND_VALUE_BRIEF.md), section 1 |
| **Will it replace technicians?** | "It needs them more: 503 checks by hand in our test. And only the person who does the work may lock a machine out." | Technician desk |
| **What if the AI is wrong?** | "It was: six healthy parts in 120 tests. So a separate Guard checks each plan, a human approves, and the track record is on the screen. Trust is earned." | Manager desk: *What the agents may do alone* |
| **Is it real AI?** | "Statistics that notice, Bayes that names the cause, simulation that plans, an agent that says no. We chose methods we can test. A language model may explain, it does not decide." | *Everything the agents said* |
| **Does it work on real data?** | "Two checks. On really damaged bearings our formula is within 0.7 %. On a real milling tool the watcher warned six runs before the end. On a second, faster one it came too late. A plant is the next step." | Lab: *Checked on real damaged bearings*. Connect: *Real recordings* |
| **Our plant is different.** | "The machine is, its parts are not. Twenty parts, twenty-nine ways to fail. Your tag list is enough to start." | Connect: *Press shop*, in German |
| **We have no sensors.** | "Your controller already measures the cycle time. Ford gained 15 % technical availability with that alone, by its own account." | Connect: *Next sensor worth its price* |
| **What is missing for a product?** | "Live data into the agents, an interface to your ERP, security, and a pilot. We wrote it down." | [Limits](PROTOTYPE_LIMITS.md) |

## Before you go on stage

- [ ] Open `?ops` once and click *Start the shift* and *Next event*: everything is loaded then.
- [ ] Graphics setting chosen. Window full screen (F11). Notifications off.
- [ ] `?ops=show` open in a second tab as plan B. A hidden tab costs nothing.
- [ ] No internet needed: started from `Start-Control-Room.cmd`, everything is local.
