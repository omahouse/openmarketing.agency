/** The Console's shareable paths. oma-agent's tests expect the same strings (tests/hermes_cli/test_oma_console_links.py). */

import assert from "node:assert/strict";
import { test } from "node:test";

import {
  approvalPath, approvalsPath, assetEditHref, blockedTaskPath, campaignPath, chatPath, helpIssueUrl, previewPath,
} from "../lib/console-links";

test("each screen has the same path the agent builds", () => {
  assert.equal(approvalPath("newsletter", "a".repeat(32)), "/approvals/newsletter/" + "a".repeat(32));
  assert.equal(approvalsPath(), "/approvals");
  assert.equal(approvalsPath("newsletter"), "/approvals?campaign=newsletter");
  assert.equal(blockedTaskPath("campaign-newsletter", "t_1"), "/approvals?task=campaign-newsletter%2Ft_1");
  assert.equal(campaignPath("newsletter"), "/campaigns/newsletter");
  assert.equal(campaignPath("newsletter", "analytics"), "/campaigns/newsletter?view=analytics");
  assert.equal(chatPath("abc 1"), "/chat?chat=abc+1");
  assert.equal(approvalPath("a/b", "c?d"), "/approvals/a%2Fb/c%3Fd");
  assert.equal(assetEditHref("newsletter", "issue-template", 4),
    "/previews/newsletter/issue-template?version=4&chat=new&asset=newsletter%2Fissue-template%2F4");
  assert.equal(previewPath("newsletter", "issue-template"), "/previews/newsletter/issue-template");
  assert.equal(previewPath("newsletter", "issue-template", 3), "/previews/newsletter/issue-template?version=3");
});

test("Need help? opens an issue on the repository OMA owns, not on its old name", () => {
  assert.equal(helpIssueUrl, "https://github.com/useoma/openmarketing.agency/issues/new");
});
