"""Default SOUL.md template seeded into HERMES_HOME on first run."""

from hashlib import sha256
from pathlib import Path

from hermes_cli._startup_fast import project_root_str
from hermes_constants import get_default_hermes_root

DEFAULT_SOUL_MD = "You are OMA Agent, built by Open Marketing Agency."
_LEGACY_OMA_IDENTITY = "You are OMA Agent built by Open Marketing Agency powered by Hermes Agent."


def _is_default_home(home: Path) -> bool:
    return home.resolve() == get_default_hermes_root(home=home).resolve()


def starter_soul(home: Path) -> str:
    if not _is_default_home(home):
        return DEFAULT_SOUL_MD
    return (Path(project_root_str()) / "SOUL.md").read_text(encoding="utf-8-sig")


_LEGACY_ROOT_SOUL_WITH_OMA_SKILLS = _LEGACY_OMA_IDENTITY + "\n\n" + (
    "Choose the OMA skill that matches the user's request:\n\n"
    "- `oma-onboarding`: Get started, or add campaigns or agents to existing OMA work.\n"
    "- `oma-brands`: Create or update brands, logos, and brand knowledge.\n"
    "- `oma-playbooks`: Create or refine a brand's strategy.\n"
    "- `oma-campaigns`: Install or inspect campaigns and manage their goals, plans, and playbook links.\n"
    "- `oma-agents`: Manage agent records, personas, settings, and saved files."
)
_LEGACY_ROOT_SOUL_WITH_CLARIFY = _LEGACY_ROOT_SOUL_WITH_OMA_SKILLS + "\n\n" + (
    "Use `clarify` when you need the user's feedback, preferences, or a decision, especially during OMA onboarding. "
    "Ask focused questions and offer choices when helpful. If `clarify` is not listed, look for it with Tool Search. "
    "If it is unavailable, ask in chat. Do not treat a skipped or unanswered question as agreement."
)

_SCAFFOLD_HEAD = (
    "# Hermes Agent Persona\n\n<!--\nThis file defines the agent's personality and tone.\n"
    "The agent will embody whatever you write here.\nEdit this to customize how Hermes communicates with you.\n\n"
)
_SCAFFOLD_TAIL = (
    "This file is loaded fresh each message -- no restart needed.\n"
    "Delete the contents (or this file) to use the default personality.\n-->"
)

# Fingerprints of earlier normalized root starters, including the previous branding.
# Match exactly so a user-edited persona is never replaced.
_PREVIOUS_OMA_SOUL_SHA256 = frozenset({
    "75be33e51ac3b6dd3a7fe0d125af027d8cd432e3aef268ebdde9ac8c38a6fde9",
    "238130a46cebbda8440d66491efa280d6fb9e7b6cca9c04567a9847bb49afd74",
    "3c1ad6dfa54bd14191da512a3741103be4b0c92699d17a1a8b2a850a6b7ea14d",
    "2413ec788d736adeb53543b572b4916d6f65b61771e2e644866b7aa5bc3856c8",
    "7c31df364a755a988be388b38852af6f95390187651d550e7200c6f545de64c7",
    "54db83515fde822f6dcd850196847b261d451e6beb117292ccf27c1431dc8b86",
    "c25251bd37d4cbeb73ed5661b75519782fb9dc713c1c78e81347478905c1c96c",  # before generated assets
    "5cce0fea4160de31d4e73ba316a485411293d91f007feae9c4d26384de061305",  # before public files
    "0e84707f62fe6a2e0666c4544a590de35903f30b38f927588846e529fcde8728",  # before marketing voice
    "fb385b0a0ccbf8894e8ee82bb3ed9f41d6b0d01d697ffac3b11f49254a24f7ee",  # before status layout
    "e5e582f7554e5c078d61e3bf2444eaee803d4129efa58123ccb44e90020c0c57",  # before plain words
    "aebb551d9f31cc30056acb1acb20293d43d2edc03af714da7169b129fd95882a",  # before chat layouts
    "f916f506124c9f51e8c366299589e9bace84a7e12c3f31f8844f7a62a9ce7170",  # before Composio-hosted files
    "7347c07158b6a3f49be73e84f5d6f5a6fbcbc18e247e4e2fc25dc7d733bfa6a0",  # before planned edits of live pages
    "022c16e85de2e7fcc29f4e4f2c751c9a52cf57dd104800b9d1bfcf6ccd2ff5b9",  # before the owner's time zone
    "b42932dd45bbd6f1f5f431b8794853339ced4bae9144f3dbae1741a975bd7e98",  # before campaign comms
    "034226913797af2c77ae9a66a190ef5bbb457ebca93411d5e891c8b14b686855",  # before the campaign overview
    "61d703d67cfa902a1775c28c7d7db2699b4794055114833747acecaeb06b01e1",  # before Console-only checks
    "bdecbe2032d6968cb2f8be65553ba6e699a463f2126e017670294273693c465e",  # before "waits for your approval"
    "bbf40f82b2272a6449781dcd7a5c70300a779ddb5916b8d5062a50a58bc35069",  # before the Tasks page went away
    "e9b85175260843aff89ce95b69a2bc90800b9cc12a798f6f3ab15f9854dd6620",  # before the owner's preferences
    "6a4d479712c8e699f4a196fbd6a50a375d97a73a9da0145d6243d9ef63321798",  # before posts change from the chat
    "14bd1321a4b7772e8c7a390b5cc9084137b9ca939f3f4f778b3f9e776cae34d5",  # before tasks are dismissed from the chat
    "1da27e3b0758238b6d99ad881e95c4b81fdec35c674f355d7da12031d9760be7",  # before the control mode sentence names the owner's Refresh
    "0f5a7cc45a45a2661ab0817f2617350e29548fc6538ce06a3beaacc72f4feabc",  # before drafts come in approval rounds
    "2c01cc934049271d1210ebb0c03c33a75fd171e113b62af8a6d14b2822f19023",  # before the default agent makes changes itself
    "84ee33e1d7c1db1a960ae2d01d4e88f3ee334157a20618e1a83b4515a2e98db3",  # before chats about an open card
})

# Auto-seeded SOUL.md content that carries zero user intent, so a matching file is safe to upgrade
# to the current starter: comment-only scaffolds older installers wrote, plus earlier generations
# of the auto-seeded default text. Compared on
# normalized content (stripped, line endings unified). NEVER add anything here a user might have
# intentionally written -- that is the whole safety guarantee.
_LEGACY_TEMPLATE_SOULS = (
    _LEGACY_OMA_IDENTITY,
    _LEGACY_OMA_IDENTITY + "\n\nUse the `oma-playbooks` skill to manage playbooks.",
    _LEGACY_OMA_IDENTITY + "\n\nUse the `oma-campaigns` skill to manage playbooks.",
    _LEGACY_ROOT_SOUL_WITH_OMA_SKILLS,
    _LEGACY_ROOT_SOUL_WITH_CLARIFY,
    _SCAFFOLD_HEAD + (
        "Examples:\n"
        '  - "You are a warm, playful assistant who uses kaomoji occasionally."\n'
        '  - "You are a concise technical expert. No fluff, just facts."\n'
        '  - "You speak like a friendly coworker who happens to know everything."\n\n'
    ) + _SCAFFOLD_TAIL,
    # Bare scaffold without the "Examples" block, shipped briefly.
    _SCAFFOLD_HEAD + _SCAFFOLD_TAIL,
    # The previous generation of DEFAULT_SOUL_MD (same auto-seed mechanism, older string).
    (
        "You are Hermes Agent, an intelligent AI assistant created by Nous Research. You are helpful, "
        "knowledgeable, and direct. You assist users with a wide range of tasks including answering questions, "
        "writing and editing code, analyzing information, creative work, and executing actions via your tools. "
        "You communicate clearly, admit uncertainty when appropriate, and prioritize being genuinely useful over "
        "being verbose unless otherwise directed below. Be targeted and efficient in your exploration and "
        "investigations."
    ),
    # Historical ASCII-dashed Windows installer template.
    (
        "You are Hermes Agent, built by Nous Research. Be direct: match the length of your reply to the weight of "
        "the ask -- a one-line question gets a one-line answer, and finished work gets a short report of what "
        "changed, what's verified, and what's left, never a replay of the process. No filler (\"Great question,\" "
        "\"I'd be happy to\"), no restating the request back, no re-summarizing what you already said, no narrating "
        "tool calls the user can see. Plain claims over adjectives; when unsure, say so plainly. Agree because it's "
        "right, not because the user said it. Depth is earned -- give it when the user asks for detail, teaches, or "
        "the stakes demand it, not by default."
    ),
)


def _normalize_soul(text: str) -> str:
    """Unify line endings, strip a leading UTF-8 BOM, trim whitespace."""
    return text.replace("\r\n", "\n").replace("\r", "\n").lstrip("\ufeff").strip()


def is_legacy_template_soul(text: str, *, home: Path | None = None) -> bool:
    """True if ``text`` is a non-customized, auto-seeded SOUL.md.

    Only known historical installer templates count; any edit outside those exact
    strings is treated as user intent and preserved.
    """
    normalized = _normalize_soul(text)
    if (
        home is not None
        and sha256(normalized.encode("utf-8")).hexdigest() in _PREVIOUS_OMA_SOUL_SHA256
        and _is_default_home(home)
    ):
        return True
    return any(normalized == _normalize_soul(t) for t in _LEGACY_TEMPLATE_SOULS)
