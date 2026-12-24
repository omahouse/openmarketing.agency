"""Turn an ElevenLabs Scribe or an AssemblyAI result into the kit's words.json. Both hear many languages.

usage: python -I scribe_words.py <scribe.json> <out words.json> [--source name]

scribe.json is the ELEVENLABS_TRANSCRIBE_AUDIO result (the bare ElevenLabs response, or Composio's wrapper around it):
  {"language_code", "text", "words": [{"text", "start", "end", "type": "word"|"spacing"|"audio_event",
                                       "speaker_id", "logprob"}]}
AssemblyAI: {"language_code", "words": [{"text", "start", "end", "confidence", "speaker"}]}, times in milliseconds
Output: {"source", "duration", "model", "segments": [{"s", "e", "text", "spk", "words": [{"w", "s", "e", "p", "spk"}]}],
         "events": [{"s", "e", "text"}], "speakers": [...]}
A segment ends at a speaker change or a pause of 1 s or more.
"""
import argparse, json, math, re, sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from said_numbers import plain_numbers  # noqa: E402

ap = argparse.ArgumentParser()
ap.add_argument("src"); ap.add_argument("out"); ap.add_argument("--source", default="")
a = ap.parse_args()

d = json.load(open(a.src))
for key in ("data", "response_data", "result"):       # Composio wraps the provider's answer
    while isinstance(d, dict) and key in d and isinstance(d[key], dict) and "words" not in d:
        d = d[key]
items = d.get("words") or []
if items and "type" not in items[0] and isinstance(items[0].get("end"), int) and items[0]["end"] > 50:       # AssemblyAI: whole milliseconds
    items = [{**it, "start": it["start"] / 1000, "end": it["end"] / 1000, "speaker_id": it.get("speaker"), "p": it.get("confidence")} for it in items]; d["model"] = "assemblyai"
words, events = [], []
for it in items:
    kind = it.get("type", "word")
    if kind == "audio_event":
        events.append({"s": it.get("start"), "e": it.get("end"), "text": it.get("text", "").strip()})
    elif kind == "word" and it.get("text", "").strip():
        lp = it.get("logprob")
        words.append({"w": it["text"].strip(), "s": round(float(it["start"]), 2), "e": round(float(it["end"]), 2),
                      "p": round(math.exp(lp), 2) if isinstance(lp, (int, float)) else it.get("p"),
                      "spk": it.get("speaker_id")})


segments, cur = [], []
for w in plain_numbers(words):
    if cur and (w["spk"] != cur[-1]["spk"] or w["s"] - cur[-1]["e"] >= 1.0):
        segments.append(cur); cur = []
    cur.append(w)
if cur:
    segments.append(cur)
out = {"source": a.source or d.get("source", ""), "duration": words[-1]["e"] if words else 0, "model": d.get("model") or "scribe_v2",
       "language": d.get("language_code"), "speakers": sorted({w["spk"] for w in words if w["spk"]}),
       "events": events,
       "segments": [{"s": s[0]["s"], "e": s[-1]["e"], "spk": s[0]["spk"], "text": " ".join(w["w"] for w in s), "words": s}
                    for s in segments]}
json.dump(out, open(a.out, "w"), indent=0)
print(f"{len(words)} words, {len(segments)} segments, {len(out['speakers'])} speakers, {len(events)} audio events")
