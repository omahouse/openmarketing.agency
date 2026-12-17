# Pick the voice

Pick one voice per brand, once, and use it in every video. Pick it in two steps: read what the voice engine says about each voice, then check samples. Never keep a voice only because it is the first one in a list.

If the owner names a voice, use it, and write what they said in `why`.

## 1. Find the voices you can use
Use the engine the campaign has, in this order: the brand's own voice connection; a text-to-speech tool that OMA or Composio connects; the kit's local engine (Kokoro) as the fallback.

Get the engine's own list of voices: its list tool or API, or its docs. Most engines give for each voice: a name and ID, gender, age, accent or language, a short description of the tone, a use case (narration, informative, conversational, characters, advertisement, social media), and often a sample clip. The kit's local engine lists its voices with language, gender and a quality grade (`kokoro-js`, `VOICES`).

If the engine gives no descriptions, go straight to step 3 with 4–6 voices in the audience's language.

## 2. Read the descriptions: what a tutorial voice needs
- Made for narration, explaining, teaching, e-learning, news or informative use. Not characters, trailers, ASMR, whispering, hype, or "quirky", "sassy" or "aggressive" voices.
- The accent and language of the audience: the brand's market. For a mixed or global market, a neutral American or British English voice.
- An adult voice with a calm, clear delivery. A warm or neutral tone that fits the brand voice in the brand files.
- Allowed for commercial use on the plan the campaign uses.

Keep the 3 voices that fit best.

## 3. Check samples
For each of the 3, get two clips: the engine's own sample (often free), and one test line made with that voice, with the brand and a control name in it (a few cents), for example "Tallyloop makes team expenses easy. Click New expense, then choose the receipt."

Check each clip with the kit: `.venv/bin/python -I words.py <clip> <out.json>` gives the words the clip says and their times.
- Clear: the words match the line, and the brand name is heard (or a close spelling). Add a `say` respelling and try again once if it is not.
- Pace: 140–175 words a minute before the kit sets the pace. A faster voice is slowed and sounds stretched.
- Clean: no long gaps, clipped words, noise or other voices in the clip.

Keep the clearest voice; then the one with the right pace; then the best description fit. If none is clear, take the next 3 from step 2.

## 4. The fallback
From the local engine, pick a voice with the same gender and accent as the chosen voice and the best quality grade.

## In look.json
`voice`: `engine`, `via`, `voice_id`, `model`, `seed`, `wpm` (about 155), `why` (the description words that fit, and the sample checks: match and words a minute), and `fallback` (`engine`, `voice`, `speed`, `why`).
