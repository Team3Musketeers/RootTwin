# Demo video: how it is made

`../RootTwin_demo.mp4` (1:51, 1080p30, French narration) and `../RootTwin_demo.fr.srt` are shot in the live 3D twin,
not screen-captured: `vt.js` gives the page a virtual clock (requestAnimationFrame, timers, `performance.now`,
`Date.now`, CSS animations), so every frame is rendered at full quality whatever the GPU speed.

1. Start the dev server (`cd frontend; npm run dev`) and the API without an LLM key, for the copilot's offline
   mode: `python -m uvicorn roottwin.api:app --port 8000`.
2. Start headless Chrome with remote debugging on port 9333 (`--headless=new --remote-debugging-port=9333
   --use-angle=d3d11 --enable-gpu --ignore-gpu-blocklist --window-size=1920,1080`).
3. Narration (Windows voice "Hortense"): `powershell -File tts.ps1 -dir <this folder>`, then update `durations.json`.
4. Record: `node scenes.mjs <this folder>` (about 12 min; `DRY=1 SNAPDIR=<dir>` runs without capturing).
   Set `FFMPEG` to an ffmpeg with libx264 if it is not on the PATH.
5. Mix: `python mix.py <this folder> ..` writes the MP4 and the subtitles.

The scene script, captions and camera moves are in `scenes.mjs`; the spoken lines and captions in `lines.json`;
the title, results and end cards in `overlay.js`.
