"""Build the input for the claim check (claim-check.md), and split its verdicts.

Usage:
  python3 -I claimcheck.py pack <input.json> <output.json> [--id ID]   prints one pack
  python3 -I claimcheck.py pack-many <manifest.json> <packs.json>     manifest: [{"id", "input", "output"}]
  python3 -I claimcheck.py split <verdicts.json> <dir>                 writes <dir>/<id>.verdict.json

A pack holds only what the checker may see: brand, the named items, and each draft's public text,
claims and derived numbers. Not the voice samples, the brief's idea, the angle or the writer's 'why'.
"""
import importlib.util
import json
import os
import sys

_spec = importlib.util.spec_from_file_location("gates", os.path.join(os.path.dirname(os.path.abspath(__file__)), "gates.py"))
gates = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(gates)


def pack(inp, out, pid):
    inp = inp.get("input", inp)
    named = set((inp.get("brief") or {}).get("material_ids") or [])
    items = [{k: m.get(k) for k in ("id", "kind", "text", "source", "permission")}
             for m in inp.get("material") or [] if not named or m.get("id") in named]
    drafts = []
    if out.get("function") in ("article-write", "article-refresh"):
        a = out.get("article") or {}
        secs = [("title", a.get("title")), ("description", a.get("meta_description")), ("h1", a.get("h1")),
                ("answer", a.get("answer")), ("disclosure", a.get("disclosure")), ("body", a.get("body_md"))]
        secs += [(f"faq {i + 1}", f"Q: {f.get('q')}\nA: {f.get('a')}") for i, f in enumerate(a.get("faq") or [])]
        text = "\n\n".join(f"[{w}]\n{t}" for w, t in secs if t)
        items = [{k: m.get(k) for k in ("id", "kind", "text", "source", "permission", "source_kind", "checked")}
                 for m in inp.get("material") or [] if not named or m.get("id") in named]
        site = inp.get("site") or {}
        return {"id": pid, "date": site.get("date"), "brand": inp.get("brand"), "author": inp.get("author"),
                "reader": (inp.get("brief") or {}).get("reader"), "query": (inp.get("brief") or {}).get("query"),
                "site_pages": [{"url": x.get("url"), "title": x.get("title")} for x in site.get("pages") or []], "items": items,
                "drafts": [{"label": "A", "text": text, "claims": a.get("claims") or [], "derived": a.get("derived") or []}]}
    if out.get("function") == "answer-write":
        # One reply, not drafts. Its claims may cite the thread (id "thread"), so the checker sees what the asker wrote.
        t = inp.get("thread") or {}
        said = "\n\n".join(x for x in (t.get("title"), t.get("body")) if x)
        if said:
            items = [{"id": "thread", "kind": "thread", "text": said, "source": "the thread being answered",
                      "permission": True}] + items
        if out.get("status") != "ok" or not (out.get("text") or "").strip():
            raise ValueError("no answer to check: the writer skipped this thread")
        return {"id": pid, "brand": inp.get("brand"), "items": items,
                "drafts": [{"label": "A", "text": f"[text]\n{out['text'].strip()}", "claims": out.get("claims") or [],
                            "derived": out.get("derived") or []}]}
    for d in out.get("drafts") or []:
        text = "\n\n".join(f"[{where}]\n{t}" for where, t in gates.draft_texts(out.get("function"), d) if t)
        drafts.append({"label": d.get("label"), "text": text, "claims": d.get("claims") or [],
                       "derived": d.get("derived") or []})
    pk = {"id": pid, "brand": inp.get("brand"), "items": items, "drafts": drafts}
    if out.get("function") == "comment-reply" and inp.get("post"):
        pk["items"] = [{"id": "post", "kind": "post", "text": inp["post"].get("text"), "source": "the founder's own published post",
                        "permission": True}] + items
        pk["comment"] = (inp.get("comment") or {}).get("text")
    return pk


def main():
    cmd = sys.argv[1] if len(sys.argv) > 1 else ""
    if cmd == "pack":
        pid = sys.argv[sys.argv.index("--id") + 1] if "--id" in sys.argv else "P1"
        print(json.dumps(pack(json.load(open(sys.argv[2])), json.load(open(sys.argv[3])), pid), indent=1, ensure_ascii=False))
    elif cmd == "pack-many":
        man = json.load(open(sys.argv[2]))
        packs = [pack(json.load(open(m["input"])), json.load(open(m["output"])), m["id"]) for m in man]
        json.dump(packs, open(sys.argv[3], "w"), indent=1, ensure_ascii=False)
        print(f"{len(packs)} packs -> {sys.argv[3]}")
    elif cmd == "split":
        os.makedirs(sys.argv[3], exist_ok=True)
        vs = json.load(open(sys.argv[2]))
        for v in vs if isinstance(vs, list) else [vs]:
            json.dump(v, open(os.path.join(sys.argv[3], f"{v['id']}.verdict.json"), "w"), indent=1, ensure_ascii=False)
        print(f"{len(vs) if isinstance(vs, list) else 1} verdicts -> {sys.argv[3]}")
    else:
        print(__doc__)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
