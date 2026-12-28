# A cool laptop, and a free place online

## 1. How much of the laptop RootTwin uses

Measured on the project laptop (i7-10510U, Intel UHD, 1920 × 1080, Chrome, production build, 26 December 2026). Load of the whole browser,
camera at rest, line running. "Processor" is the share of **one** of the eight logical cores.

| 3D factory | Processor | Graphics chip |
|---|---|---|
| Before, whatever the setting | 115 % | 76 % |
| **Auto** | 55 % | 46 % |
| **Eco** | **25 %** | **11 %** |
| Eco, nobody touched it for 40 seconds | 11 % | 5 % |
| Another tab in front, or window minimised | 6 % | 0 % |

| Control room (27 December, both versions in turn, two rounds each, same moments of the same shift) | Processor | Graphics chip |
|---|---|---|
| Shift running, **Auto**: before → now | 82 % → **24 %** | 52 % → **10 %** |
| Shift running, **Eco**: before → now | 39 % → **22 %** | 24 % → **7 %** |
| Clock paused, whole line in view, Auto / Eco: before | 42 % / 25 % | 17 % / 9 % |
| Clock paused, whole line in view, Auto / Eco: now | 13 % / 6 % | 0 % / 0 % |
| The agents wait for an answer, close-up of the part, Auto / Eco: before | 12 % / 12 % | 0 % |
| The agents wait for an answer, close-up of the part, Auto / Eco: now | 8 % / 11 % (no difference that can be measured) | 0 % |

| Other pages | Processor | Graphics chip |
|---|---|---|
| Component lab, Auto / Eco | 28 % / 19 % | 17 % / 6 % |
| The Last Warning, Auto / Eco | 44 % / 40 % | 16 % / 5 % |

Time of the Intel chip for one picture with a resting camera, before and after: factory overview 15 → 6 ms, machining 17 → 4 ms, control view
15 → 1 ms, The Last Warning 25 → 6 ms. **The picture is the same, pixel for pixel**: a script compared both in six views.

Numbers vary by a few points from run to run, and with the size of the window.

## 2. Which setting

*View ▾ → Graphics* in the factory, top right in the control room. The browser remembers it.

| Setting | For | What it does |
|---|---|---|
| **Eco** | Working, rehearsing, on battery | 15 pictures a second at rest, 30 in motion, 4 when nobody is there. No sun shadows, no glow |
| **Auto** | Everything else | Reads the graphics chip and picks. Steps down by itself when it cannot keep up |
| **Balanced** | Entry-level graphics card | Shadows and glow, 30 at rest, 60 in motion |
| **Showcase** | Projector, plugged in, strong machine | Everything: floor reflections, ambient occlusion, 60 pictures a second |

**On stage:** plug in the charger, choose the setting before the jury arrives, close other tabs. With two graphics chips: Windows Settings →
System → Display → Graphics → your browser → *High performance*.

## 3. What was done

| Measure | Where | Effect |
|---|---|---|
| **Draw only what changed.** With a resting camera the screen is divided into tiles of 32 pixels. Only tiles in which something moved are drawn, all others are closed through the depth buffer. Nothing moved: nothing is drawn | [still.ts](../frontend/src/scene3d/still.ts) | 60 to 95 % less work per picture |
| **Sleep between pictures** instead of asking 60 times a second | [perf.ts](../frontend/src/scene3d/perf.ts) | −18 % of a core |
| **No endless animation.** One "breathing" button kept the browser redrawing the page | `index.css` | −25 % of a core |
| **Eco, and falling asleep** when nobody is there | `perf.ts` | See the table |
| **The clock in the header no longer wakes the 3D view.** Each new time made the canvas component new, its camera was set again, and that asked for full speed: 60 pictures a second for as long as a shift ran | [Stage.tsx](../frontend/src/ops/scene/Stage.tsx) | 60 → 15 pictures a second |
| **The scene says how many pictures it needs**: 15 (Eco 10) for the whole line seen from far away, 4 when nothing moves. Lists of boxes and marks are sent to the chip only when they changed | [LineView.tsx](../frontend/src/ops/scene/LineView.tsx) | See the table |
| The timeline is painted when something happens. Only the line for "now" moves | [Timeline.tsx](../frontend/src/ops/ui/Timeline.tsx) | Not measured alone |
| The plant clock runs 20 times a second, the agents plan in bites of a few milliseconds | [Room.tsx](../frontend/src/ops/Room.tsx), [planner.ts](../frontend/src/ops/agents/planner.ts) | The page stays smooth |

Trade-offs: in Eco robots move less smoothly. *Draw only what changed* works in Eco and Auto on integrated chips, not with sun shadows and glow,
where a change in one place can show in another.

## 4. Online, free of cost

**Hosting does not cool the laptop.** A 3D page is drawn by the computer that shows it, wherever the files come from. Eco does. What hosting gives:
a link for the jury, a second computer without installation, and a plan B when Wi-Fi or laptop fail.

**It is online: <https://team3musketeers.github.io/RootTwin/>**. `npm run build:web` makes this version, which needs **no server**: simulation, agents, game, lab,
plant connection and 3D run in the browser. What needs Python was recorded before, by the real functions ([bake_replay.py](../scripts/bake_replay.py)):

| Page | Online |
|---|---|
| Control room, lab, connect a plant, listen to a machine | Complete. A shift with several people needs the server |
| Live plant | The whole chain inside the page: a simulated plant sends messages, the same agents listen. OPC UA, login and work orders need the server |
| 3D factory | Complete, except multiplayer, live backend and copilot |
| The Last Warning | All 200 shifts recorded at the score of 65, evidence at every score |
| Two Futures | Recorded incidents |

### GitHub Pages (recommended: the repository is public)

Free for public repositories. The site is public too. Limits: 1 GB, about 100 GB of traffic a month. RootTwin needs about 60 MB.

It is switched on, and [online-demo.yml](../.github/workflows/online-demo.yml) brings the page up to date by itself after every push to `feat/live-plant` or `main` that
changes it. Before that it opens every page in a real browser, plays its first minute and looks at four pages with the width of a phone
([pages_check.mjs](../frontend/scripts/pages_check.mjs)): when one of them is not right, the old version stays online. By hand: *Actions → Online demo → Run workflow*. To take it down: *Settings → Pages →
Unpublish site*.

For another repository, once: *Settings → Pages → Source: GitHub Actions*, and under *Settings → Environments → github-pages* the branches that may publish.

### Cloudflare Pages (no GitHub needed, or to keep the repository private)

Free, traffic included. Limits: 25 MB per file, 20,000 files.

```powershell
python scripts/bake_replay.py all
```
```powershell
cd frontend; npm run build:web
```

Then *Workers & Pages → Create → Pages → Upload assets* in the Cloudflare dashboard, and drop the folder `frontend/dist`.

### Not used, and why

- **Render, free plan:** 0.1 processor and 512 MB, sleeps after 15 minutes, about a minute to wake up. A jury does not wait a minute.
- **Hugging Face Spaces:** Docker and Gradio need a paid plan today. Static Spaces are free and would work like the two above.
- **GitHub Codespaces** can run the server version with the simulated controller for free for some hours a month ([devcontainer.json](../.devcontainer/devcontainer.json)). It is
  prepared and was never started.
- **A cloud computer that streams the picture** would cool the laptop, but a graphics card in the cloud is not free.

## 5. The replay that always works

| Address | What it does |
|---|---|
| `?ops=show` | Plays *The quiet bearing* by itself in under a minute: noticed, checked, planned, swapped, compared |
| `?ops=show&loop` | The same again and again, for a stand |
| `?ops=show&scenario=two-at-once` | Another story: `late-truck`, `lying-sensor`, `empty-night`, `filler`, `city-water` |
| `?demo&replay` | Two Futures without a server |

The show is not a film: the agents really calculate it, with the same random numbers every time. So it always ends the same way.

Without internet: `Start-Control-Room.cmd` starts the local version. Once installed it needs no connection.
