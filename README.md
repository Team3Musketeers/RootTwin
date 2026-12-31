# RootTwin: agents that prevent the breakdown, people who decide

Capgemini Techathon 2026, final · Team3Musketeers, three people

[Slides](presentation/RootTwin_presentation.pptx) · [film, a minute and a half](presentation/video/RootTwin_demo.mp4) · [try it online](https://team3musketeers.github.io/RootTwin/?ops) ·
[en français](https://team3musketeers.github.io/RootTwin/?ops&lang=fr)

## The answer to the jury: the Control room

*"A technician can see a failed machine and fix it. So what is the agentic AI for?"* It works **before** the failure. Agents notice that a part
leaves its own normal, name it, ask the technician for one measurement, try every plan in the digital twin and bring one with its price to a human.

**Online, nothing to install: <https://team3musketeers.github.io/RootTwin/?ops>**

| Page | What it shows |
|---|---|
| `?ops` **Control room** | A shift to play as plant manager, maintenance lead and technician, alone or with others on their phones. It opens with one story, *The quiet bearing*. Behind *More situations*: eight others in four plants, your own trouble, or a surprise. A score, and beside it the same shift without agents |
| `?ops=show` | The same story by itself, in under a minute |
| `?ops=live` **Live plant** | Not a game: the same agents listen to a controller, over OPC UA or inside the page. Break a part, they are not told |
| `?ops=listen` **Listen** | The microphone as a sensor: the watcher learns the sound of a real machine and says when it changes |
| `?ops=lab` **Component lab** | 20 standard parts, 29 ways to fail: open them, look inside, let them wear, give them the size of yours |
| `?ops=connect` **Connect a plant** | A tag list (CSV, any of three languages) becomes a running plant with 3D and agents. Stock, orders and shifts come from Excel or CSV. Or the watcher reads your recordings |

- **Start:** `Start-Control-Room.cmd`, or `npm run dev` in `frontend` and open `http://localhost:5173/?ops`. No server needed.
  `Start-Live-Plant.cmd` starts the live plant with a simulated controller that speaks OPC UA.
- **French or English:** the switch is at the top right, or add `&lang=fr` to the address.
- **For the jury:** [sixty-second script, French and English](docs/JUDGES_SCRIPT.md) · [research and value](docs/RESEARCH_AND_VALUE_BRIEF.md) ·
  [what is real and what is not](docs/PROTOTYPE_LIMITS.md) · [business model](docs/BUSINESS_MODEL.md)
- **Before any OT connection:** [IIoT/OT security architecture, deployment controls, safety gate and buyer Q&A](#iiotot-security-reference-architecture-and-pre-connection-gate). This is a target-state blueprint, not a claim of production readiness or certification.
- **Still to do by hand:** a test at a real machine and a talk with a technician, [both prepared, in French](docs/FIELD_KIT.md)
- **For the team:** [how it fits any company](docs/ADAPTABILITY_ARCHITECTURE.md) · [adding a component](docs/COMPONENT_CHECKLIST.md) ·
  [cool laptop and free hosting](docs/HOSTING_AND_PERFORMANCE.md)

In our simulation (207 worn parts, invented prices, weeks squeezed into hours): 154 breakdowns with a good crew, 144 with alarm limits, **24 with agents**. In plants that do
not keep to our library: 166, 164 and **70**. In a fourth plant that the agents had never met: 55, 56 and **5** of 70. In real time spans it depends on how often somebody looks at every single part: every day 0 of 207, every four weeks 19 to 168,
agents and a look every week **0 to 3**. On measured data of two other laboratories: the bearing formula is within 0.7 %, the watcher warned in time for one
milling tool and was no better than an ordinary limit for a second.

### Let the agents talk (optional)

*Ask the agents* works without any language model: it recognises common questions and calculates the answer. With credentials for Claude on **your own server**, people may ask
in their own words. The model picks which of the tested questions is meant and puts the answer into words. **It decides nothing and calculates nothing:** the server throws a sentence away when it
contains a number that the agents did not calculate, and the calculated answer always stays below it.

```powershell
ant auth login   # or set ANTHROPIC_API_KEY, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart
$env:ANTHROPIC_PROFILE = "default"   # only after ant auth login: tells RootTwin that it may use this sign-in
.\Start-Control-Room.cmd
```

- The question and the facts of the shift, first names of the crew included, go to Anthropic. With real names ask the company first. The model needs an account that allows data to be kept for 30 days.
- At most 30 requests a minute and 500 a day (`ROOTTWIN_VOICE_A_DAY`), two per question, and 12,000 characters in each. Other devices in the network get half of that. Estimated two to three cents a question.
  Where people log in to the live plant, only they may ask.
  The online version never has it.
- What the check cannot notice: a calculated number in the wrong place. That is why the calculated answer stays below.
- Code and limits: [voice.py](roottwin/voice.py), tests with a stand-in for the model: [test_voice.py](tests/test_voice.py). **The real model has not been asked yet:** try it before you show it.

How it is built: `config/plants/*.json` (one file per plant) → `frontend/src/ops` (`world.ts` engine, `sensors.ts`, `agents/` watcher, diagnostician,
forecaster, planner, guard, ledger, `library.ts` components, `live/` the night watch, `scene/` 3D, `ui/` pages) and on the server `roottwin/live.py` (night watch, login, journal),
`roottwin/enterprise/` (OPC UA, encryption, simulated controller, outbox for work orders).

## Run the two final demos

Clone this repository or update your local main branch. For a new laptop, install **64-bit Python 3.11** and **Node.js 22 or 24 with npm**. Start from the repository root with internet access once for package installation. All 200 simulated shifts, the robot and CNC models and the lighting are in Git.

- **Windows** — double-click `Start-Last-Warning.cmd`. Use `Start-Final.cmd` for One Fault, Two Futures, `Start-Control-Room.cmd` for the Control room.
- **macOS or Linux** — run `python3.11 demo.py` or `python3.11 demo.py --futures`. Linux also needs the matching venv package.
- **Preflight** — run `py -3.11 demo.py --check` on Windows or `python3.11 demo.py --check` elsewhere. This installs the demo packages, builds the interface and exercises all shifts and three incidents.

After updating an existing checkout, restart the launcher to rebuild. In **The Last Warning**, choose **Aisle** for the factory floor or **Line view** for all six stations. Open **CNC lab** before starting a shift to compare the recorded steel and cast iron runs. The 3D views require a WebGL 2 browser with hardware acceleration. All new models, textures and CNC readings are included. See [the factory and CNC guide](docs/FACTORY.md) for controls and sources.

Keep the terminal open. The [replay](http://127.0.0.1:8026/?warning) and [dispatch demo](http://127.0.0.1:8026/?demo) share one local server when started with Last Warning. Both can run offline after setup. See [the rehearsal guide](docs/LAST_WARNING.md) for test cases, limits and troubleshooting. The standalone server covers both jury demos. Use the full stack below for live MQTT, Twin and Play.

## The 3D factory of the first rounds

A simulated 6-machine production line streams sensor data over MQTT. You **run the production from a
3D factory** (orders, speed, buffers, workers, faults) while AI modules detect anomalies, find the root
cause, decide which worker repairs what (RL), and an LLM copilot explains *why* and *what to do*.

```
            ┌──────────── commands (cmd topic) ◄────────── API :8000 ◄── 3D UI (Observer / Play) · RL agent · scenarios
            ▼                                                  ▲  WebSocket /ws (snapshot ~5/s + alarms)
line engine (run_line.py) ──MQTT telemetry/event/snapshot──► Mosquitto ──► ingestor ──► TimescaleDB
 stand-in for A's SimPy                                         │
                                                                └──► live detector ──► explained alarms (event topic)
                     public datasets (AI4I, C-MAPSS, CWRU) ── loaders ──► TimescaleDB / data/processed
```

### Run the whole product

```powershell
docker compose up -d --build        # broker, DB, ingestor, API + 3D app, line, live detector
```
Open **http://localhost:8000** → **Digital twin** (3D production line) and **Play** (run one shift's maintenance
yourself, LOTO checklist included, score compared with the AI and the classic strategies on the same shift).
Swagger: http://localhost:8000/docs. If port 5433 is taken on your machine: `$env:POSTGRES_PORT=5434; docker compose up -d`.

Front-end development with hot reload: `cd frontend; npm install; npm run dev` → http://localhost:5173 (proxies the API on :8000).
Checks: `npm run typecheck` · `npm test` (vitest).

## Developing on a laptop (performance)

The 3D twin used to take a 16 GB laptop to 100 % RAM. Measured on an i7-10510U + GeForce MX250 (05/12):

| | before | after |
|---|---|---|
| JS heap 1 min after load | 3.9 GB, climbing to the 4.4 GB tab limit | ~140-210 MB, flat |
| GPU textures / geometries | +17 textures/s, never freed | flat (~110 / ~750) |
| scene triangles | 4.69 M | 1.21 M |
| per frame (all passes) | 4540 draw calls, 23.2 M triangles | ~450-730 draw calls, 0.8-1.9 M triangles |
| materials drawn | ~1090 unique | 180 shared |
| frame rate | uncapped 60 fps, also in the background | 30 at rest / 60 while the camera moves (Balanced), 8 in the background |
| Poly Haven props | 31 MB, 1k textures | 6.3 MB, 512 px textures (4x less GPU memory) |

**Second pass (25/12)**, same laptop, production build. Chrome uses the Intel GPU by default there (Auto picks Light):

| | before | after |
|---|---|---|
| Intel UHD, Light, 1366 x 768 | 22-30 fps | 45-60 fps in motion, 30 at rest |
| Intel UHD, Light, 1920 x 1080 | 16-23 fps | 28-30 fps |
| *Last Warning* page, Intel, 1920 x 1080 | 20-30 fps | 30 fps |
| MX250, Balanced, 1920 x 1080 | 48-60 fps | 60 fps |
| overview, MX250 Balanced | 711 draw calls, 19.5 ms CPU | 282 draw calls, 9 ms CPU |
| time to the first picture (Intel / MX250) | 30 s / 16 s | 7 s / 7 s |
| same with an empty shader cache (MX250) | 33 s | about 11 s |
| data loaded | 31.1 MB | 16.6 MB |

JS heap went up in exchange (154 -> 263 MB in the MX250 run): merged meshes keep a copy in memory.

- **Merged geometry** (`merge.ts`, `paint.ts`, `rig.ts`): see *How it is built*.
- **Start-up** (`startup.ts`, `weld.ts`): all shaders are built side by side behind the loading screen.
- **Light without lookups** (`light.tsx`, Eco and Light): one light probe replaces the environment lookups and the fill lamp.
- **Governor** (`perf.ts`): if Light cannot hold its frame rate, motion drops to a steady 30 fps, then the resolution drops.

**Third pass (26/12)**, load of the whole browser at rest, Intel UHD, 1920 x 1080: processor 115 % of one core -> 55 % (Auto) or 25 % (Eco),
graphics chip 76 % -> 46 % (Auto) or 11 % (Eco), and 0 % in a hidden tab. With a resting camera only the parts of the picture that changed are drawn,
pixel for pixel the same result (`scene3d/still.ts`). Tables, method and trade-offs: [docs/HOSTING_AND_PERFORMANCE.md](docs/HOSTING_AND_PERFORMANCE.md).

**What fixed it (05/12)**
- **Leaks**: drei's `MeshReflectorMaterial`, `ContactShadows` and `Line` rebuild their render targets / geometry when an
  array prop changes identity, and the first two never free the old ones. Inline `blur={[400, 120]}` and
  `scale={[80, 30]}` leaked ~20 MB of GPU memory per HUD refresh (5 Hz). The robot arms re-baked their meshes on every
  render (an unstable `useMemo` dependency). Rule: **never pass inline arrays/objects to drei components; hoist them**.
- **Render loop** (`scene3d/perf.ts`): `frameloop="never"` + our own driver: frame cap, faster only while the camera
  moves, 8 fps when the window is not focused, shadow map refreshed every n frames, sim stepped in <= 0.1 s steps.
- **Graphics settings** (View ▾ → Graphics, saved in the browser): *Eco*, *Balanced*, *Showcase*, or *Auto*, which reads the GPU (integrated /
  software → Light, entry discrete like the MX250 → Balanced, else Showcase) and steps down if the frame rate stays under 70 % of the target.

  | tier | pixel ratio | fps (rest / moving) | sun shadows | floor reflections | post (bloom, SMAA) | AO | alarm lights |
  |---|---|---|---|---|---|---|---|
  | Eco | 1 | 15 / 30, 4 when nobody is there | off (contact shadows only) | off | off | off | 0 |
  | Light (Auto on integrated chips) | 1 | 30 / 60 | off (contact shadows only) | off | off | off | 0 |
  | Balanced | 1.25 | 30 / 60 | 2048, every 2nd frame | off | on | off | 2 |
  | Showcase | 1.75 | 60 / 60 | 2048, every frame | on | on | on | 2 |

  View ▾ → *Performance stats* shows fps, CPU ms per frame, draw calls and triangles.
- **Draw calls**: parts smaller than ~1 px on screen are skipped in every pass (small-feature culling); parts in their
  normal state share one material per preset (switching only while faulted / selected / X-rayed), so three.js does not
  re-upload every uniform per draw; one pool of 2 alarm lights instead of a point light per beacon; small parts cast no
  shadow; no glass transmission pass; the canvas is memoised (the 5 Hz HUD refresh no longer reconciles the 3D tree).
- **Assets**: welded, indexed geometry everywhere; lighter tessellation for small cylinders, spheres, tori, rounded boxes,
  springs and hoses; the MiR AMR meshes simplified with meshoptimizer (18 k → 1.8 k triangles for a caster);
  `python scripts/fetch_polyhaven.py --optimize` halves the props' triangles and resizes their textures to 512 px.

**Day-to-day tips**
- Front-end work needs no Docker: `npm run dev` runs the whole simulation in the browser. Start the stack only for
  backend work, and stop it after (`docker compose stop`).
- Cap WSL 2 / Docker memory (it grows to half the RAM and keeps the page cache). In `%UserProfile%\.wslconfig`, then
  `wsl --shutdown`:

  ```ini
  [wsl2]
  memory=4GB
  processors=4
  swap=2GB

  [experimental]
  autoMemoryReclaim=gradual
  ```
- Laptops with two GPUs: Windows Settings → System → Display → Graphics → your browser → *High performance*, so WebGL
  runs on the discrete GPU (the stats tooltip shows which one is used).
- Keep one browser with the twin open; each tab is a full WebGL context.

## 3D production-line digital twin (front-end, 27/11)

A full Industry 4.0 hall: dark reflective epoxy floor (procedural wear and tyre scuffs, yellow walkways, hazard-striped
keep-out zones, AGV guide path), open-top steel columns (no roof trusses, so the camera is never blocked), LED
high-bays, cable trays, catwalk with stairs, high-bay racks, safety fencing, and **8 machine types / 11 machines** working
as one synchronised line:

| # | Machine | Moving parts & kinematics | Backend link |
|---|---|---|---|
| 1 | Raw material high-bay rack & **pallet dispenser** | lift plate, pneumatic pusher, magazine | — |
| 2 | **AGV / AMR fleet** (×3) | drive wheels, lifting deck; loop path, keeps distance, delivers raw carriers, picks full pallets, stores them in the rack | — |
| 3 | **Infeed vision & laser portal** | reject diverter flap, light curtain | M1 |
| 4 | **CNC machining centre** | sliding door, Z head on ball screw, spindle (rpm), tool carousel, rotary table | M2 |
| 5 | **Gearbox drive & hydraulic press** | motor → coupling → 2-stage gear train at true ratios (z16/32/40), ram stroke | M3 |
| 6 | **Dual-robot welding cell** | two 6-axis arms (J1–J6) driven by inverse kinematics along the seam, clamps, arc light | M4 |
| 7 | **Palletizing robot & outfeed** | heavy 6-axis arm with vacuum gripper, IK pick & place, 3 × 3 pallet pattern | M5 |
| 8 | **PLC & electrical cabinet bank** | doors, PLC rack, I/O, inverters, breakers, 24 V PSU, roof fans | — |
| + | Main-line conveyors (5 drives) | accumulating belts, rollers, per-segment drive & tension sensor | M6 |

**What you can do**
- **4 levels of detail**: factory overview → zone presets → *Isolate machine* (others ghosted, hall hidden) → *Exploded view (vue éclatée)*.
- **Exploded view**: every part has a part number, category, material, description, maintenance notes, `explodeVector`,
  `explodeOrder` (outer housings first, shafts and bearings last) and assembly axis. Slider 0–100 %, quick 0/50/100 %,
  *animate assembly sequence*, dashed axis guide lines, floating callouts, BOM table.
- **Faults**: red pulsing beacon on the machine in the factory view, the exact faulty component turns red, faults bubble
  up the hierarchy tree; **Locate & auto-explode** (button, top banner or `F`) flies to the machine, isolates it, explodes
  it and frames the red internal part (e.g. *Gearbox input bearing*). Diagnostics: active faults (ID, machine, component,
  code, severity, time, Locate / Acknowledge / Clear), fault simulator for every component listed per machine, event log.
- **Controls** (context aware): whole line (Start, Pause, E-stop / Reset, Step, Reset; master speed 0–150 %, belt speed,
  AGV fleet speed, spawn interval, lighting, X-ray opacity; scenario presets) or one machine (Run, Hold, Stop, Home axes,
  Step cycle, Isolate, Exploded; J1–J6 + gripper/tool speed/power for robots, rpm/force/pressure/temperature for CNC
  and press, speed/current/load/voltage for conveyors and AGVs). Sliders and exact numeric inputs are two-way synced.
- **Component card**: what the part does, live telemetry (e.g. bearing temperature and vibration rise under a fault),
  maintenance notes, and **Ask the maintenance copilot** (backend RAG over the repair manuals).
- **KPIs**: line status pill (Running / Warning / Fault-Stopped / E-stop), OEE = A × P × Q, parts/h, good parts, pallets.
- **Live backend**: when the API is reachable, a backend machine that goes down or an AI alarm becomes a fault on the
  mapped component; injecting / clearing a fault in the twin is mirrored on the line (`/command`).
- Keyboard: `1`/`2`/`3` orbit / follow / first person · `P` worker mode (then WASD, `E` open, `C` take control) · `Space` run/pause · `E` exploded · `X` X-ray · `I` isolate · `F` locate fault · `R` reset camera · `Esc` back.

**CAD-grade visual layer (27/11, v3)** - no box placeholders any more:
- **Geometry kernel** (`scene3d/cad.ts`): rounded/filleted housings, true **involute helical gears**, finned motors with fan
  cover and terminal box, **tapered roller bearings**, bolt circles, corrugated hoses and cables (`TubeGeometry`), helical
  springs/chains, T-slot aluminium profiles, extruded outlines with bevels, lathe (revolved) parts; merged and cached.
- **PBR material library** (`scene3d/materials.ts`, 31 presets on `MeshPhysicalMaterial`): robot orange/yellow paint with
  clear-coat, brushed aluminium, chrome, cast iron, copper, rubber, reflective glass (no transmission: it costs a second
  scene render every frame), smoked polycarbonate,
  perforated sheet, chevron belt (texture scrolls with belt speed), emissive LEDs, laser beams, HMI screens.
- **Machines**: 6-axis robots with cast base, harmonic reducers, servo motors, counterbalance and dress pack; CNC with glass
  sliding door, ball screws, finned spindle, 16-tool ATC, T-slot table, vise, coolant nozzles, chip auger; gearbox press
  with ribbed housing, sight glass, breather, jaw coupling, helical gear train, chrome rod; T-slot conveyors with drive
  drums, worm reducers, guards, photo-eyes and laser beams; vision portal with camera, ring light, laser line profiler,
  light curtains, reject pusher; AMRs with LiDAR windows and LED strips; Euro pallets and machined workpiece blanks.
  Every machine has **15-42 parts** (checked by a test: ≥ 15 parts, < 60 % primitives, an X-ray housing).
- **X-ray / cutaway** (`X` or button): every part flagged `housing` turns to blue glass so the internals stay visible
  while the machine runs; combines with isolate and exploded view.
- **Faulty part = vivid crimson emissive** (> 1, picked up by bloom); when a part is selected, the other parts of the
  machine are ghosted *and desaturated* so only the faulty / selected part carries colour. Engineering card: part number,
  material, tolerance, health %, live telemetry (backend when connected), maintenance notes, copilot.
- **Rendering**: HDRI + 4 Lightformer softboxes (highlight streaks on paint and chrome), contact shadows, a sun shadow
  frustum that follows the camera target (texel-snapped, ~1 cm shadow texels in close-ups), post-processing chain
  **N8AO (ambient occlusion, High) → Bloom (threshold 1: only LEDs, lasers, arcs and faults glow) → Khronos PBR Neutral
  tone mapping (keeps safety and status colours true) → SMAA**. Cost follows the **Graphics** setting (View menu), see
  [Developing on a laptop](#developing-on-a-laptop-performance).

**Play as a factory worker - multiplayer (28/11, v4)**. Design notes: [docs/MECHANICAL_RESEARCH.md](docs/MECHANICAL_RESEARCH.md)
(how the machines are built, how they fail, IEC 60204-1 / ISO 13850 operator panels, LOTO repair workflow).
- **Join the floor** (name + role, top bar): the role sets your hard-hat colour (yellow operator, blue technician, orange
  maintenance, white supervisor). Everyone on `/ws/floor` sees the other workers walking, with name, role and machine.
- **🦺 Worker mode** (`P`): WASD to walk (Shift = run), camera follows, machines block you. `E` opens the nearest
  machine, `C` takes / releases control of it. One operator per machine (enforced by the server); **unclaimed machines
  keep running their automatic cycle**, so the line lives with 1 or 10 players.
- **Physical control station at every machine**: Start (green), Stop (red), Reset (blue), AUTO/MANUAL key switch, latching
  red E-stop mushroom on a yellow plate, pilot lamp, and a **handwheel you drag to turn** the main setpoint (spindle rpm,
  belt speed, tool speed...). In worker mode you must stand at the panel. Anyone may hit an E-stop or repair a part.
- **Mistakes have consequences**: a setpoint held above 90 % of its range for 4 s damages the matching component
  (overspeed → spindle bearing, overpressure → seal, overcurrent → motor...). It turns **red**, and a critical
  operator-caused fault **trips the line interlock: the whole line stops** (natural faults only block up/downstream).
  Start is refused until someone **repairs** the red part (🔧 in the part card or Diagnostics: LOTO + 4 s), then
  Start resumes. All actions go through the server and run on every client's simulation, so everyone sees the same
  fault, stop and repair; late joiners replay the recent action log.
- **Materials**: procedural normal maps (powder-coat orange peel, sand-cast porosity, rubber), scratch roughness maps,
  and an oil/dust grime gradient near the floor on painted and cast parts. **Springs (ressorts)**: ISO 10243 die springs
  on the press, clamp return springs, robot counterbalance coil springs, all explodable.
- **Real CAD meshes (optional)**: put a `.glb` in `frontend/public/models/` and list it in `manifest.json`
  (`{"PRS": "/models/press.glb"}`); every mesh named after a part id (e.g. `PRS.brgIn`) replaces that part's
  procedural geometry and keeps exploded view, X-ray, selection and red faults. The press is such a model (see
  *CAD press* below). With `"assembled": true` every part keeps the place and the finish it has in the CAD file; without
  it, a mesh takes the place and the material of the part it replaces.

**Factory I/O-style controls (28/11, v5)**. Study notes: [docs/FACTORY_IO_STUDY.md](docs/FACTORY_IO_STUDY.md).
- **Simulation speed**: ⏸ 0 / **0.1× slow motion** / 0.25× / 1× / 2× (Controls tab, shared with all players), plus Step
  and Reset. A badge in the top bar shows when time is not 1×.
- **I/O inspector** (tab *I/O*): every machine's tags derived from its parts - **DI** (E-stop circuit, mode switch,
  guard, every sensor; photo-eyes really see the workpieces), **DO** (every actuator and motor, run / fault lamps),
  **AI** actual values and **AO** setpoints with 0-10 V scaling. **Force On / Off** any digital tag; forcing a sensor
  that has a failure mode injects that component fault (red part) - Factory I/O failure-injection training.
- **Cameras**: `1` Orbit · `2` Follow worker · `3` First person (eye at 1.7 m, mouse look, WASD). In worker modes you
  can also **click the floor to walk there**.

**How to extend it**
- *New machine*: add a `MachineDef` in `frontend/src/twin/machines/` (copy `dispenser` in `line.ts`): parts with
  `geo` (CAD shapes from `build.ts`), `mat` (preset from `scene3d/materials.ts`), `explodeVector` / `explodeOrder`,
  optional `motion(rt)` / `telemetry(rt)` / `housing`; list it in `twin/registry.ts`. Its control station, I/O tags,
  exploded view, X-ray and BOM appear automatically; `npm test` checks the quality gate (≥ 15 parts).
- *Fault-mapped component*: add `{ code, partId, label, severity, backendCodes }` to the machine's `faults`; for the
  backend, add the component under its machine in `roottwin/faults/components.yaml` (ids must match, a test checks).
- *Real `.glb` model*: export from Blender with each mesh named after its part id, drop it in
  `frontend/public/models/`, add `{"PRS": "/models/press.glb"}` to `manifest.json`. From STL files of a CAD program:
  `node scripts/cad_to_glb.mjs <export folder> frontend/public/models/<name>.glb` joins the bodies per part, simplifies
  and compresses them; list the result as `{"url": "...", "assembled": true}`.
- *New PBR material*: add a preset to `PRESETS` in `scene3d/materials.ts` (colour, metalness, roughness, procedural
  normal / roughness maps) and its name to `MatName` in `twin/types.ts`.

**Real assets and visual inspection (28/11, v6)**
- `python scripts/fetch_polyhaven.py` downloads ~41 MB of **CC0 Poly Haven** assets (not committed): 12 photo-scanned
  props (tool chest, tool cart, welding cart, storage cart, hand truck, cartons, barrels, crate, power box, metal rack,
  fire extinguishers, industrial pipes) and 5 scanned PBR sets (hangar concrete floor, corrugated iron walls, painted
  sheet metal with chipped-paint relief, steel plate). Without them the app falls back to procedural materials.
- `scene3d/assetLoader.ts`: glTF/glb loader (Meshopt supported) that normalises any model - real-world height,
  centred, standing on y = 0, shadows on - and skips files that are not there. Machines stay part-by-part CAD (no CC0
  CNC / robot / conveyor exists with separable parts); `.glb` part overrides are described above.
- No flat slabs left: every sheet-metal panel is built with folded flanges, a stiffening bead and perimeter fasteners;
  vision tunnel on an aluminium profile frame with hinges, finned laser head, machine nameplates (CE), ISO 7010 warning
  labels and hazard tape on crush zones; rack loads are Euro pallets with cartons.
- Part card: **Force fault / Clear fault** on the exact component. Workers show a ring and tag: blue idle, green
  operating, pulsing red when their machine is faulted, amber while repairing. Faults, line stops and repairs pop a banner.
- **🎬 Showcase** tours every station (isolate → exploded 75 % → X-ray → forced red fault → clear); **Inspect
  station…** runs the same sequence on one machine.

**Real robot arms (28/11)**: the two welding robots are **KUKA KR 16-2** and the palletizer a **KUKA KR 120 R2500 pro**,
using the real link meshes of [ros-industrial/kuka_experimental](https://github.com/ros-industrial/kuka_experimental)
(Apache-2.0, `frontend/public/models/robots/NOTICE.md`). The arms use the real KUKA joint dimensions (`twin/kinematics.ts`),
so the IK, joint sliders, exploded view, X-ray and red faults still work; the castings contain the motors, so a J2/J3
servo or reducer fault lights up the link that holds it. A test checks that every weld-seam point and pallet slot is
reachable. Without the files the procedural arms are used.

**Real AMRs and conveyors (28/11)**: the three AGVs are **MiR 250** class AMRs using the real body shell, drive
wheels, caster wheels and SICK safety LiDAR meshes of [DFKI-NI/mir_robot](https://github.com/DFKI-NI/mir_robot)
(BSD-3-Clause, `frontend/public/models/amr/NOTICE.md`), placed from the MiR URDF and scaled x1.3 to carry Euro pallets;
the lift deck, LED band, battery, motors and controller stay twin parts (X-ray shows them). No openly licensed conveyor
model with separate parts exists, so the conveyors are rebuilt in code like a real line: alternating belt and
**live-roller** sections, yellow UHMW-faced guide rails on brackets, photo-eye + reflector pairs, a local control
station with stack light per section, and cable ducts.

**Real CNC (28/11)**: the machining centre is "CNC Machine" by Khushbushah, CC BY 4.0 from Sketchfab
(`frontend/public/models/sketchfab/NOTICE.md`), declared in `public/models/manifest.json` with `replace: true`. The model
has 181 separate meshes, so it explodes piece by piece. The twin's diagnosable internals stay inside it via `keep`
(spindle bearing, spindle motor, cutter), so Locate still explodes and turns the exact faulty bearing red.

**CAD press (25/12, guards and locks 27/12)**: the press is no longer a downloaded mesh. It is a CAD design made for this
project with Claude's "3D Builds": HP 400, 400 kN, four tie rods, 5 m high, with the 30 kW motor, coupling, 14 / 28 / 36
helical gearbox and pump on the crown. 122 bodies are grouped into the 28 parts of the twin, so the gears, shafts and tapered
bearings that fail are the real ones: they turn, explode, X-ray and go red one by one. `scripts/cad_to_glb.mjs` turned the STL
export into `public/models/press.glb` (119 k triangles, 1.1 MB).
What a review of its hazards led to: start buttons 366 mm apart, the light curtain further out with a fixed sill under it, narrower
guards, locks on the rear doors, a bolt that is meant to hold the ram when the oil does not, load-holding and relief valves, ladder,
railing and gate for the deck, more emergency stops, a main switch that can be locked. It is a concept model for a demo: its strength
figures are estimates, the control behind the guards is not part of it, and nobody should build it without a check by a qualified engineer.

**PLC cabinets and guarding (28/11, redone 25/12)**: the cabinet bank is built in code (doors, plinth, handles, vents, roof
fans, HMI). The PLC rack, I/O cards, 24 V supply, inverters and fans sit inside, so their faults light up in X-ray. The
robot-cell guarding is a welded-mesh panel (50 x 100 mm mesh, box frame, ~0.6 k triangles; it replaced a 33 k-triangle
scanned panel that could not be decimated).

**T26 enterprise mode (28/11)**: `config/enterprise.yaml` drives both directions.
- **OPC UA server** (`roottwin/enterprise/opcua_server.py`, compose service `opcua`, `opc.tcp://localhost:4840/roottwin/`):
  the line as an address space `RootTwin/line1/<M1_VIS ... M6_CNV>/{Status, State, Faults, Wear, Vibration, Temperature,
  Current, Cadence, SpeedFactor*, Start*, Stop*}` and `Line/{Running*, PartsOk, ThroughputPerH, Availability}`
  (* writable). A SCADA, MES, Node-RED or Factory I/O (as OPC UA client) reads the twin live; writes become standard
  logged commands (`issued_by: enterprise`). Security policy None: demo network only.
- **Connector** (`roottwin/enterprise/connector.py`, `docker compose --profile enterprise up -d connector`): maps PLC
  OPC UA nodes or MQTT topics to machine sensors (with scale / offset) and publishes them as normal telemetry, so the
  AI detector, root-cause graph, Bayesian network and 3D twin run on real plant data unchanged. Tested against a
  simulated PLC (`tests/test_enterprise.py`).
- **Real data replaces simulated data**: every machine mapped in `sources` is automatically marked external; the line
  model keeps simulating its flow, faults and workers, but stops publishing its sensors, and the snapshot (3D twin,
  OPC UA) shows the latest real readings instead (`scripts/run_line.py --external M3,M5` overrides the list).

**Component-level backend** (`roottwin/components.py`, `roottwin/faults/components.yaml`): the backend now knows the
physical components of M1-M6 (24 components, ids = the CAD part ids of the 3D model, checked by `tests/test_components.py`).
Each fault code is located on one component; the live snapshot carries `components` (per-part health %, local channels
like bearing temperature, winding current, belt tension, laser power) and AI alarms carry `payload.component`, so the twin
turns the exact part red. **New dataset `components_v1`** (`python scripts/make_component_dataset.py`): 391,680 rows,
204 scenarios (6 machines × every fault code + healthy runs × 4 seeds × 240 min), labelled with the root-cause component -
training data for "which part is failing", not only "which machine".

**How it is built** (`frontend/src/`): `twin/` is pure TypeScript and tested — data model (`types.ts`), one file per
machine family (`machines/*.ts` = component trees as data), 6-axis FK/IK (`kinematics.ts`), the simulation
(`sim.ts`: flow, station cycles, robot programs, AGVs, faults, OEE); the backend bridge is `services/productionBridge.ts`.
`scene3d/` has one generic `MachineView` that turns any component tree into a 3D kinematic chain with explode / ghost /
fault / selection / X-ray behaviour (`rig.ts`), plus the hall (`Hall.tsx`, `hallParts.ts`), the flow (instanced
workpiece blanks, Euro pallets, AGVs, welding arcs) and the camera rig. Parts at rest are merged into one mesh per moving
body (`merge.ts`) that carries colour, roughness and metalness per vertex, drawn with one material (`paint.ts`); a part is
drawn on its own only while it is faulted, selected, pointed at or lifted off. `startup.ts` holds the first picture until
all files are in and all shaders are built. Animations run in `useFrame` on refs (no React state per
frame); the HUD refreshes at 5 Hz and the memoised canvas never re-renders with it. Stack: React 18, TypeScript, Vite,
Tailwind 4, three.js r170, React Three Fiber, drei, postprocessing (N8AO, bloom, PBR Neutral, SMAA).

**3D resources researched**: no free (CC0) industrial robot model with separate, rigged joints exists (CGTrader /
TurboSquid ones are paid or editorial-only), and an exploded view needs per-part metadata that downloaded meshes do not
carry, so machines are built procedurally from data. The only external asset is the CC0 HDRI
*Industrial Pipe and Valve 01* from [Poly Haven](https://polyhaven.com) (`frontend/public/hdri/`, shipped locally, works
offline). [Kenney's Conveyor / Factory kits](https://kenney.nl/assets/conveyor-kit) (CC0) are a good option for extra
low-poly decoration if wanted.

Planning: [docs/Planning_Projet_IA_Usine_3D_v2.xlsx](docs/Planning_Projet_IA_Usine_3D_v2.xlsx) (v2 = interactive production, see below).

## Maintenance game in the 3D twin (04/12)

**Start shift** (header) turns the twin into a maintenance game: 8 hours in 8 minutes (1 s = 1 shift minute), a
€1,000 budget, and the AI's early warnings as work orders. Inspired by the mechanics of the game *ServiceIT* (jobs,
budget, tools, a helper, intruders) and by the animations of the *Robotics Lab* web app (assembly kit, find the part,
camera views, motion). Only mechanics were taken: names, characters and look are our own.

- **Work orders** (*Jobs* tab): every fault opens a work order with the operator's symptom (never the part), a deadline,
  a reward and a stepper (Accept → Diagnose → Repair → Test). The client that started the shift plays a seeded schedule:
  5 AI early warnings that become breakdowns if ignored for 75 min, and one intrusion. Good parts +€15, downtime
  −€4/min, wrong diagnosis −€120, hint −€60 (sub-assembly, then the part). Fixed before the breakdown: +50 %; late: −30 %.
- **Diagnosis by measurement**: during a shift the faulty part is not shown anywhere (3D, BOM, hierarchy, alarms, log)
  until it is tagged. Toolbar over the 3D view: *Vibration* pen (mm/s with ISO 10816 zones; stroke time on actuators),
  *Meter* (24 V supply, DC bus, 4-20 mA loops, motor current, insulation) and *Thermal* camera (ironbow palette, parts
  coloured by surface temperature through the housings). Readings float as tags in 3D with **Tag as the faulty part**.
- **Repair bench**: lockout / tagout checklist (in order, or skip it for −€500), then the machine is taken apart: covers
  fly onto a parts cart (one slot per part, sized to its footprint), the worn part drops into the scrap bin, a new one
  pops out of the spare-parts crate. Refit by clicking the glowing part, its slot or the crate (it flies home and snaps
  in); wrong order = blink and shake. Hint, auto-place, and a
  challenge mode without highlight (+€150). **Test run** closes the job.
- **Shop**: thermal camera (€600) and AI diagnosis assistant (€400, suggests the part, right ~75 % of the time).
- **Intrusion**: an unknown OPC UA client writes a setpoint near its maximum; restore it within 25 min (shift time)
  or the overload damages the machine; *Lock remote writes* blocks the next ones (+€250 per intrusion contained).
- **Shift report** with a grade (S ≥ €5,000 profit, A ≥ 3,500, B ≥ 2,000, C ≥ 500), **Find the part** quiz (5 parts,
  two misses and it shows you), camera views (3/4, top, front, side) and turntable, twin assistant (bottom left),
  loading screen, motion (entrances, pops, shake, rising rewards, shimmer) and optional sound effects (*View* menu).
  Outside a shift everything stays free play: faults are visible, tools free, the bench opens on any fault.

Multiplayer: game actions (`shift`, `job`, `warn`, `buy`, `cyber`) go through the floor server like the other actions,
so every player sees the same work orders and budget. Code: `twin/game.ts` (rules), `twin/diagnostics.ts` (readings),
`twin/repair.ts` (what to take off), `scene3d/bench.ts` + `RepairBench.tsx` (cart, flights), `scene3d/Probes.tsx`,
`ui/Game.tsx`, `ui/RepairPanel.tsx`, `ui/MachineBar.tsx`, `ui/Companion.tsx`. Tests: `twin/game.test.ts` (12),
`scene3d/bench.test.ts` (2: teardown, refit order, auto-place, close) and `tests/test_floor.py`. Keys: V / M / H tools, Esc back to select.

## Person A's tasks (done 28/11)

| Task | What exists now | Result | Where |
|---|---|---|---|
| T03 / T06 / T12 | Real-time line engine (speed factor, 6 machines, buffers, parts, orders, wear, 4 sensors with noise and degradation, workers with skills answering `dispatch_worker`), dataset v1 = 200 labelled scenarios | used by live demo, detector, RL, benchmark | `roottwin/line.py`, `scripts/run_line.py`, `data/processed/sim_v0.parquet` |
| **T14** calibration | Health index of the 100 C-MAPSS FD001 engines fitted as HI = u^k; CWRU bearing RMS ratios | **k = 3.25** (real wear is flat then accelerates; was linear) · bearing vibration at failure **×3.95** (was ×3.0). Applied to every gradual ramp of the catalog (`ROOTTWIN_NO_CALIBRATION=1` to disable) | `scripts/calibrate.py`, `roottwin/faults/calibration.json`, `reports/calibration.json` |
| **T15** propagation graph | Material-flow graph M1→M6 (networkx): a failure starves downstream and blocks upstream; each alarmed candidate is scored by the alarms it explains + intrinsic anomaly (vibration / heat / current) | root cause right in **87 %** of 200 held-out multi-alarm scenarios (old shortcut 41.5 %) | `roottwin/diagnosis/graph.py` |
| **T19** Bayesian network | Factory level Root → {abnormal, idle} per machine, machine level Family → symptoms; CPTs learned from 500 simulated scenarios / sim_v0, exact inference (numpy; pgmpy would pull in PyTorch) | root cause **71 %** (graph is better: it encodes the propagation exactly) · fault family from one machine **64 %** vs 32 % majority | `roottwin/diagnosis/bayes.py`, `params.json`, `scripts/eval_diagnosis.py`, `reports/diagnosis.json` |
| T15/T19 live | The live detector's alarm payload carries `diagnosis` (root, consequences, propagation path, ranking, Bayesian P(root), fault family) instead of the shortcut | | `roottwin/live_detector.py` |
| **T23** diagnosis UI | *Faults* tab: line graph with the root (red) and propagation path (amber), consequences, Bayesian bars, fault family, explanation, alarm timeline; click a node to select the machine | | `frontend/src/ui/RightPanel.tsx` |
| **T25** MLOps + demo | `roottwin/tracking.py` logs every run to MLflow (`docker compose --profile mlops up -d mlflow`, `MLFLOW_TRACKING_URI=http://localhost:5000`) or `reports/runs.jsonl`; `python scripts/demo.py` starts the stack and plays the jury scenario (bearing wear on M3 → early AI alarm → root cause → repair) | | `scripts/demo.py` |
| T34 visual polish | ISA-101 HMI, PBR / scanned assets, AO + bloom, guided Showcase tour | | see above |

Not done: T26 (postponed in the plan), T31 rehearsals (people). The detector / RL reports were trained before
calibration; re-run `train_detector.py`, `train_ppo.py` and `benchmark.py` to refresh them on the calibrated simulator.

## Team

| | Learning path |
|---|---|
| **A** | Simulation → data calibration → diagnosis (graph, Bayesian, SHAP) → diagnosis UI, MLOps |
| **B** | Data & infra → fault injection → ML/DL detection → LLM copilot → RL benchmark |
| **C** | API & 3D → RL environment & PPO → Play mode → integration & demo |

## What is done (Person B)

### Days 1–2
| Task | Deliverable | Where |
|---|---|---|
| **T02** KPI workshop | One-page KPI sheet: business KPIs (downtime, availability, throughput, MTTR, MTBF, OEE, cost), one KPI per AI module, benchmark protocol | [docs/KPI.md](docs/KPI.md) |
| **T04** Data infra | `docker compose up` → Mosquitto (MQTT + WebSocket) + TimescaleDB (hypertables, 1-min aggregate, compression, KPI views) + ingestor | [docker-compose.yml](docker-compose.yml), [infra/](infra/), [services/ingestor/](services/ingestor/) |
| Planning v2 | Interactive production: T32–T35 added, T26 postponed, loads rebalanced (A 92 %, B 98 %, C 100 %) | [docs/Planning_Projet_IA_Usine_3D_v2.xlsx](docs/Planning_Projet_IA_Usine_3D_v2.xlsx) |

### Days 3–6
| Task | Deliverable | Where |
|---|---|---|
| **T07** Real datasets | Download script; clean loaders for AI4I 2020, NASA C-MAPSS FD001 (RUL computed, 14 informative sensors), CWRU bearings (2048-sample windows + 7 condition indicators); data loaded into TimescaleDB (`source = ai4i / cmapss / cwru`, 523 k readings) and `data/processed/*.parquet` | [roottwin/datasets/](roottwin/datasets/), [scripts/download_datasets.py](scripts/download_datasets.py), [scripts/load_datasets.py](scripts/load_datasets.py) |
| T07 EDA | 3 executed notebooks with plots and takeaways for the detectors | [notebooks/](notebooks/) |
| **T33** Command channel | `Command` contract (14 commands, line vs machine level, strict params); `factory/{line}/{target}/cmd` topic; HTTP → MQTT relay with Swagger (`:8001/docs`), command & fault catalogues; every command logged in `events` | [roottwin/contracts.py](roottwin/contracts.py), [roottwin/command_api.py](roottwin/command_api.py) |
| **T09** Fault injection | Catalogue of **11 faults in 5 families** (sensor signature, onset, time to failure, repair skill/time/cost, LOTO); `ActiveFault` the simulation can call; reproducible YAML scenarios + generator (200 scenarios / 310 faults from one seed) + real-time runner | [roottwin/faults/](roottwin/faults/), [scenarios/](scenarios/), [scripts/run_scenario.py](scripts/run_scenario.py) |
| Stand-in line | First fake line (replaced on 27/11 by the line engine below) | — |
| Ingestor hardening | Rows of a failed DB write are retried (tested: DB restarted mid-stream, 480/480 rows kept); `LINE` target never registered as a machine | [services/ingestor/ingestor.py](services/ingestor/ingestor.py) |
| Tests | 41 unit tests at that point (contracts, commands, API, faults, scenarios) | [tests/](tests/) |

### Done ahead of schedule (planned J6–J13, own tasks that need nobody else)
| Task | Deliverable | Where |
|---|---|---|
| **T13** Baseline detectors | z-score thresholds + Isolation Forest, fitted on normal data only; point-wise and **event-level** evaluation (5-min persistence, threshold for ≤ 1 false alarm per machine-day, lead time before the stop) on AI4I, CWRU and 200 simulated scenarios | [roottwin/detection/](roottwin/detection/), [scripts/train_detector.py](scripts/train_detector.py), [reports/detection_baseline.json](reports/detection_baseline.json) |
| Offline scenario simulator | Labelled telemetry from fault scenarios (stand-in for dataset v1 until A's T12) | [roottwin/faults/offline.py](roottwin/faults/offline.py) |
| **T16** Autoencoder | PyTorch dense autoencoder: spectrum view (CWRU) and 30-min sequence view (simulation); ROC/PR curves vs Isolation Forest | [roottwin/detection/autoencoder.py](roottwin/detection/autoencoder.py), [scripts/train_autoencoder.py](scripts/train_autoencoder.py) |
| **T20** LSTM / TCN | Remaining useful life on C-MAPSS FD001 + fault-type classification (11 faults + healthy) on simulated windows | [roottwin/detection/temporal.py](roottwin/detection/temporal.py), [scripts/train_temporal.py](scripts/train_temporal.py) |
| **T22** SHAP explanations | Per-alert text: sensors driving the anomaly (SHAP), deviation from normal, candidate faults (signature match re-ranked by the T20 classifier); accuracy of the explanations measured | [roottwin/detection/explain.py](roottwin/detection/explain.py), [scripts/explain_alerts.py](scripts/explain_alerts.py) |
| **T24** Copilot + RAG | 11 fictional repair manuals (symptoms, diagnosis, LOTO, procedure, restart, parts); BM25 retrieval; Claude Opus 5.5 answers with mandatory citations, or offline extractive mode; guardrail "no source, no answer" | [docs/manuals/](docs/manuals/), [roottwin/copilot.py](roottwin/copilot.py), [scripts/eval_copilot.py](scripts/eval_copilot.py) |
| **T29** Business model | Pilot, line and training with prices as hypotheses between public prices of other products, stopped time that pays for them, what would prove us wrong | [docs/BUSINESS_MODEL.md](docs/BUSINESS_MODEL.md) |
| Tests | 53 unit tests | [tests/](tests/) |

## What is done (Person C's tasks + the rest of B's, 27/11)

| Task | Deliverable | Where |
|---|---|---|
| Line engine (stand-in for A's T03/T06/T12) | One model of the line used by the live demo, the RL env, the benchmark and Play: parts flow through 6 machines and 5 buffers, blocking/starvation, 3 workers with skills who walk, lock out and repair, wear-driven random faults, planned vs breakdown repair, KPIs | [roottwin/line.py](roottwin/line.py), [scripts/run_line.py](scripts/run_line.py) |
| **T05** API | REST (`/state`, `/events`, `/machines/{id}/history`, `/copilot/ask`, `/command/...`), WebSocket `/ws` relaying the snapshot and alarms, serves the built 3D app | [roottwin/api.py](roottwin/api.py) |
| **T08 / T11** 3D + controls | Replaced on 27/11 by the full production-line digital twin (see the section above) | [frontend/src/](frontend/src/) |
| Live detector (J10 milestone) | Isolation Forest trained at start-up on the line engine, persistence filter, SHAP explanation, root cause (most upstream machine in alarm that is not merely blocked/starved), copilot advice, published as `alarm` events | [roottwin/live_detector.py](roottwin/live_detector.py) |
| **T17** Gymnasium env | 8-hour shift, decision every 5 min, observation = what a supervisor sees (no hidden fault labels), actions = the same commands as the UI; passes `check_env` | [roottwin/rl/env.py](roottwin/rl/env.py) |
| **T18** Baselines | Corrective, preventive (wear limit), condition-based (sensor thresholds), and an **OR-Tools CP-SAT** planner that schedules one preventive slot per machine (no overlap) + reacts like condition-based | [roottwin/rl/policies.py](roottwin/rl/policies.py) |
| **T21** PPO | Stable-Baselines3 PPO, 375 k steps, best model chosen on 12 validation shifts | [scripts/train_ppo.py](scripts/train_ppo.py), [reports/ppo_training.json](reports/ppo_training.json) |
| **T28** Benchmark | 5 strategies × 100 identical shifts never used in training; table also written into the planning xlsx | [scripts/benchmark.py](scripts/benchmark.py), [reports/benchmark.json](reports/benchmark.json), [reports/figures/benchmark_downtime.png](reports/figures/benchmark_downtime.png) |
| **T27** Play mode | You play the same shift as the AI: send workers / preventive, LOTO checklist required (skipping it is refused and costs 500 €), final score vs every strategy | [roottwin/play.py](roottwin/play.py), [frontend/src/Play.tsx](frontend/src/Play.tsx) |
| **T30** Tests | 65 unit/integration tests (engine, env, baselines, OR-Tools plan, API incl. WebSocket and Play, live detector: no false alarm on a healthy line, alarm before the stop with the right root cause) + manual end-to-end run in the browser | [tests/](tests/) |
| Docker | One image (`services/app/Dockerfile`, front-end built inside) runs API, line and detector | [docker-compose.yml](docker-compose.yml) |

### T28 benchmark - 100 identical 8-h shifts (seeds 0-99, never seen in training)

| Strategy | Line downtime (min) | Good parts | Profit (€, placeholder costs) | Downtime vs corrective |
|---|---|---|---|---|
| Corrective | 159.6 | 304 | −2 650 | — |
| Preventive (wear limit) | 158.5 | 317 | −2 320 | −1 % |
| **Condition-based** | **157.0** | **328** | **−1 955** | **−2 %** |
| OR-Tools plan | 181.9 | 320 | −3 509 | +14 % |
| PPO (RL) | 181.7 | 287 | −4 093 | +14 % |

**Honest reading** (as the planning asks): on this line model the simple condition-based rule is best and the
gains over corrective are small. **PPO does not beat the rules**: its best validation score (12 shifts) did not
hold on 100 unseen shifts (better than condition-based on 41 of them). The OR-Tools plan schedules too many
preventive stops for a serial line where every stop halts production. Costs (50 €/min of stop, 20 €/part) are
placeholders, so profits are illustrative; downtime minutes are the robust comparison.
Next steps for the RL: action masking (MaskablePPO), more training (only ~375 k steps on a slow CPU), a larger
validation set, and observations closer to the detector's output.

### Live demo check (27/11, browser)
Fault BEARING_WEAR injected on M3 from the UI → M3 alarm **before** it went down, explanation "vibration 1.71× normal…",
candidates incl. BEARING_WEAR, root cause M3; M1, M2, M4–M6 alarms labelled "consequence" with root cause M3.
Play: LOTO dialog blocks the intervention until the 3 steps are ticked; end-of-shift table compares the player with all strategies.

### Model results (test splits never used for training or thresholds)
**Detection on the simulated line** (40 test scenarios, threshold set on validation for ≤ 1 false alarm per machine-day):

| Detector | Fault episodes caught | Stopping faults warned **before** the stop | Median lead time | False alarms / machine-day |
|---|---|---|---|---|
| z-score thresholds | 82 % | 97 % | 31 min | 1.17 |
| **Isolation Forest** (kept) | **97 %** | **97 %** | **29 min** | **0.98** |
| Autoencoder | 83 % | 97 % | 30.5 min | 1.02 |

Blind spots: z-score and autoencoder miss SENSOR_STUCK (a frozen signal looks "too normal"); a jam is sudden, so it cannot be warned before the stop. → **KPI "recall ≥ 0.9 with ≤ 1 false alarm/day" met by Isolation Forest.**

| Other results | Value | Baseline |
|---|---|---|
| CWRU bearings (autoencoder, spectrum) | ROC-AUC 1.00, F1 0.96 (ball faults: 75 % caught at the chosen threshold) | — |
| AI4I (unsupervised, best F1) | Isolation Forest ROC-AUC 0.87 but F1 only 0.24 | expected: failures here are not all "unusual" points; a supervised model is the next step |
| **RUL C-MAPSS FD001** (100 test engines) | **LSTM RMSE 13.5 cycles**, TCN 14.2 (NASA score 293 / 317) | predict-the-mean 40.5 |
| Fault type (simulation, 12 classes) | TCN macro-F1 0.92, LSTM 0.89 — faults ≈ 1.0 except SENSOR_STUCK (0.5–0.67) | majority class 0.03 |
| SHAP explanations (157 alerts on real faults) | top sensor in the fault's signature 93 %; true fault top-1 **78 %**, top-3 91 % | signature only: top-1 41 % |
| Copilot (offline mode) | right manual 11/11 with fault code, 10/11 from a free-text question; LOTO first 11/11; off-topic blocked 3/3 | — |

Figures in [reports/figures/](reports/figures/): ROC/PR curves, an alarm-before-stop example, RUL predictions, confusion matrix, SHAP summary.

Copilot with Claude: set `ANTHROPIC_API_KEY` (or log in with `ant auth login`), `pip install -e ".[llm]"`, then
`python scripts/eval_copilot.py --ask "M3 vibration keeps rising, what do I do?" --fault BEARING_WEAR`.
It uses `claude-opus-5-5` with server-side refusal fallback; every call is billed, so it was **not run** here (no key on this machine) — the offline mode was.

### Key numbers from the EDA
| Dataset | Finding | Consequence |
|---|---|---|
| AI4I 2020 | 339 failures / 10 000 (3.4 %); HDF 115, PWF 91, OSF 78, TWF 46, RNF 18 | Use precision/recall/F1, stratified splits; engineered `power_w` and `temp_diff_k` separate PWF/HDF |
| C-MAPSS FD001 | 100 + 100 engines; 7 flat sensors dropped; naive baseline RMSE **41.5 cycles** (RUL capped at 125) | T20 must beat 41.5; degradation is flat then accelerates → shape for the simulator (T14) |
| CWRU | 4 classes separable with RMS + kurtosis (kurtosis 2.8 normal vs 7.6 outer race) | Autoencoder (T16) should be near-perfect here; real test = simulation |

## Quick start

Prerequisites: Docker Desktop (running), Python 3.11+.

```powershell
copy .env.example .env                          # optional, defaults work
docker compose up -d --build                    # broker + DB + ingestor + command API
pip install -e ".[dev]"                         # roottwin package + notebook/test tools
python -m pytest -q                             # server, live plant, simulation

python scripts/download_datasets.py             # ~23 MB into data/raw (git-ignored)
python scripts/load_datasets.py                 # clean + load into TimescaleDB + data/processed

pip install torch --index-url https://download.pytorch.org/whl/cpu
pip install -e ".[ml]"
python scripts/train_detector.py                # T13, ~1 min (creates data/processed/sim_v0.parquet)
python scripts/train_autoencoder.py             # T16, ~3 min
python scripts/train_temporal.py                # T20, ~20 min on CPU
python scripts/explain_alerts.py                # T22
python scripts/eval_copilot.py                  # T24 (offline)
```
Trained weights go to `models/` (git-ignored, rebuilt by the scripts); metrics and figures to `reports/` (committed).

Run the line, the detector and the API outside Docker (three terminals, broker + DB from compose):
```powershell
python scripts/run_line.py --start
```
```powershell
python -m roottwin.live_detector
```
```powershell
uvicorn roottwin.api:app --port 8000
```
Drive it from the UI, or with a scenario: `python scripts/run_scenario.py scenarios/demo_bearing_M3.yaml --time-scale 60`.

RL (T17-T28): `pip install gymnasium stable-baselines3 ortools`, then `python scripts/train_ppo.py --steps 400000`
(continue with `--resume`) and `python scripts/benchmark.py`.

Check: `Get-Content scripts/check_db.sql | docker compose exec -T timescaledb psql -U twin -d twin`
· Swagger: http://localhost:8001/docs · MQTT live: `docker compose exec mosquitto mosquitto_sub -t "factory/#" -v`
· DB: `postgresql://twin:twin_dev_password@localhost:5433/twin` (**port 5433**, so it never clashes with a local PostgreSQL)
· Reset everything: `docker compose down -v`.

## Project layout

```
docker-compose.yml           broker + DB + ingestor + command API + API/3D + line + live detector
infra/                       Mosquitto config, TimescaleDB schema
roottwin/                    shared Python package
  contracts.py               MQTT payloads + commands (single source of truth)
  command_api.py             HTTP -> MQTT command relay (router mountable in C's API)
  mqtt.py                    publisher helper
  faults/                    fault catalogue (YAML), ActiveFault, scenarios, runner
  datasets/                  AI4I, C-MAPSS, CWRU loaders
  detection/                 metrics, event-level evaluation, Isolation Forest, autoencoder, LSTM/TCN, SHAP
  copilot.py                 RAG copilot over docs/manuals (Claude or offline)
  line.py                    production line engine (parts, buffers, workers, wear, faults, KPIs)
  api.py, play.py            main API + WebSocket, Play mode
  live_detector.py           live alarms with explanation and root cause
  rl/                        Gymnasium env, baselines + OR-Tools planner, benchmark runner
frontend/                    React Three Fiber + TypeScript app (3D digital twin + Play)
reports/                     metrics (JSON) and figures of every model
services/                    Dockerfiles: ingestor, command_api, app (API + 3D + line + detector)
scenarios/                   hand-written fault scenarios (demo, cascade, false alarm)
scripts/                     datasets, scenarios, run_line, training (detectors, PPO), benchmark, DB check
notebooks/                   EDA (executed, with plots)
docs/                        KPI sheet, data contracts, planning v2
tests/                       unit tests
```

## IIoT/OT security reference architecture and pre-connection gate

**Status and safety boundary.** This section is a security design and deployment checklist, not evidence that these controls are implemented or independently assessed. The checked-in demo stack is **not safe to connect to a real OT network**: `infra/mosquitto/mosquitto.conf` enables anonymous MQTT on unencrypted ports 1883 and 9001; `docker-compose.yml` publishes those ports and uses a development database password; `services/ingestor/ingestor.py` subscribes to `factory/#`; the current TimescaleDB schema has no tenant key; and `roottwin.command_api` publishes validated simulator commands without an authorization dependency. The README also identifies the demo OPC UA server's security policy as `None`. Local login and OPC UA certificate helpers exist, but do not change those defaults into a production security boundary. Do not expose this profile to external parties, route it to a customer network, or connect it to a machine.

The snippets below are **reference examples, not drop-in production configuration**. Replace all placeholders, select product-specific implementations, and pass the deployment gate with the asset owner and OT safety authority before enabling any connection. The default profile is telemetry-only; no command conduit to a PLC is designed or permitted here.

### Standards and threat model

Use the standards as risk-based design inputs; this README is not an IEC 62443 conformity claim.

| Reference | Application to RootTwin |
|---|---|
| IEC 62443-1-1, -2-1, -2-4, [3-2](https://webstore.iec.ch/en/publication/30727), [3-3](https://webstore.iec.ch/en/publication/7033), -4-1 and -4-2 | Use the series for IACS security-program, service-provider, risk-assessment, system, secure-development and component requirements. Under 3-2, define the system under consideration (SuC), partition it into zones/conduits, assess each, assign risk-based target security levels (SL-T), and document requirements. |
| [IEC PAS 62443-1-6:2025](https://webstore.iec.ch/en/publication/102885) | IIoT guidance: account for new communication paths and functions distributed across devices, zones and cloud services. Model virtual as well as physical functions, zone boundaries and conduits; do not assume one box equals one zone. |
| IEC 62443 security levels | SL 1: protection against casual or coincidental violations. SL 2: intentional violations using simple means, low resources, generic skills and low motivation. SL 3: sophisticated means, moderate resources, IACS-specific skills and moderate motivation. SL 4: sophisticated means, extended resources, IACS-specific skills and high motivation. These describe capability/target/achieved assessments in context; they are not labels to self-assign to RootTwin. Determine SL-T by documented risk assessment and verify achieved controls. |
| [NIST SP 800-82 Rev. 3](https://csrc.nist.gov/pubs/sp/800/82/r3/final) | OT threats and countermeasures must account for safety, reliability, performance and availability. Use layered segmentation and an industrial DMZ; never create a direct enterprise/cloud-to-control-network path. NIST announced an initial Rev. 4 public draft in September 2026; re-check publication status before using a procurement baseline. |
| [NISTIR 8259 Rev. 1](https://csrc.nist.gov/pubs/ir/8259/r1/final), [NISTIR 8259A](https://csrc.nist.gov/pubs/ir/8259/a/final), [NIST SP 800-213](https://csrc.nist.gov/pubs/sp/800/213/final), [SP 800-213A](https://csrc.nist.gov/pubs/sp/800/213/a/final) | Use 8259 Rev. 1 for IoT manufacturer cybersecurity activities; 8259A for device identification, configuration, data protection, logical access, software update and cybersecurity-state capabilities; and 800-213/213A to derive organization-specific device and manufacturer requirements for acquisition and deployment. Tailor these to OT safety and asset-owner needs. |

IEC zones group assets/functions with common security requirements; conduits define and protect communications between zones. The Purdue levels below are a segmentation reference, not a substitute for the site risk assessment or IEC zone/conduit model.

```mermaid
flowchart LR
  subgraph OT["OT / Purdue Levels 0–3"]
    P["L0: process, sensors, actuators"]
    C["L1: PLCs, safety PLC / SIS"]
    S["L2: HMI, cell supervision"]
    E["L3: site operations / approved edge collector"]
    P --- C
    C --- S
    S --- E
  end
  subgraph IDMZ["Industrial DMZ / Level 3.5"]
    G["Passive tap or owner-approved read-only gateway"]
    B["Authenticated broker · schema gate · quarantine"]
    A["API / controlled outbound relay"]
    G -->|"outbound telemetry only"| B
    B --> A
  end
  subgraph APP["Digital-twin application zone"]
    I["Tenant-scoped ingestion"]
    D["Tenant-isolated encrypted storage"]
    AI["Analytics and advisory agents"]
    I --> D --> AI
  end
  subgraph CORP["Enterprise / Purdue Level 4"]
    ID["Enterprise IdP · MFA · JIT admin"]
    SIEM["Append-only audit / SIEM"]
  end
  subgraph CLOUD["External cloud / Purdue Level 5"]
    KMS["Customer-approved KMS or analytics endpoint"]
  end
  E -->|"approved one-way conduit; otherwise deny-by-default firewalls"| G
  A -->|"allow-listed outbound TLS only"| I
  ID -->|"identity and policy; no OT route"| APP
  APP --> SIEM
  APP -->|"explicit outbound allowlist only"| KMS
  AI -. "no direct actuation" .-> C
```

**Trust boundaries and flows**

| Boundary / zone | Assets and permitted data | Required control |
|---|---|---|
| Process and control (Purdue 0–2) | Sensors, actuators, PLCs, HMI and independent safety PLC/SIS | Machine control and safety remain local. No RootTwin route, write credential, scan, fuzz, or polling session into this zone. Use an owner-approved passive tap or explicitly approved read-only edge interface only. |
| Site operations and edge (Purdue 3) | Local historian/collector, asset registry and outbound telemetry buffer | Separate OT and enterprise credentials. Bind each device identity to one registered site/tenant and approved tag map. Local buffering is bounded; never replay an unbounded backlog. |
| Industrial DMZ (Purdue 3.5) | Broker, validation/quarantine, API relay, remote-access jump service if needed | Deny by default; no direct L3-to-L4 or internet-to-OT route. Prefer a unidirectional gateway for telemetry. Otherwise use separately managed stateful firewalls on both sides, allow-listed endpoints/protocols, broker termination and monitored conduits. No general-purpose bridge or dual-homed host. |
| Digital-twin and data zone | Ingestion, analytics, agent tools, databases and tenant data plane | Authenticated service identities; tenant-scoped authorization at every API, queue, query, export, backup and support path; encrypted transport/storage; per-tenant key separation. |
| Enterprise/cloud and external support | IdP, SIEM, KMS, approved SaaS and vendor support | Outbound-only, explicitly allow-listed integrations. MFA and time-limited, approved support access through a monitored bastion; no vendor account or agent gets a standing route to OT. |

**Threats and primary defenses**

| Threat / failure mode | Primary defenses |
|---|---|
| External user or tenant attempts to read, alter or infer another customer's operations | Server-derived tenant scope; per-device/site ACLs; tenant checks at every data and support path; generic denials; approved aggregate-only outputs with customer-defined cohort and repeated-query budgets |
| Stolen/forged device identity, replayed or altered telemetry | Unique mTLS identity; protected keys and revocation; signed payload; sequence/timestamp validation; duplicate detection and quarantine |
| Compromised broker, integration or service identity | Zone isolation; least-privilege ACLs; partitioned services; no universal wildcard; key rotation; immutable audit and incident revocation procedure |
| Malicious or mistaken insider/vendor access | Customer-approved JIT access, MFA, short expiry, least privilege, separation of duties, monitored session and audit review |
| Prompt injection, malicious telemetry or erroneous model output | Treat all external content as data, not policy; typed/allow-listed tools; server-side authorization and schema validation; no direct actuation |
| Misconfiguration or lateral movement from enterprise/cloud | Industrial DMZ; deny-by-default routes/firewalls; one-way flow where feasible; explicit egress allowlist; configuration review |
| Broker/API overload, lost telemetry or expired certificate | Bounded quotas/queues/backoff; stale/degraded state; deny expired identity; no plaintext fallback or machine-side action |
| Untrusted device or supply-chain change | Quarantine until owner-approved identity, provenance, firmware/support status and tag profile are verified; re-review after changes |

**Classify data as restricted by default.** Raw sensor values, events, tag names, timestamps, machine identifiers, shift patterns, alarm history and derived analytics can reveal production rates, outages, recipes or customer operations. Treat them as customer-confidential/restricted telemetry. Keep credentials, private keys and signing keys in a secrets manager/HSM, never in telemetry, logs, source control or agent context. Use synthetic/public data for demos. De-identify and aggregate only under customer approval; enforce purpose limitation, retention and deletion rules in storage, replicas, exports and backups.

### Tenant identity, groups and access policy

1. Assign an immutable tenant, site and device identity during an owner-approved onboarding workflow. The server resolves tenant scope from the authenticated principal/certificate registry, **not from a caller-supplied tenant header, topic text, payload field or agent argument**. Reject identity/topic/payload mismatches.
2. Use separate broker identities and least-privilege ACLs for each device and service. Scope topics and queues to `tenant/{tenant}/site/{site}/device/{device}/{telemetry|status}`. Never grant a browser, customer user, vendor or general worker a `#`/`+` wildcard over multiple tenants. The ingestion service must receive only the tenant/site partitions it is assigned.
3. Enforce tenant scope in the API, query layer, database row-level policy, exports, caches, search indexes, object storage, audit views and backups. Use composite keys/foreign keys beginning with `tenant_id`; verify that service identities cannot bypass row policies. Encrypt storage and backups with envelope encryption and separate tenant data-encryption keys under a customer-approved KMS/HSM policy.
4. Authenticate people through enterprise OIDC/SAML and device/service workloads with mTLS identities. Use short-lived access tokens, revocation, key rotation, phishing-resistant MFA (for example WebAuthn) and step-up authentication for privileged actions. Do not use shared accounts or long-lived static user tokens.
5. Apply separation of duties. Example vendor-neutral policy (translate to the selected IdP/IAM and test the actual decision point):

```yaml
default: deny
identity:
  tenant_id: server_verified_claim_or_device_registry
  device_id: verified_certificate_identity
  token_max_lifetime_minutes: 15
  admin_session_max_minutes: 30
  admin_requires: [mfa, just_in_time_grant, ticket_or_change_id]
rules:
  - role: tenant_viewer
    allow: [telemetry.read, alarms.read]
    where: principal.tenant_id == resource.tenant_id
  - role: analyst
    allow: [approved_aggregate.read, advisory.read]
    where: principal.tenant_id == resource.tenant_id
  - role: site_operator
    allow: [onboarding.request, maintenance.proposal.create]
    where: principal.tenant_id == resource.tenant_id
  - role: security_auditor
    allow: [security_audit.read]
    where: principal.tenant_id == resource.tenant_id
  - role: platform_admin
    allow: [tenant_configuration.manage]
    where: mfa && just_in_time_grant && change_approval
    deny: [telemetry.bulk_export, machine.command.execute]
  - role: device_ingestor
    allow: [telemetry.publish]
    where: principal.device_id == resource.device_id &&
           principal.tenant_id == resource.tenant_id &&
           resource.device_state == "verified"
```

Platform support is a separately approved, time-bounded, ticketed role; it does not imply access to customer telemetry. Emergency access is customer-authorized, expires automatically, is independently reviewed and is logged. Separate the two human approvers for any future write workflow from its proposer; neither an agent nor one human may satisfy both approvals.

### Authenticated conduits, broker and API profile

**Broker reference profile.** Use a supported Mosquitto authorization mechanism or equivalent broker authorization service that maps each validated certificate identity to exact tenant/site/device topics. This example removes anonymous and plaintext access; the ACL entries are illustrative and must be generated from the approved asset registry. `CN`/principal names are examples, not credentials.

```conf
# Production listener only. Do not expose 1883 or WebSockets 9001 to OT or the internet.
per_listener_settings true
listener 8883
protocol mqtt
cafile /run/secrets/device-client-ca-chain.pem
certfile /run/secrets/broker-server.crt
keyfile /run/secrets/broker-server.key
require_certificate true
use_identity_as_username true
allow_anonymous false
acl_file /mosquitto/config/acl
message_size_limit 16384
max_keepalive 60
```

```text
# Example ACL: CN "device-42" may publish its one registered telemetry topic.
# CN "ingest-site-7" may read only the approved site-7 tenant partition.
user device-42
topic write tenant/acme/site/site-7/device/device-42/telemetry

user ingest-site-7
topic read tenant/acme/site/site-7/device/+/telemetry
```

Do not grant device identities `read` on telemetry or `write` on command topics. Do not give the ingestor cross-customer access by default; deploy partitioned ingestors or a narrowly scoped, explicitly reviewed service identity. Use private CA issuance, unique device certificates, protected private keys, certificate lifecycle/rotation/revocation, server name validation, and separate identities for test and production. TLS encrypts a conduit but does not replace topic authorization or payload validation. Disable and firewall the demo listeners; do not rely on port mapping alone.

**API boundary.** Require TLS and validated OIDC/JWTs (issuer, audience, signature, expiry, not-before, allowed algorithm, key rotation); derive tenant scope from verified claims and enforce it again in the data-access layer. Reject missing/ambiguous tenant context. Rate-limit per principal and tenant, cap request/body/page sizes, constrain exports, and return no cross-tenant existence signals. Protect aggregate queries against inference through customer-defined minimum cohort sizes, dimension controls and repeated-query budgets. The command API remains disabled in the target state. If a separately risk-assessed command capability is ever proposed, expose a proposal workflow—not a generic publish endpoint—and require distinct approvers, recent MFA, an exact allow-listed target/parameter range, bounded expiry, idempotency/replay checks, operator-visible confirmation, and an independent physical/PLC interlock. Default: `machine.command.execute = deny`.

**Illustrative device payload schema.** Validate schema, identity binding, units, timestamp, signature, monotonic sequence and per-asset engineering ranges before storage, analytics, or agent tool use. The allowed range belongs in a signed/approved asset profile; there is no universal safe range for machine telemetry.

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://schemas.example.invalid/roottwin/telemetry-v1.json",
  "type": "object",
  "additionalProperties": false,
  "required": ["schema_version", "device_id", "event_id", "observed_at",
               "sequence", "metric", "value", "unit", "quality"],
  "properties": {
    "schema_version": {"const": 1},
    "device_id": {"type": "string", "minLength": 1, "maxLength": 128},
    "event_id": {"type": "string", "format": "uuid"},
    "observed_at": {"type": "string", "format": "date-time"},
    "sequence": {"type": "integer", "minimum": 0},
    "metric": {"type": "string", "minLength": 1, "maxLength": 128},
    "value": {"type": "number"},
    "unit": {"type": "string", "minLength": 1, "maxLength": 32},
    "quality": {"enum": ["good", "uncertain", "bad"]}
  }
}
```

The broker/edge identity supplies the tenant/site binding; a payload tenant field is never authoritative. Sign the canonical envelope (for example COSE_Sign1 or JWS with an approved algorithm and key ID), including device ID, sequence, timestamp and schema version. Verify signature and key status before accepting it. A signature provides origin/integrity, not confidentiality; retain TLS and encrypted storage. Persist sequence watermarks per device, detect duplicate/out-of-order/replayed events, and quarantine clock/sequence anomalies rather than silently accepting them.

**Rate and resource policy.** Do not poll field devices by default. Ingestion limits constrain the broker/platform only and must be set from the asset owner's documented rate budget; never discover a safe field rate by probing a live machine. Fail closed if a device profile has no approved rate.

```yaml
ingestion:
  active_ot_polling: false
  command_publish: false
  max_payload_bytes: 16384
  max_queued_messages: 10000
  per_device_rate_hz: REQUIRED_FROM_APPROVED_ASSET_PROFILE
  per_device_burst: REQUIRED_FROM_APPROVED_ASSET_PROFILE
  rate_exceeded: quarantine_and_alert
  queue_full: mark_degraded_and_alert
  retry: bounded_exponential_backoff_with_jitter
  tenant_topic_wildcards: deny
```

Set separate API, broker connection, message-size, queue-depth and export quotas per tenant/service. Alert before exhaustion; prevent retry storms and unbounded replay. Validate limits using a simulator or isolated test broker, never by load-generating traffic against an OT/field network.

### Onboarding, agent guardrails, audit and safe-mode behavior

**Device onboarding states:** `Unverified Proxy` (initial state; no telemetry accepted into customer datasets, no tools/commands), `Attestation Pending` (identity, owner, provenance, firmware/support status, certificate chain and approved schema/profile under review), `Verified Read-only` (approved identity and tags, bounded telemetry only), `Quarantined` (revoked/expired identity, signature/schema/range/replay failure, tenant mismatch or anomalous behavior), and `Decommissioned` (credentials revoked, routes/queues removed, retention actions completed). A claimed serial number or successful network handshake alone is not attestation.

**Agent/tool guardrails**

- Tool registry is allow-listed and deny-by-default. Give agents only tenant-scoped read/query and advisory tools; do not expose raw MQTT publish, shell, PLC/OPC UA write, configuration, credential, or safety-system tools.
- Validate the tool name, typed arguments, tenant/resource binding, schema, bounds, authorization and current device state before invocation. Treat telemetry, prompts, manuals and model output as untrusted data; do not let them change policy or authorize a write.
- Anomaly detection may alert, rank, summarize and recommend inspection. It must not automatically stop/start a machine, change a setpoint, clear an alarm, update firmware, modify a PLC, or disable an interlock. Human review is not a substitute for independent safety engineering.
- Keep immutable, access-controlled audit events for auth decisions, onboarding/attestation, policy changes, agent tool requests/results, approvals, exports, certificate lifecycle and quarantine transitions. Redact secrets and avoid copying raw telemetry or personal data into audit logs. Stream to append-only/WORM storage; monitor integrity, access and retention.

**Audit event format (illustrative, one JSON object per event):**

```json
{
  "event_id": "uuid",
  "occurred_at": "2026-01-01T12:00:00Z",
  "actor": {"type": "user|device|service|agent", "id": "principal-id"},
  "tenant_id": "server-resolved-tenant",
  "action": "telemetry.ingest|access.denied|agent.tool.request|device.quarantined",
  "resource": {"type": "device|topic|dataset|tool", "id": "resource-id"},
  "decision": "allow|deny|quarantine",
  "reason_code": "policy-or-validation-code",
  "request_id": "correlation-id",
  "policy_version": "sha256:...",
  "approval_ids": [],
  "previous_record_hash": "sha256:...",
  "record_hash": "sha256:..."
}
```

**Degraded mode and machine authority**

- Loss of telemetry, broker/API/AI outage or stale data sets the digital twin to `degraded/stale`, preserves the last value with its age, and suppresses any claim that a machine is healthy. Alert a human and use bounded local buffering. No fallback to anonymous MQTT, plaintext, a shared credential or direct device polling.
- Expired, revoked, untrusted or mismatched certificates deny the session and quarantine the identity. Never bypass validation or silently renew against an unapproved CA. Recovery requires verified re-enrollment and an audit record.
- RootTwin has no authority over an E-stop, safety PLC/SIS, guard, interlock or machine protection. Those remain local, independent and authoritative. A platform outage or AI anomaly must not change their state. The OT owner defines recovery and manual operating procedures.
- A future write feature requires a separate hazard/risk assessment, explicit customer opt-in, independent safety review, offline/simulator testing, dual human control, dead-man/expiry behavior, rollback plan and a physically enforceable disable path. It must remain absent/disabled until all approvals pass; software gates never replace machine safety-rated controls.

### Non-destructive pre-deployment safety gate

Run all negative and load checks against synthetic identities, test tenants, a simulator or an isolated staging broker. **No active port scan, fuzzing, protocol probing, high-rate polling, or destructive test is permitted on an OT/field network.** Any unresolved check blocks connection.

| Gate / test | Safe method | Pass evidence |
|---|---|---|
| Asset-owner authorization and hazard review | Signed scope, owners, approved tags, data purpose/retention, risk assessment and change window; review zone/conduit and SL-T decisions | Named OT and safety owners approve; scope excludes unapproved write paths |
| Topology and egress | Offline firewall/route/ACL review plus configuration inspection; verify no path from enterprise/cloud/vendor to L0–L2 | Only documented, outbound, allow-listed telemetry conduit; no direct route or unapproved listener |
| Identity and mTLS denials | Isolated broker; present valid test cert, unknown CA, expired/revoked cert, wrong identity and tenant-mismatched identity | Only correctly mapped test identity is accepted; denied cases create redacted audit events and no data access |
| Cross-tenant isolation | Seed two synthetic tenants and attempt reads, writes, search, cache, export, backup restore and topic subscription across their boundaries | Every cross-tenant operation is denied; no rows, topic data or existence details leak |
| Schema/signature/replay | Submit bounded synthetic valid, malformed, extra-field, wrong-unit, out-of-profile-range, invalid-signature, duplicate-sequence and stale-event fixtures | Invalid inputs are rejected/quarantined, not stored or sent to agents; alert and audit refer to reason code |
| Rate/resource handling | Generate bounded traffic to an isolated test broker; test quotas, queue saturation and outage recovery | Quotas hold, queues stay bounded, backoff avoids retry storm, data is marked degraded on drops |
| Certificate expiry and offline behavior | In simulator, expire/revoke certs and disconnect broker/API/analytics | Ingestion stops safely; twin marks data stale; no plaintext fallback or machine-side action |
| Agent boundary | Synthetic tool-call tests for unknown tool, wrong tenant, unverified device, malformed arguments and attempted write | Denied before tool invocation; no direct control tool exists; anomaly path only alerts/recommends |
| Audit, recovery and key lifecycle | Verify append-only integrity, access restrictions, key rotation/revocation, backup restore and deletion workflow | Integrity failures alert; keys are not in logs/repos; restore preserves tenant isolation and retention policy |
| Final commissioning | Review exact deployed image/config, open listeners, secrets, routes, broker ACL and customer approvals; repeat after changes | Independent security review and OT owner sign-off recorded; production profile has no demo defaults |

Record evidence, versions, deviations, approvers and rollback owner. Re-run affected gates after firmware, network, schema, identity, broker, agent-tool or policy changes. This is a safe validation plan, not an instruction to scan a production plant.

### Enterprise buyer / judge Q&A

| Question | Answer |
|---|---|
| Is RootTwin IEC 62443 certified or already at SL 2/3? | No certification or achieved security level is claimed. SL-T must come from the customer's SuC and zone/conduit risk assessment; deployed controls require independent verification. |
| Does it write to a PLC or change setpoints? | The target architecture is read-only and has no OT command conduit. The checked-in demo does include simulator command paths and a demo OPC UA configuration; it is not approved for real machines. |
| Can another customer, vendor or non-privileged user see our telemetry? | The target design uses verified tenant identity, per-device/site topic ACLs, tenant enforcement at every data path, encryption and audited privileged access. These controls are not yet implemented end-to-end in the checked-in demo stack, so do not put real customer telemetry in that stack. |
| What happens when telemetry, certificates or AI are unavailable? | Data is marked stale/degraded; invalid identities are denied/quarantined; no insecure fallback or automatic actuation occurs. The local PLC/SIS and physical E-stop remain authoritative. |
| Can an agent execute a recommendation? | No. Agents are advisory: they may analyze approved, tenant-scoped data and raise an alert/recommendation. Any future command path would require separate customer opt-in, risk review and dual human approval, and would remain subordinate to machine safety controls. |
| What crosses our plant boundary? | Only the asset-owner-approved, rate-bounded telemetry and minimum required metadata through the approved conduit. No direct internet connection or general-purpose cloud route to control networks is part of this design. |

## For the team

- **Person A (simulation)**: `roottwin/line.py` + `scripts/run_line.py` already publish everything the UI,
  detector and RL need (telemetry, events, snapshot, commands). Your SimPy model (T03/T06/T12) can either
  replace the engine behind `run_line.py` (same snapshot/topics) or calibrate its parameters (cycle times,
  wear rate, repair times, T14). Still yours: T15 graph propagation (plug it into `live_detector.py` where the
  `shortcut:` root-cause line is), T19 Bayesian network, T23 diagnosis UI, T25 MLflow, T34 visual polish.
- **Person C (API / 3D)**: the API, 3D Observer, Play, RL env, baselines and PPO exist; please review them
  (cross-review rule) and own them from here: visual polish with real assets (Kenney/Quaternius), PPO
  improvements, demo rehearsals (T31).
- **Everyone**: contracts are in [docs/DATA_CONTRACTS.md](docs/DATA_CONTRACTS.md); change them only together.

## Next steps

### Person B
| Day | Task | To do |
|---|---|---|
| J5 | T10 teach-back | Demo the full loop in the browser (order → parts flow → fault → alarm before stop → repair); explain every module to A and C |
| J6–J9 (pair) | T14, T15 with A | Calibrate `catalog.yaml` / `line.py` wear on C-MAPSS curves; replace the root-cause shortcut by A's graph propagation |
| When A's simulation exists | Retrain on real sim data | Re-run `train_detector.py` / `train_temporal.py` / `train_ppo.py` on dataset v1 (T12) |
| J9–J11 | T24 with Claude | Get an API key for the team, run the copilot in LLM mode on the 11 faults, compare to extractive mode |
| Improvements | PPO / detectors | MaskablePPO + longer training + 50 validation shifts; fault classifier on early windows; SENSOR_STUCK feature for the autoencoder |
| J12 | **T30** tests | Feature freeze; each person tests another person's module (65 automated tests already) |
| J13 | **T29** final | Review the draft with A and C, verify competitor facts, insert the T28 numbers (done in the xlsx) |

### Infra improvements (when needed)
- Security before any real machine: complete and pass the [IIoT/OT pre-connection gate](#iiotot-security-reference-architecture-and-pre-connection-gate). Disabling anonymous MQTT and adding TLS/passwords alone is not sufficient; the current demo stack must not connect to real OT.
- Persist the fault catalogue in a DB table if the UI needs to edit it.
- Retention policy on raw readings if dataset generation (T12) fills the disk.
- CI (GitHub Actions) running `pytest` on every pull request.

## Learning resources (Person B path)

### Books
- *Designing Data-Intensive Applications* — Martin Kleppmann (data systems, streams, storage).
- *Hands-On Machine Learning with Scikit-Learn, Keras & TensorFlow* — Aurélien Géron (Isolation Forest, autoencoders).
- *Deep Learning with PyTorch* — Stevens, Antiga, Viehmann.
- *Interpretable Machine Learning* — Christoph Molnar (free: christophm.github.io/interpretable-ml-book) — SHAP for T22.
- *Reinforcement Learning: An Introduction* (2nd ed.) — Sutton & Barto (free: incompleteideas.net/book/the-book.html).
- *Designing Machine Learning Systems* and *AI Engineering* — Chip Huyen (MLOps, LLM apps, RAG evaluation).
- *Docker Deep Dive* — Nigel Poulton.
- New for days 3–6: *Python for Data Analysis* (3rd ed.) — Wes McKinney (pandas, free online: wesmckinney.com/book); *Vibration-based Condition Monitoring* — Robert B. Randall (bearing fault signatures, for CWRU).

- New for the ML work: *Practical Deep Learning for Coders* (fast.ai, free course + book); *Anomaly Detection Principles and Algorithms* — Mehrotra, Mohan, Huang; *Time Series Forecasting in Python* — Marco Peixeiro.

### YouTube
- **TechWorld with Nana** — Docker & Docker Compose.
- **HiveMQ** + their written *MQTT Essentials* series (QoS, topics — used for the cmd channel).
- **Timescale** — hypertables, continuous aggregates.
- **StatQuest with Josh Starmer** — precision/recall, ROC, PCA, Isolation Forest intuition.
- **3Blue1Brown** — *Neural Networks* series.
- **Andrej Karpathy** — *Neural Networks: Zero to Hero*.
- **Steve Brunton** — data-driven engineering, time series, FFT.
- **ArjanCodes** — clean Python, Pydantic, project structure.
- **DeepMind x UCL RL lectures (David Silver)** — RL foundations.
- **DeepLearning.AI** short courses — RAG, embeddings, LLM apps.

### Official documentation
- Mosquitto: https://mosquitto.org/documentation/ · Paho Python: https://eclipse.dev/paho/files/paho.mqtt.python/html/
- TimescaleDB: https://docs.timescale.com/ · PostgreSQL `COPY`: https://www.postgresql.org/docs/current/sql-copy.html
- Docker Compose: https://docs.docker.com/compose/
- Pydantic (validators, discriminated models): https://docs.pydantic.dev/ · FastAPI (routers, testing): https://fastapi.tiangolo.com/
- pandas: https://pandas.pydata.org/docs/ · SciPy signal processing: https://docs.scipy.org/doc/scipy/tutorial/signal.html
- scikit-learn outlier detection: https://scikit-learn.org/stable/modules/outlier_detection.html
- PyTorch tutorials: https://pytorch.org/tutorials/ · SHAP: https://shap.readthedocs.io/
- Gymnasium: https://gymnasium.farama.org/ · Stable-Baselines3: https://stable-baselines3.readthedocs.io/ · OR-Tools: https://developers.google.com/optimization
- MathWorks Predictive Maintenance Toolbox (condition indicators, RUL): https://www.mathworks.com/help/predmaint/
- OSHA lockout/tagout (for the LOTO steps in manuals): https://www.osha.gov/control-hazardous-energy
- Claude API (Messages, citations, refusals): https://platform.claude.com/docs · BM25 explained: https://en.wikipedia.org/wiki/Okapi_BM25
- Isolation Forest paper: Liu, Ting, Zhou, *Isolation Forest* (ICDM 2008) · TCN: Bai, Kolter, Koltun, *An Empirical Evaluation of Generic Convolutional and Recurrent Networks for Sequence Modeling* (2018) · SHAP: Lundberg & Lee, *A Unified Approach to Interpreting Model Predictions* (NeurIPS 2017)

### Datasets
- AI4I 2020 Predictive Maintenance Dataset — UCI ML Repository #601 (Matzka, 2020).
- NASA C-MAPSS turbofan degradation — NASA Prognostics Center of Excellence (Saxena et al., PHM 2008).
- CWRU Bearing Data Center — Case Western Reserve University.
