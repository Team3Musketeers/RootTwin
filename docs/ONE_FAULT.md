# One Fault, Two Futures

## On the presentation laptop

Double-click **Start-Final.cmd** at the repository root. Keep its console open during the talk. It serves the built UI and runs the Python scenario locally on [port 8016](http://127.0.0.1:8016/?demo). If the server is already running, just open the link. Close the server with Ctrl+C. The regular Twin and Play features use their usual stack.

For a new laptop follow [the shared setup guide](LAST_WARNING.md). Run `py -3.11 demo.py --futures` on Windows or `python3.11 demo.py --futures` elsewhere. The first launch installs dependencies and builds the UI. After setup both demos work offline with the local server. For a rehearsal check use `demo.py --check` with the same Python command. To regenerate the earlier fallback cases in a developer environment, use `python -m roottwin.futures --export`.

## Three voices, one decision

1. **Operator** — Start on case A. “Every station has stopped. You have one mechanic. Where do you send them?” Select **Start incident**, offer **Show readings**, and click the juror’s pick. Let them be right.
2. **Engineer** — “Look at the arrows. The press is vibrating above nominal. Upstream buffers are full. Downstream stations have no input.” Show the graph and click **Locate part**. Explain that the catalogue maps the simulated fault to its component.
3. **Decision maker** — Select **Compare futures**. “We went back to the same instant, kept the mechanic and changed only the first stop.” Pause or scrub at the first green segment. Read the actual difference on screen. “Which route would you choose now?”

**Change choice** keeps the same case. **Restart** returns to its opening. **New incident** advances A → B → C. A correct pick is explicitly credited, with M1 first as the alternative. For a time-limited presentation use **Skip to end**. Try [forced offline replay](http://127.0.0.1:8016/?demo&replay) in advance. This still needs a local static server for the page and assets. A Vite preview of the built site also works without Python.

## What the evidence means

- A, B and C are selected bearing-wear simulations on M3 (press), M2 (CNC) and M4 (welding robot). They use seeds 7, 19 and 31. They illustrate the method and cannot establish accuracy or savings in a plant.
- The local endpoint computes all six choices on loading a case. The offline JSON contains those same precomputed results. The UI labels the source. The animated factory illustrates the incident. The Python model supplies all displayed measurements and comparison KPIs.
- A line runs for 25 simulated minutes, then wear develops for 120 minutes. At minute 170, sensor thresholds and the existing propagation graph infer the station. This mode does not run the live Isolation Forest. The injected fault is used to check the result and select the CAD component. No component-level inference is claimed.
- From that checkpoint each simulation copies the full engine state and dispatches W1. An incorrect choice means an inspection followed immediately by dispatch to the cause. Both routes include travel, simulated lockout and repair. No competing breakdowns or other mechanics. The clock starts at dispatch. Downtime is the change in the line engine’s line_down_min counter. First good part is the first increment in parts_ok. The comparison stops at 90 simulated minutes.
- In case A, visiting M6 first produces 24 good parts with 63 minutes down. Direct dispatch produces 36 with 51 minutes down. These numbers apply to this one comparison. Do not quote them as a return on investment or an average.
- Run `python -m pytest -q tests/test_futures.py` and `npm.cmd --prefix frontend test` after editing. The replay must match the current simulation for all 18 choices.
