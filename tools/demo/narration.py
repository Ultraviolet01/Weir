# Voice-over for the demo: speaks every on-screen caption (the same words the viewer reads) with Piper,
# and writes how long each one takes, so the recorder can hold each caption for its full narration.
# Usage: python3 tools/demo/narration.py <output dir>
#   Needs piper-tts (pip install piper-tts) and the voice files, which are not in git (63 MB):
#   python3 -m piper.download_voices en_US-lessac-medium --download-dir tools/demo/voices
import json, os, re, sys, wave
from piper import PiperVoice
from piper.config import SynthesisConfig
HERE = os.path.dirname(os.path.abspath(__file__))
out = sys.argv[1]
os.makedirs(out, exist_ok=True)
src = open(os.path.join(HERE, "demo.cjs"), encoding="utf8").read()
captions = [m.replace("**", "") for m in re.findall(r'await cap\("((?:[^"\\]|\\.)*)"', src)]
SAY = {"USDC": "U S D C", "PDF": "P D F", "AI": "A I", " + ": " plus ", " = ": " equals ", "Ltd": "limited", "UTC": "U T C"}
def speakable(t):
    for k, v in SAY.items(): t = t.replace(k, v)
    return t.replace("\\'", "'")
voice = PiperVoice.load(os.path.join(HERE, "voices", "en_US-lessac-medium.onnx"))
index = {}
for i, text in enumerate(captions):
    wav = os.path.join(out, f"cap-{i:02d}.wav")
    with wave.open(wav, "wb") as w:
        voice.synthesize_wav(speakable(text), w, syn_config=SynthesisConfig(length_scale=0.8))
    with wave.open(wav) as w:
        index[text] = round(w.getnframes() / w.getframerate(), 2)
json.dump(index, open(os.path.join(out, "narration.json"), "w"), indent=1)
print(f"{len(index)} captions voiced; longest {max(index.values()):.1f}s, total {sum(index.values()):.0f}s")
