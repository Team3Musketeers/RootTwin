# RootTwin · The Last Warning

See [Factory views and CNC experiments](FACTORY.md) for the new controls, data and physical references.

## Quick start on a teammate's laptop

Use a current checkout of main. First launch needs internet access for Python and npm packages. Install 64-bit Python 3.11 and Node.js 22 or 24 with npm. For the 3D view use a hardware-accelerated WebGL 2 browser.

On Windows, double-click **Start-Last-Warning.cmd**. To prepare and test without opening a browser, open PowerShell at the repository root and run the first command below. The second starts the presentation.

```powershell
py -3.11 demo.py --check
py -3.11 demo.py
```

On macOS or Linux use `python3.11` instead of `py -3.11`. Install the matching venv package on Linux if needed. The launcher creates a separate `.demo-venv`, installs the demo requirements and builds the UI. Keep the terminal open. The launcher opens [The Last Warning](http://127.0.0.1:8026/?warning). Switch to [One Fault, Two Futures](http://127.0.0.1:8026/?demo) from the header. Use one browser tab in full screen and let the robot meshes finish loading before presenting. Stop the server with Ctrl+C.

The standalone demos use local assets and inference. Neither needs the raw parquet file, Docker, a cloud key or a broker. Use the [full app instructions](../README.md#run-the-whole-product) for the live operator and multiplayer features. The earlier Two Futures demo uses a different station layout.

### Troubleshooting

- Complete the preflight online before leaving for the venue. If the default port is busy, use `py -3.11 demo.py --port 8030`. To suppress browser launch add `--no-browser`.
- Restart after a pull. Source changes trigger a rebuild. For an old developer checkout with incompatible frontend packages, run `npm ci --prefix frontend --no-audit --no-fund` and relaunch. This replaces that checkout's installed frontend packages.
- If a OneDrive file is missing, make the project available offline. The checked-in input is `roottwin/sim_v1_demo.npz`. The loader verifies its checksum. A missing or damaged copy must be restored from Git.
- Maintainers can reproduce the bundle with `python -m scripts.pack_warning` in the full development environment with the reviewed original `data/processed/sim_v1.parquet`. The exporter checks the source digest and exact round-trip of every reading. It stores sensor values as integer thousandths, down flags and the first-stop codes. It contains no predictions or trained model.

## A short live walkthrough

1. Begin with the default threshold **65**. Shift **102** is a deliberately selected example from the held-out group. Say “One chance in eight hours. Name the first station to stop while there is still time to act.” Invite a second choice between **100 and 199**. The other IDs trained the model.
2. **Run shift**. Pause to inspect the trace, select a different station or signal, or drag the timeline back through released readings. **Resume** returns to the latest released reading. Times are elapsed hours and minutes from the start of the shift. The small traces show up to the last 40 readings on independent scales.
3. At **03:54** the call is M4, welding. Its recorded current is **17.71 A** against **14.85 A** for the first 15-minute median. Click **Test with current held at reference**. The last three scores change from **67.5 / 73.9 / 86.6** to **39.7 / 41.2 / 50.2**. This is a sensitivity test. Changing that channel does not establish the physical cause.
4. **Simulate a stop at M4**. Each gold block is a queued part. In this separate model, three queues fill and two empty. At +15 min the other stations are blocked or starved. Do not describe this as the archived future.
5. **Reveal the outcome**. M4 was first down at **04:26**, with code MOTOR_OVERCURRENT. The warning preceded the recorded stop by **32 minutes**. The model named the machine and time window. It did not predict a specific fault code. Click **Call** and **First stop** to compare the recorded readings.
6. **Compare first visits**. The same choice ties. Pick M2 to compare a detour with going straight to M4. At +90 minutes the simplified model produces **15 versus 21 good parts**. This does not quantify savings in the archive or in a factory.
7. **Evidence** shows every shift. The legend counts held-out shifts. Open **195** for a late M3 alert after M2 stopped, **157** for a false alarm, **198** for a quiet shift, **196** for a warning outside the 45-minute window, or **181** for simultaneous first stops. After exploring score thresholds, reset to **65** and load a fresh shift. An existing recorded forecast keeps its original threshold.

## What was measured

The source is the team's simulated SimPy v1 archive. Each of 200 shifts has 480 minutes and six stations. The archive's sequence is feeder, CNC mill, drill, welding robot, inspection and packaging. The scene illustrates that sequence. Geometry, spacing and joint motion are illustrative. Only the recorded sensor numbers and stop labels come from the archive.

A deterministic Extra Trees classifier fits shifts 000–099 locally. It learns from alternate pre-stop minutes after the 15-minute reference period. The target is a first stop at that station in the next 45 minutes. Inputs are five-minute means relative to per-station reference medians and their ten-minute changes for vibration, temperature, current and cadence. Scores are uncalibrated. Current output must be positive and recent cadence must be at least half its reference. A call requires three consecutive qualifying scores from the same station. The first call wins, with ties resolved by the largest minimum score, then station order.

For responsive playback, the server precomputes scores from the sensor arrays. The cut is independent of the stop label. It recomputes the call on just the released prefix before returning it. The browser gets no later readings or outcome labels from that scan. The server keeps the latest 256 tickets in memory. The separate evidence page intentionally exposes the full results. This is a retrospective evaluation on simulated data explored by the team. It is neither tamper-proof nor a prospective plant trial.

At the default setting, 100 held-out shifts include 65 with one first stop, 34 without a stop and one simultaneous case. On single-first-stop shifts, 36 calls were timely and correct, 17 were too early, 10 missed or arrived at or after the stop, and 2 named the wrong station. Median lead on the 36 hits was 31 minutes. There was 1 false alarm on the 34 no-stop shifts. A five-minute vibration rule selected on training data scored 6 hits with 0 false alarms. Choosing the highest instantaneous vibration at the model's own alert time scored 10 hits with 1 false alarm. Threshold experiments on the held-out results are exploratory.

## Two different simulations

The optional stop projection uses the repository's simplified six-station Line engine after a 25-minute warm-up, with five places per buffer. It stops the flagged station. The dispatch comparison starts a separate Line, injects the revealed fault at the recorded station, waits through the fault ramp and 25 additional minutes, then forks identical copies for each possible first visit. A qualified worker starts at M1. A wrong first visit is followed by a direct visit to the known cause. The observed archive is never rewritten. No prevented stops, monetary return or safety certification is implied.

## Checks

Use `demo.py --check` with the Python command above. For development, run `npm --prefix frontend test` and `python -m pytest tests/test_warning.py tests/test_futures.py` in the project test environment. The full repository suite needs additional optional packages. In the presentation browser, rehearse both a success and a miss, check the sensor challenge, and reset the threshold before presenting.
