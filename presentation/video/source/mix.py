"""Mux the recorded take with the narration (placed at the recorded cue times) and write French subtitles.

python mix.py <video_dir> <out_dir>
"""
import json
import os
import subprocess
import sys
from pathlib import Path

vdir, out = Path(sys.argv[1]), Path(sys.argv[2])
out.mkdir(parents=True, exist_ok=True)
ff = os.environ.get("FFMPEG", "ffmpeg")                    # with libx264
ffa = os.environ.get("FFMPEG_AUDIO", ff)                    # with the loudnorm filter, in case the first one is old
take = json.loads((vdir / "cues.json").read_text(encoding="utf-8"))
cues, total = take["cues"], take["total"]

args = [ffa, "-y", "-loglevel", "error"]
for c in cues:
    args += ["-i", str(vdir / "audio" / f"{c['id']}.wav")]
chains, labels = [], []
for i, c in enumerate(cues):
    ms = int(round(c["t"] * 1000))
    chains.append(f"[{i}:a]aresample=48000,highpass=f=90,adelay={ms}:all=1[a{i}]")
    labels.append(f"[a{i}]")
chains.append(f"{''.join(labels)}amix=inputs={len(cues)}:normalize=0,apad,atrim=0:{total:.3f},"
              f"acompressor=threshold=-20dB:ratio=2.5:attack=8:release=200,loudnorm=I=-16:TP=-1.5:LRA=11,"
              f"aformat=channel_layouts=stereo[aout]")
mp4 = out / "RootTwin_demo.mp4"
sound = vdir / "sound.wav"
subprocess.run(args + ["-filter_complex", ";".join(chains), "-map", "[aout]", "-ar", "48000", str(sound)], check=True)
args = [ff, "-y", "-loglevel", "error", "-i", str(vdir / "demo_video.mp4"), "-i", str(sound), "-map", "0:v", "-map", "1:a",
         "-vf", "scale=in_range=pc:out_range=tv:in_color_matrix=bt601:out_color_matrix=bt709,format=yuv420p",
         "-c:v", "libx264", "-preset", "slow", "-crf", "21", "-profile:v", "high", "-level", "4.1",
         "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "mpeg",
         "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-movflags", "+faststart", "-shortest", str(mp4)]
subprocess.run(args, check=True)


def ts(t):
    h, r = divmod(t, 3600)
    m, s = divmod(r, 60)
    return f"{int(h):02d}:{int(m):02d}:{int(s):02d},{int(round((s - int(s)) * 1000)):03d}"


srt = []
for n, c in enumerate(cues, start=1):
    srt.append(f"{n}\n{ts(c['t'])} --> {ts(c['t'] + c['dur'] + 0.4)}\n{c['cap'] or c['say']}\n")
(out / "RootTwin_demo.fr.srt").write_text("\n".join(srt), encoding="utf-8")
print(mp4, f"{mp4.stat().st_size / 1e6:.1f} MB", f"{total:.1f} s")
