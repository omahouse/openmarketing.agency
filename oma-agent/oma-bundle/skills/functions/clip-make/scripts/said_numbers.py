"""Spoken English numbers as digits, for captions. Used by deepgram_pieces.py and scribe_words.py.

digits(words)          "eighty percent" is 80%, "twenty thousand" is 20,000, "four million dollars" is $4 million, "d two c" is D2C.
plain_numbers(words)   "port 5,000" is port 5000, "in 2,026" is in 2026.
words: [{"w", "s", "e", "p"}]. A merged word starts with its first word and ends with its last.

A number is written in digits only when all its words are one correct number. "Six, seven lakh" are two numbers (6, 7 lakh), and
"three fifty" can be 350 or 3.50: such words stay as they were said. A speech service that formats numbers itself makes "$6.07 lakh"
of the first one, so the kit asks for the plain words.
"""
import re

ONES = {w: i for i, w in enumerate("zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split())}
TENS = {w: 10 * i for i, w in enumerate("twenty thirty forty fifty sixty seventy eighty ninety".split(), 2)}
BIG = {"million", "billion", "trillion", "lakh", "lakhs", "crore", "crores"}
UNITS = BIG | {"percent", "k", "x", "kg", "kgs", "kilo", "kilos", "gram", "grams", "rupee", "rupees", "dollar", "dollars", "euro", "euros", "pound", "pounds", "am", "pm"}
SITES = {"com", "ai", "io", "dev", "org", "net", "co", "app", "in", "me", "xyz", "so"}
NUMBER = set(ONES) | set(TENS) | {"hundred", "thousand"}


def split(word):
    """("Twenty-five", ",") from "Twenty-five,"."""
    m = re.match(r"^(.*?)([.,!?;:…]*)$", word, re.S); return m.group(1), m.group(2)


def below_hundred(t, i):
    if i < len(t) and t[i] in TENS:
        return (TENS[t[i]] + ONES[t[i + 1]], i + 2) if i + 1 < len(t) and 1 <= ONES.get(t[i + 1], 0) <= 9 else (TENS[t[i]], i + 1)
    return (ONES[t[i]], i + 1) if i < len(t) and t[i] in ONES else (None, i)


def below_thousand(t, i):
    n, j = (1, i) if i < len(t) and t[i] == "hundred" else below_hundred(t, i)
    if n is not None and j < len(t) and t[j] == "hundred" and 1 <= n <= 99:
        k = j + 2 if t[j + 1:j + 2] == ["and"] else j + 1; r, k2 = below_hundred(t, k)
        return (n * 100 + r, k2) if r else (n * 100, j + 1)
    return n, j


def value(t):
    """The one number that these words are, as text; None when they are not one correct number."""
    if not t:
        return None
    if "point" in t:
        k = t.index("point"); a, b = value(t[:k]), t[k + 1:]
        return f"{a}.{''.join(str(ONES[x]) for x in b)}" if a and "." not in a and b and all(ONES.get(x, 10) < 10 for x in b) else None
    if len(t) >= 3 and all(ONES.get(x, 10) < 10 for x in t):         # one one nine
        return "".join(str(ONES[x]) for x in t)
    if len(t) in (2, 3) and t[0] in ("nineteen", "twenty"):          # twenty twenty six
        n, j = below_hundred(t, 1)
        if j == len(t) and n is not None and 10 <= n <= 99:
            return f"{19 if t[0] == 'nineteen' else 20}{n}"
    n, j = (1, 0) if t[0] == "thousand" else below_thousand(t, 0)
    if n is None:
        return None
    if j < len(t) and t[j] == "thousand":
        k = j + 2 if t[j + 1:j + 2] == ["and"] else j + 1; r, k2 = below_thousand(t, k)
        if r:
            n, j = n * 1000 + r, k2
        else:
            n, j = n * 1000, j + 1
        if j == len(t) and t[:2] == ["two", "thousand"] and 2001 <= n <= 2049:
            return str(n)                                            # two thousand twenty six
    return f"{n:,}" if j == len(t) else None


def digits(words):
    """The same words, with the numbers in digits."""
    W = [(*split(w["w"]), w) for w in words]; low = [a.lower() for a, _, _ in W]; n = len(W)
    out, i = [], 0

    def merged(a, b, text):
        ps = [w["p"] for w in words[a:b + 1] if w.get("p") is not None]
        return {**words[a], "w": text + W[b][1], "e": words[b]["e"], **({"p": min(ps)} if ps else {})}

    while i < n:                                                     # first the words that are not numbers: D2C, name.com
        if i + 2 < n and not W[i][1] and not W[i + 1][1]:
            if low[i + 1] == "two" and re.fullmatch("[bcdg]", low[i]) and re.fullmatch("[bcdg]", low[i + 2]):
                out.append(merged(i, i + 2, f"{low[i]}2{low[i + 2]}".upper())); i += 3; continue
            if low[i + 1] == "dot" and low[i + 2] in SITES and re.fullmatch(r"[a-z0-9-]+", low[i]):
                out.append(merged(i, i + 2, f"{low[i]}.{low[i + 2]}")); i += 3; continue
        out.append(words[i]); i += 1
    words = out; W = [(*split(w["w"]), w) for w in words]; low = [a.lower() for a, _, _ in W]; n = len(W)

    runs, i = [], 0                                                  # [first, last, its number or None, are digits wanted]
    while i < n:
        t = low[i].split("-")
        if not all(x in NUMBER for x in t) or t[0] in ("hundred", "thousand") and i and low[i - 1] in ("a", "few", "several", "couple", "per"):
            i += 1; continue
        j, toks = i, list(t)
        while not W[j][1] and j + 1 < n:
            nxt = low[j + 1].split("-")
            if all(x in NUMBER for x in nxt):
                j += 1; toks += nxt
            elif low[j + 1] in ("and", "point") and not W[j + 1][1] and j + 2 < n and low[j + 2].split("-")[0] in ONES.keys() | TENS.keys() \
                    and (low[j + 1] == "point" or toks[-1] in ("hundred", "thousand")):
                toks.append(low[j + 1]); j += 1
            else:
                break
        unit = low[j + 1] if j + 1 < n and not W[j][1] else ""
        v = value(toks)
        if v and re.fullmatch(r"(19|20)\d\d", v) and toks[0] in ("nineteen", "twenty") and (unit in UNITS or unit == "days"):
            v = None                                                 # "twenty twenty five percent" is 20 to 25, not the year 2025
        runs.append([i, j, v, bool(v) and (unit in UNITS or "." in v or len(v) > 1)]); i = j + 1
    for order in (runs[::-1], runs):                                 # "two to ten", "six, seven lakh": both parts look the same
        for r in order:
            for q in runs:
                near = q[0] == r[1] + 2 and low[r[1] + 1] in ("to", "or") and not W[r[1]][1] or q[0] == r[1] + 1 and W[r[1]][1] == ","
                if near and r[2] and q[2] and r[3] != q[3]:
                    r[3] = q[3] = True
    out, i = [], 0; at = {r[0]: r for r in runs if r[3]}
    while i < n:
        r = at.get(i)
        if not r:
            out.append(words[i]); i += 1; continue
        a, b, v, _ = r; free = lambda k: k + 1 < n and not W[k][1]
        if free(b) and low[b + 1] in ("percent", "x"):
            out.append(merged(a, b + 1, v + ("%" if low[b + 1] == "percent" else "x"))); i = b + 2; continue
        if free(b) and low[b + 1] in ("dollars", "dollar"):
            out.append(merged(a, b + 1, "$" + v)); i = b + 2; continue
        if free(b) and low[b + 1] in BIG and free(b + 1) and low[b + 2] == "dollars":
            out += [merged(a, b, "$" + v), merged(b + 1, b + 2, low[b + 1])]; i = b + 3; continue
        out.append(merged(a, b, v)); i = b + 1
    return out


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
