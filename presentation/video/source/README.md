# Demo video: how it is made

`../RootTwin_demo.mp4` (1080p30, French narration) and `../RootTwin_demo.fr.srt` are shot in the Control room itself, *The quiet bearing* in French,
not screen-captured: `vt.js` gives the page a virtual clock (requestAnimationFrame, timers, `performance.now`,
`Date.now`, CSS animations), so every frame is rendered at full quality whatever the GPU speed.
All prices in the film belong to the simulation. The results card says so.

1. Start the page on port 5199: `cd frontend; npm run dev -- --port 5199`, or set `URL` to where it runs. No server is needed.
2. Start headless Chrome with remote debugging on port 9333 (`--headless=new --remote-debugging-port=9333
   --use-angle=d3d11 --enable-gpu --ignore-gpu-blocklist --window-size=1920,1080`).
3. Narration (Windows voice "Hortense"): `powershell -File tts.ps1 -dir <this folder>`, then update `durations.json`.
4. Rehearse: `DRY=1 SNAPDIR=<folder> node scenes.mjs <this folder>`, a minute, takes one picture per spoken line. Look at them.
5. Record: `node scenes.mjs <this folder>`, about a quarter of an hour on a laptop. Do not edit the page meanwhile, it would reload.
   Set `FFMPEG` to an ffmpeg with libx264 if it is not on the PATH.
6. Mix: `python mix.py <this folder> ..` writes the MP4 and the subtitles. Needs the `loudnorm` filter: `FFMPEG_AUDIO` may name a second ffmpeg that has it.

The clicks and captions are in `scenes.mjs`, the spoken lines in `lines.json`, the title, results and end cards in `overlay.js`.
If a number of *The quiet bearing* changes, change it in `lines.json` and in the results card as well.
