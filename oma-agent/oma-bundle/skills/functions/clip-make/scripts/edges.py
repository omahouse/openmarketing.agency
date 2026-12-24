"""What a clip's first and last words must not do, and the words that go out of date. Used by picks_check.py and film_check.py."""
import re, sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from letters import UNSPACED, plain, script  # noqa: E402


def norm(s):
    return [w for w in (plain(x).replace("$", "") for x in s.replace("-", " ").split()) if w]


def same_edge(said, heard, last=False):
    """Do the words of the pick stand at this edge of the clip? Without spaces between words the letters are compared."""
    if not heard or not any(script(c) in UNSPACED for w in heard for c in w):
        return said[-3:] == heard[-3:] if last else said[:3] == heard[:3]
    a, b = "".join(said), "".join(heard); return len(a) >= 4 and (b.endswith(a[-12:]) if last else b.startswith(a[:12]))


OPENERS = {"so", "and", "but", "because", "then", "also", "that", "this", "it", "they", "he", "she", "which",
           "yeah", "right", "okay", "ok", "anyway", "now"}
REF = re.compile(r"^(as i (said|mentioned)|like i said|as we saw|that's why|this is why|which)\b", re.I)
# Words that go out of date. They need a proof line in "still_true" (what today's brand page says).
DATED = re.compile(r"\b(coming soon|wait ?list|early access|working on (it|this)|we('ll| will| might)( \w+)? (add|launch|release|support)|"
                   r"only support|not (yet|available)|beta|next (week|month|version)|latest version|free (trial|plan)|discount|"
                   r"(\$ ?\d[\d.,]*|\d+ (dollars|euros)) ?(a|per|each|every|/) ?(month|year|user|seat|mo)|our (price|pricing|plans?))\b", re.I)
HYPE = re.compile(r"(won't believe|insane|mind.?blow|game.?changer|#|[\U0001F300-\U0001FAFF])", re.I)
