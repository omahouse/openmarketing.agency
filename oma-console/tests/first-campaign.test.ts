import assert from "node:assert/strict";
import test from "node:test";

import { splitAbout } from "@/lib/chat-about";
import { afterStep, beforeStep, currentStep, guidedCampaign, guidePrefix, placeSteps, planIdeas, readGuide, type Guide } from "@/lib/first-campaign";

const chat = "0f8fad5b-d9cb-469f-a165-70867728950e";
const flow = (goal: string) => ({
  goal, steps: [
    { title: "Listings", text: "Finds the directories.", agent: "researcher", glyph: "baseline", when: "First" },
    { title: "You approve", text: "Nothing goes out until you say yes.", agent: "you", glyph: "approve" },
    { title: "Copy", text: "Writes each listing.", agent: "writer", glyph: "draft" },
    { title: "Checks", text: "Checks the listings.", agent: "researcher", glyph: "results" },
  ],
});
const saved = {
  id: "listings", name: "Public Directory Listings", description: "", orchestrator: "listings__orchestrator",
  agentIds: ["listings__orchestrator", "listings__writer", "listings__researcher", "listings__analyst"],
};

test("the steps go one at a time and remember where in the chat each was shown", () => {
  let guide: Guide = { chat, campaign: "listings", shown: [0] };
  assert.equal(currentStep(guide), "plan");
  guide = afterStep(guide, "plan", 2);
  assert.deepEqual([currentStep(guide), guide.shown], ["agents", [0, 2]]);
  assert.equal(afterStep(guide, "plan", 5), guide, "a second press on the same step changes nothing");
  guide = afterStep(afterStep(guide, "agents", 1), "instructions", 3);
  assert.deepEqual([currentStep(guide), guide.shown], ["connect", [0, 2, 2, 3]], "a step never stands above the one before it");
  const started = afterStep(guide, "connect", 9);
  assert.deepEqual([currentStep(started), started.shown], ["connect", [0, 2, 2, 3, 9]], "finishing the last step is starting the campaign");
  assert.deepEqual(afterStep(started, "connect", 12).shown, [0, 2, 2, 3, 12], "started again after a stop");
  for (const each of [guide, started]) assert.deepEqual(readGuide(JSON.stringify(each)), each);
  assert.ok(JSON.stringify({ ...guide, campaign: "a".repeat(64), shown: Array(5).fill(9999) }).length <= 256, "fits a user mark");
});

test("going back shows the step before again, below what was said since, and never leaves the plan", () => {
  const guide: Guide = { chat, campaign: "listings", shown: [0, 2, 2, 3] };
  const back = beforeStep(guide, "connect", 5);
  assert.deepEqual([currentStep(back), back.shown], ["instructions", [0, 2, 5]]);
  assert.equal(beforeStep(back, "connect", 6), back, "a second press on the same step changes nothing");
  assert.deepEqual(afterStep(back, "instructions", 5).shown, [0, 2, 5, 5], "and on again from there");
  const plan: Guide = { ...guide, shown: [1] };
  assert.equal(beforeStep(plan, "plan", 4), plan);
  assert.deepEqual(beforeStep({ ...guide, shown: [0, 2, 2, 3, 9] }, "connect", 9).shown, [0, 2, 9], "from a campaign that was started and stopped again");
});

test("a guide that can't be read starts over instead of failing the page", () => {
  for (const value of [undefined, "", "no", "{}", JSON.stringify({ chat: "x", shown: [] }), JSON.stringify({ chat, shown: [0] }),
    JSON.stringify({ chat, campaign: "listings", shown: [] })]) assert.equal(readGuide(value), undefined, String(value));
  assert.deepEqual(readGuide(JSON.stringify({ chat, shown: [] })), { chat, shown: [] });
});

test("ideas are the plan's campaigns in the plan's order, with the ones already picked", () => {
  const campaigns = ["seo", "listings", "posts"].map((id) => ({ id, name: id, description: "", notice: id === "seo" ? "Costs money." : undefined }));
  const setup = [{ campaignId: "listings", card: "campaign-1", state: "installed" as const }];
  const ideas = planIdeas(campaigns, ["listings", "posts", "gone", "seo"], setup);
  assert.deepEqual(ideas.map(({ id, picked, notice }) => [id, picked, notice]), [["listings", true, undefined], ["posts", false, undefined], ["seo", false, "Costs money."]]);
});

test("each step stays where it was shown while the person and OMA go on talking", () => {
  const steps = [{ key: "pick", after: 0 }, { key: "plan", after: 1 }, { key: "running", after: Infinity }];
  const keys = (list: { key: string }[]) => list.map(({ key }) => key);
  const chat = (...ids: string[]) => ids.map((id) => ({ id, role: id.startsWith("u") ? "user" : "assistant" }));
  let placed = placeSteps(steps, chat());
  assert.deepEqual([placed.sent, keys(placed.now), keys(placed.last)], [0, ["pick"], ["plan", "running"]]);
  placed = placeSteps(steps, chat("u1", "a1", "u2", "a2"));
  assert.deepEqual([keys(placed.before("u1")), keys(placed.before("a1")), keys(placed.before("u2"))], [["pick"], [], ["plan"]]);
  assert.deepEqual([keys(placed.now), keys(placed.last)], [[], ["running"]]);
});

test("the play's short plan stands in until the campaign's own is written", () => {
  const early = guidedCampaign({ ...saved, playFlow: flow("Be found.") }, "planning");
  assert.deepEqual([early.plan?.own, early.plan?.flow.goal, early.running], [false, "Be found.", false]);
  const written = guidedCampaign({ ...saved, flow: flow("Get listed."), playFlow: flow("Be found."), installationState: "installed",
    lifecycleState: "paused" }, "installed");
  assert.deepEqual([written.plan?.own, written.plan?.flow.goal, written.running], [true, "Get listed.", false]);
  assert.equal(guidedCampaign({ ...saved, flow: { goal: 3 }, playFlow: flow("Be found.") }, "installed").plan?.own, false, "a broken plan never hides the step");
  const own = guidedCampaign(saved, "planning");
  assert.equal(own.plan, undefined);
  assert.deepEqual(own.team.map(({ role, does }) => [role, does]), [["Team lead", ""], ["Writer", ""], ["Researcher", ""]]);
});

test("the team is told in the order of the plan, each with its first job", () => {
  const { team } = guidedCampaign({ ...saved, playFlow: flow("Be found.") }, "planning");
  assert.deepEqual(team.map(({ role, does }) => [role, does]),
    [["Researcher", "Finds the directories."], ["Writer", "Writes each listing."], ["Team lead", ""]]);
});

test("OMA is told which step the owner sees, and the chat shows only their own words", () => {
  const picking = guidePrefix();
  const planning = guidePrefix("plan", { id: "listings", setup: "planning" });
  const installed = guidePrefix("agents", { id: "listings", setup: "installed" });
  assert.match(picking, /revise the plan/);
  assert.match(planning, /campaign `listings`.*its plan now.*`board\.py steer`.*don’t start it/);
  assert.match(installed, /its team now.*leave it stopped: I start it on the screen myself/);
  for (const prefix of [picking, planning, installed]) {
    assert.deepEqual(splitAbout(`${prefix}\n\nThree posts a week, please.`), { text: "Three posts a week, please." });
  }
});
