"""What would make a campaign's plan flow easier to read, told to the agent that wrote it.

The Console draws every card of a flow, first in the setup chat and then on the Plan tab, so a long flow is a long
drawing and one copied from the play looks like every other campaign's. Neither is an error: ``validate campaign`` and
``plan-save`` accept the flow and answer with these notes (format and guide: the oma-campaigns skill's
``references/plan-flow.md``).
"""

from pathlib import Path

#: Set-up, the work, the owner's approval and what follows fit in this many cards. A larger team has a card for each
#: agent and one for the approval; the analyst OMA adds to every campaign only measures, and needs none.
EASY_CARDS = 6
#: Set-up happens once, so it stays a small part of the drawing.
SETUP_CARDS = 2


def _steps(flow: object) -> list[dict]:
    steps = flow.get("steps") if isinstance(flow, dict) else None
    return [step for step in steps if isinstance(step, dict)] if isinstance(steps, list) else []


def _words(value: object) -> str:
    return " ".join(str(value or "").lower().split())


def flow_notes(home: Path, campaign: dict) -> list[str]:
    """What to change in *campaign*'s flow, each as an instruction. Empty when it reads well."""
    from hermes_cli.oma_campaigns.kickoff import play_flow

    steps = _steps(campaign.get("flow"))
    if not steps:
        return ["The campaign has a plan but no flow. The owner decides on the campaign from it in the setup chat: write "
                "one from these plans (references/plan-flow.md)."] if campaign.get("plans") else []
    notes = []
    most = max(EASY_CARDS, len({step.get("agent") for step in steps} - {"analyst"}))
    if len(steps) > most:
        notes.append(f"The flow has {len(steps)} cards; the owner reads them at a glance, so keep it to {most} or fewer. "
                     "Fold small work into the card it belongs to: facts into the article, a check into what it checks, a "
                     "review that only shapes the next round into the card that picks the work.")
    setup = [step for step in steps if _words(step.get("when")) in ("first", "once")]
    if len(setup) > SETUP_CARDS:
        notes.append(f"{len(setup)} cards are set-up that happens once. Keep the ones that make something the owner sees or "
                     f"gives, {SETUP_CARDS} at most, and fold the rest into the first card of the loop.")
    stand_in = {_words(step.get("text")) for step in _steps(play_flow(home, campaign))}
    same = [str(step.get("title")) for step in steps if _words(step.get("text")) in stand_in]
    if len(same) * 2 >= len(steps):
        notes.append(f"{len(same)} of {len(steps)} cards say word for word what the play's short plan says for any brand: "
                     f"{', '.join(same)}. Write them from this campaign's own plan: what it picks, makes and ships here, "
                     "on which channels.")
    return notes
