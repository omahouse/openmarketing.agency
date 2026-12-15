import assert from "node:assert/strict";
import { test } from "node:test";

import { campaignWord } from "../app/onboarding/campaign-look";
import { teamAgents } from "../components/design-system/crew";
import { agentRole } from "../lib/onboarding-progress";

test("a campaign's agents take the design's mascots by role, the lead first and no two alike", () => {
  const orchestrator = "authority-pr__orchestrator";
  const ids = [orchestrator, "authority-pr__outreach-researcher", "authority-pr__pitch-writer", "authority-pr__publisher"];
  const team = ids.map((id) => ({ role: agentRole(id), lead: id === orchestrator }));
  assert.deepEqual(team.map(({ role }) => role), ["Orchestrator", "Outreach researcher", "Pitch writer", "Publisher"]);
  assert.deepEqual(teamAgents(team), ["blob", "stone", "cloud", "ball"]);

  // Two writers, and a role no pattern knows, still get mascots of their own.
  const crowded = [{ role: "Team lead", lead: true }, { role: "Writer", lead: false }, { role: "Copy editor", lead: false },
    { role: "Juggler", lead: false }];
  const names = teamAgents(crowded);
  assert.equal(names[1], "cloud");
  assert.equal(new Set(names).size, names.length);
});

test("a campaign's band word is a known short word, or the name's own longest word kept whole", () => {
  assert.equal(campaignWord("Pilot Recruitment & Activation"), "Recruit");
  assert.equal(campaignWord("Authority & Digital PR"), "PR");
  assert.equal(campaignWord("Partnerships"), "Partnerships");
});
