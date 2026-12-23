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
import argparse, json, math, re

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

def plain_numbers(words):
    """A speech service writes "port 5,000" and "in 2,026". Ports, years and version-like numbers take no comma."""
    bare = lambda w: re.sub(r"\W", "", w["w"].lower()) if w else ""
    for i, w in enumerate(words):
        m = re.fullmatch(r"(\d{1,2}),(\d{3})(\W*)", w["w"])
        if not m:
            continue
        near = {bare(words[j]) for j in (i - 2, i - 1, i + 1) if 0 <= j < len(words)}
        number = int(m.group(1) + m.group(2))
        if near & {"port", "ports", "localhost"} or (1990 <= number <= 2049 and near & {"in", "since", "year", "by", "january", "december"}):
            w["w"] = m.group(1) + m.group(2) + m.group(3)
    return words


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
