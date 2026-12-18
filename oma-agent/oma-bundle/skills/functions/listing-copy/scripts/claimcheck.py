"""Build the input for the claim check (references/claim-check.md), and split its verdicts.

Usage:
  python3 -I claimcheck.py pack <input.json> <output.json> [--id ID]   prints one pack
  python3 -I claimcheck.py pack-many <manifest.json> <packs.json>     manifest: [{"id", "input", "output"}]
  python3 -I claimcheck.py split <verdicts.json> <dir>                 writes <dir>/<id>.verdict.json

A pack holds only what the checker may see: brand, the approved deck (for a fit), the named items, and each draft's
public text and claims. Not the directory's rules, the brief's angle or the writer's 'why'.
"""
import json
import os
import sys

sys.dont_write_bytecode = True  # no __pycache__ inside the skill folder
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import gates_listing as gates  # noqa: E402  (the gates next to this script)


def pack(inp, out, pid):
    inp = inp.get("input", inp)
    job = (inp.get("listing") or {}).get("job")
    named = set((inp.get("brief") or {}).get("material_ids") or [])
    items = [{k: m.get(k) for k in ("id", "kind", "text", "source", "permission")}
             for m in inp.get("material") or [] if not named or m.get("id") in named]
    drafts = []
    for d in out.get("drafts") or []:
        text = "\n\n".join(f"[{where}]\n{t}" for where, t in gates.draft_texts(job, d) if t)
        drafts.append({"label": d.get("label"), "text": text, "claims": d.get("claims") or [],
                       "derived": d.get("derived") or []})
    result = {"id": pid, "job": job, "brand": inp.get("brand"), "items": items, "drafts": drafts}
    if job == "fit":
        result["deck"] = inp.get("deck")
    return result


def main():
    cmd = sys.argv[1] if len(sys.argv) > 1 else ""
    if cmd == "pack":
        pid = sys.argv[sys.argv.index("--id") + 1] if "--id" in sys.argv else "P1"
        with open(sys.argv[2], encoding="utf-8") as f, open(sys.argv[3], encoding="utf-8") as g:
            print(json.dumps(pack(json.load(f), json.load(g), pid), indent=1, ensure_ascii=False))
    elif cmd == "pack-many":
        with open(sys.argv[2], encoding="utf-8") as f:
            man = json.load(f)
        packs = []
        for m in man:
            with open(m["input"], encoding="utf-8") as f, open(m["output"], encoding="utf-8") as g:
                packs.append(pack(json.load(f), json.load(g), m["id"]))
        with open(sys.argv[3], "w", encoding="utf-8") as f:
            json.dump(packs, f, indent=1, ensure_ascii=False)
        print(f"{len(packs)} packs -> {sys.argv[3]}")
    elif cmd == "split":
        os.makedirs(sys.argv[3], exist_ok=True)
        with open(sys.argv[2], encoding="utf-8") as f:
            vs = json.load(f)
        vs = vs if isinstance(vs, list) else [vs]
        for v in vs:
            with open(os.path.join(sys.argv[3], f"{v['id']}.verdict.json"), "w", encoding="utf-8") as f:
                json.dump(v, f, indent=1, ensure_ascii=False)
        print(f"{len(vs)} verdicts -> {sys.argv[3]}")
    else:
        print(__doc__)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
