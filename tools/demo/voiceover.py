# Lays the caption narration onto the finished video, on the same clock as the cut.
# Usage: python3 tools/demo/voiceover.py <recording dir> <narration dir> <out.mp4>
#   <recording dir> holds the raw recording (rec/*.webm), cues.json and marks.json from tools/demo/demo.cjs.
#   <narration dir> holds the cap-NN.wav files and narration.json from tools/demo/narration.py.
import glob, json, os, re, subprocess, sys
run, narr, out = sys.argv[1:4]
HERE = os.path.dirname(os.path.abspath(__file__))
S1, SW, S2 = 3.3, 2.2, 3.2  # cut speeds: before the Reactive wait, the wait card, and after it
cues = json.load(open(os.path.join(run, "cues.json")))
marks = json.load(open(os.path.join(run, "marks.json")))
rec = glob.glob(os.path.join(run, "rec", "*.webm"))[0]
src = open(os.path.join(HERE, "demo.cjs"), encoding="utf8").read()
captions = [m.replace("**", "") for m in re.findall(r'await cap\("((?:[^"\\]|\\.)*)"', src)]
A = marks["waitStart"] / 1000
C = A + 8
D = marks["waitEnd"] / 1000
def out_t(t):
    if t <= A: return t / S1
    if t <= C: return A / S1 + (t - A) / SW
    return A / S1 + (C - A) / SW + (t - D) / S2
total_raw = float(subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", rec]).decode())
OUT_DUR = out_t(D) + (total_raw - D) / S2
inputs, filt, labels = [], [], []
for k, c in enumerate(cues):
    idx = captions.index(c["text"])
    wav = os.path.join(narr, f"cap-{idx:02d}.wav")
    ms = int(out_t(c["t"] / 1000) * 1000)
    inputs += ["-i", wav]
    filt.append(f"[{k+1}:a]adelay={ms}|{ms},aresample=44100[a{k}]")
    labels.append(f"[a{k}]")
filt.append("".join(labels) + f"amix=inputs={len(labels)}:normalize=0,volume=1.4,atrim=0:{OUT_DUR:.3f},asetpts=N/SR/TB[vo]")
video = (f"[0:v]trim=0:{A},setpts=(PTS-STARTPTS)/{S1}[vseg0];[0:v]trim={A}:{C},setpts=(PTS-STARTPTS)/{SW}[vseg1];"
         f"[0:v]trim={D},setpts=(PTS-STARTPTS)/{S2}[vseg2];[vseg0][vseg1][vseg2]concat=n=3:v=1:a=0,fps=25,scale=1280:720[v]")
cmd = ["ffmpeg", "-y", "-loglevel", "error", "-i", rec] + inputs + ["-filter_complex", video + ";" + ";".join(filt),
       "-map", "[v]", "-map", "[vo]", "-c:v", "libx264", "-crf", "30", "-preset", "slow", "-pix_fmt", "yuv420p",
       "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", out]
r = subprocess.run(cmd, capture_output=True, text=True)
if r.returncode:
    print(r.stderr[-1500:]); sys.exit(1)
print(f"wrote {out}: {len(cues)} captions narrated, {OUT_DUR:.1f}s")
