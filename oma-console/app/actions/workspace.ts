/** Saves the signed-in owner’s workspace and campaign settings edits back to oma-agent. */

"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { requireUser } from "@/lib/dal";
import { answerCampaignPublication, answerListingAccount, approveCampaignPublication, deleteCampaignPublication, dropCampaignPublication, editCampaignPublication, finishCampaignPersonStep, changeCampaignPublicationSchedule, markCampaignPublicationPosted, postCampaignPublicationNow, restoreCampaignPublication, retryCampaignPublication, skipCampaignPublication, unapproveCampaignPublication, updatePlannedPost } from "@/lib/server/agent-publications";
import { skippedLine } from "@/lib/skip-reasons";
import type { ComposioSignIn } from "@/lib/campaign-tools-view";
import { completeAgentSetup, needsAgentSetup, requireAgentSetup } from "@/lib/server/agent-setup";
import { hostKeysMessage, hostSuppliesKeys } from "@/lib/server/host-keys";
import { addCampaignToolWithConnection, applyCampaignInstructions, readInstructionsVersion, requestComposioSignIn, saveCampaignInstructions, saveCampaignIntegrationConnection, undoCampaignInstructions, updateCampaignAppLogin, updateCampaignIntegrations, type CampaignInstructions, type InstructionsVersionDetail, type IntegrationBinding } from "@/lib/server/agent-workspace";
import { isProjectSetupComplete, readProjectSetup } from "@/lib/server/project-setup";
import { prepareCampaignDashboard } from "@/lib/server/analytics";
import { changeCampaignRunState, saveCampaignPlan, syncCampaignAgents, syncCampaignTools, workspaceId, approveWorkspacePublication, listWorkspacePublications, publicationRevision, brandUpdate, knowledgeUpdate, playbookUpdate, saveCampaignConfiguration, saveCampaignMode, saveStandaloneModel, saveWorkspaceRecord, WorkspaceRequestError, type CampaignConfigurationResult, type StandaloneModelResult, type WorkspaceEdit } from "@/lib/server/agent-workspace";

export async function saveWorkspaceEdit(
  collection: WorkspaceEdit,
  id: string,
  _previous: { message: string },
  form: FormData,
) {
  await requireUser();
  if (collection !== "brands" && collection !== "playbooks" && collection !== "brand-knowledge") return { message: "This workspace record was not found." };
  const revision = form.get("revision");
  const parsed = collection === "brands"
    ? brandUpdate.safeParse({
      revision, name: form.get("name"), description: form.get("description"), knowledge_base: form.get("knowledge_base") ?? undefined,
    })
    : collection === "brand-knowledge"
      ? knowledgeUpdate.safeParse({ revision, knowledge_base: form.get("knowledge_base") })
      : playbookUpdate.safeParse({ revision, strategy: form.get("strategy") });
  if (!parsed.success) return { message: "Check the required fields and character limits." };

  try {
    await saveWorkspaceRecord(collection, id, parsed.data);
  } catch (error) {
    if (error instanceof WorkspaceRequestError) return { message: error.message };
    throw error;
  }

  // The brand and its knowledge are on Brand · Overview, the strategy on Brand · Playbook.
  const path = collection === "playbooks" ? "/brand/playbook" : "/brand";
  revalidatePath("/campaigns");
  revalidatePath("/campaigns/[id]", "page");
  revalidatePath("/brand", "layout");
  redirect(path + (collection === "brand-knowledge" ? "?saved=knowledge" : "?saved=1"));
}

function refreshCampaign(id: string) {
  if (!workspaceId.safeParse(id).success) return;
  revalidatePath("/campaigns/" + id);
  revalidatePath("/campaigns");
}

async function runCampaignAction(
  id: string, operation: (userId: string) => Promise<CampaignConfigurationResult>,
): Promise<CampaignConfigurationResult> {
  const user = await requireUser();
  requireAgentSetup(user.id);
  try {
    return await operation(user.id);
  } catch (error) {
    return { error: error instanceof WorkspaceRequestError ? error.message : "Couldn’t confirm the campaign change. Reload and retry." };
  } finally {
    refreshCampaign(id);
  }
}

export async function changeCampaignRunAction(id: string, _previous: CampaignConfigurationResult, form: FormData) {
  return runCampaignAction(id, () => changeCampaignRunState(id, Object.fromEntries(form)));
}

export async function saveCampaignPlanAction(id: string, _previous: CampaignConfigurationResult, form: FormData) {
  return runCampaignAction(id, () => saveCampaignPlan(id, {
    revision: form.get("revision"), name: form.get("name"), description: form.get("description"),
    goals: form.getAll("goals").filter((value) => typeof value !== "string" || value.trim()),
    plans: form.getAll("plans").filter((value) => typeof value !== "string" || value.trim()),
  }));
}

export async function saveCampaignIntegrationConnectionAction(
  id: string, integrationId: string, binding: IntegrationBinding | null, revision: string,
) {
  return runCampaignAction(id, () => saveCampaignIntegrationConnection(id, {
    revision, integration_id: integrationId, binding,
  }));
}

/** Add a tool the agents asked for and reuse a connection another campaign or OMA has for it. */
export async function reuseCampaignToolAction(
  id: string, integrationId: string, binding: IntegrationBinding, revision: string,
) {
  return runCampaignAction(id, () => addCampaignToolWithConnection(id, {
    revision, integration_id: integrationId, binding,
  }));
}

/** A link where the person signs in to one of the campaign's tools, or to `another` account of it, made with OMA's own Composio key. */
export async function composioSignInAction(id: string, integrationId: string, another = false): Promise<ComposioSignIn> {
  const user = await requireUser();
  requireAgentSetup(user.id);
  try {
    return { url: await requestComposioSignIn(id, integrationId, another === true) };
  } catch (error) {
    if (error instanceof WorkspaceRequestError) return { error: error.message, signedIn: error.code === "signed_in" };
    return { error: "OMA couldn’t get a sign-in link from Composio." };
  }
}

export async function updateCampaignToolAction(
  id: string, integrationId: string, action: "add" | "remove", revision: string,
) {
  return runCampaignAction(id, () => updateCampaignIntegrations(id, {
    revision, integration_id: integrationId, action,
  }));
}

export type AppLoginResult = { error?: string; done?: boolean };

/** The form's button says what it does: save the account (default), `remove` it, or `open`: the product needs none. */
export async function updateAppLoginAction(id: string, _previous: AppLoginResult, form: FormData): Promise<AppLoginResult> {
  const user = await requireUser();
  requireAgentSetup(user.id);
  const operation = form.get("operation");
  try {
    await updateCampaignAppLogin(id, operation === "remove" ? { remove: form.get("login") }
      : operation === "open" ? { no_sign_in: true }
        : { url: form.get("url"), identifier: form.get("identifier"), password: form.get("password") });
    return { done: true };
  } catch (error) {
    return { error: error instanceof WorkspaceRequestError ? error.message : "Couldn’t save the sign-in. Try again." };
  } finally {
    refreshCampaign(id);
  }
}

export type InstructionsResult = { error?: string; saved?: CampaignInstructions };

/** Save the owner's instructions for a campaign; the team lead gets them as written, and a card to apply them. */
export async function saveCampaignInstructionsAction(
  id: string, _previous: InstructionsResult, form: FormData,
): Promise<InstructionsResult> {
  const user = await requireUser();
  requireAgentSetup(user.id);
  const text = form.get("text");
  try {
    // A browser sends a textarea's line breaks as CRLF; the counter and the agent count them as one character.
    const saved = await saveCampaignInstructions(id, {
      revision: form.get("revision"), text: typeof text === "string" ? text.replace(/\r\n?/g, "\n") : text,
    });
    return { saved };
  } catch (error) {
    return { error: error instanceof WorkspaceRequestError ? error.message : "Couldn’t save the instructions. Try again." };
  } finally {
    refreshCampaign(id);
  }
}

async function changeInstructionsVersionAction(
  id: string, change: (id: string, version: unknown) => Promise<CampaignInstructions>, version: number, fallback: string,
): Promise<InstructionsResult> {
  const user = await requireUser();
  requireAgentSetup(user.id);
  try {
    return { saved: await change(id, version) };
  } catch (error) {
    return { error: error instanceof WorkspaceRequestError ? error.message : fallback };
  } finally {
    refreshCampaign(id);
  }
}

/** Undo the version in effect: the agents' instructions and the text go back to the version before it. */
export async function undoCampaignInstructionsAction(id: string, version: number): Promise<InstructionsResult> {
  return changeInstructionsVersionAction(id, undoCampaignInstructions, version, "Couldn’t undo the instructions. Try again.");
}

/** Apply an earlier or undone version again. */
export async function applyCampaignInstructionsAction(id: string, version: number): Promise<InstructionsResult> {
  return changeInstructionsVersionAction(id, applyCampaignInstructions, version, "Couldn’t apply that version. Try again.");
}

export type InstructionsVersionResult = { error?: string; detail?: InstructionsVersionDetail };

/** What one version changed, loaded when the owner opens it in the history. */
export async function loadInstructionsVersionAction(id: string, version: number): Promise<InstructionsVersionResult> {
  const user = await requireUser();
  requireAgentSetup(user.id);
  try {
    return { detail: await readInstructionsVersion(id, version) };
  } catch (error) {
    return { error: error instanceof WorkspaceRequestError ? error.message : "Couldn’t load what this version changed." };
  }
}

export async function syncCampaignAgentsAction(id: string, _previous: CampaignConfigurationResult, form: FormData) {
  return runCampaignAction(id, () => syncCampaignAgents(id, form.get("revision")));
}

export async function syncCampaignToolsAction(id: string, _previous: CampaignConfigurationResult, form: FormData) {
  return runCampaignAction(id, () => syncCampaignTools(id, form.get("revision")));
}

export async function saveCampaignSettingsAction(
  id: string,
  _previous: CampaignConfigurationResult,
  form: FormData,
): Promise<CampaignConfigurationResult> {
  return runCampaignAction(id, () => saveCampaignConfiguration(id, Object.fromEntries(form)));
}

export async function saveCampaignModeAction(
  id: string, _previous: { error?: string; saved?: boolean }, form: FormData,
): Promise<{ error?: string; saved?: boolean }> {
  const user = await requireUser();
  requireAgentSetup(user.id);
  try {
    const mode = form.get("mode");
    const captchas = form.get("captchas") === "ask" ? "ask" : "skip";
    const badges = form.get("badges");
    await saveCampaignMode(id, { revision: form.get("revision"), mode,
      ...(mode === "approve" && { replies: form.get("replies") === "auto" ? "auto" : "approve" }),
      // Saved only when switched: turning the live tab on also queues listings that stopped at a CAPTCHA again.
      ...(captchas !== form.get("savedCaptchas") && { captchas }),
      ...(badges && badges !== form.get("savedBadges") && { badges }) });
    return { saved: true };
  } catch (error) {
    return { error: error instanceof WorkspaceRequestError ? error.message : "Couldn’t save the campaign mode." };
  } finally {
    refreshCampaign(id);
  }
}

/** The owner's badge choice on the connect step: saved with the campaign's current mode, which it doesn't change. */
export async function saveBadgeChoiceAction(
  id: string, _previous: { error?: string; saved?: boolean }, form: FormData,
): Promise<{ error?: string; saved?: boolean }> {
  const user = await requireUser();
  requireAgentSetup(user.id);
  try {
    await saveCampaignMode(id, { revision: form.get("revision"), mode: form.get("mode"), badges: form.get("badges") });
    return { saved: true };
  } catch (error) {
    return { error: error instanceof WorkspaceRequestError ? error.message : "Couldn’t save your choice. Try again." };
  } finally {
    refreshCampaign(id);
  }
}

/** `code`: why the agent refused, when it says (`schedule_expired`: the release time passed; pick a new one or post now). */
type PublicationApprovalResult = { error?: string; message?: string; code?: string };

function publicationVersion(value: FormDataEntryValue | null) {
  return typeof value === "string" && /^[0-9]+$/.test(value) ? Number(value) : undefined;
}

function jsonOf(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

export async function updateCampaignPublicationAction(
  campaignId: string, publicationId: string, _previous: PublicationApprovalResult, form: FormData,
): Promise<PublicationApprovalResult> {
  const user = await requireUser();
  requireAgentSetup(user.id);
  const operation = form.get("operation");
  const reviewed = { revision: publicationVersion(form.get("revision")),
    schedule_version: publicationVersion(form.get("schedule_version")), status: form.get("status") };
  try {
    if (operation === "schedule" && form.get("status") === "planned") {
      await updatePlannedPost(campaignId, publicationId, reviewed.schedule_version ?? 0, { go_live_at: String(form.get("scheduled_at")) });
      return { message: "Time saved. OMA plans it a day before it goes live." };
    }
    if (operation === "schedule") {
      await changeCampaignPublicationSchedule(campaignId, publicationId, { ...reviewed, scheduled_at: form.get("scheduled_at") });
      return { message: "Release time saved." };
    }
    if (operation === "edit" || operation === "edit-approve") {
      // A browser sends line breaks as CRLF; the draft keeps them as the agent wrote them, one character each, or a
      // listing written as "Label: value" lines no longer reads as fields once saved.
      const lines = (value: FormDataEntryValue | null) => typeof value === "string" ? value.replace(/\r\n?/g, "\n") : undefined;
      const text = lines(form.get("text"));
      const title = lines(form.get("title"));
      const media = form.get("media");
      const edited = await editCampaignPublication(campaignId, publicationId, { revision: reviewed.revision, approver: user.id,
        text, ...(title !== undefined && { title }), ...(typeof media === "string" && { media: jsonOf(media) }) });
      if (operation === "edit") return { message: "Edit saved. Approve it when it reads right." };
      // The reviewer approves the words they just wrote: the edit's own revision, so nobody else's change slips in.
      const accountId = form.get("account_id");
      const approved = await approveCampaignPublication(campaignId, publicationId, { revision: edited.revision,
        schedule_version: edited.schedule_version || undefined, approver: user.id,
        ...(typeof accountId === "string" && accountId && { account_id: accountId }) });
      return { message: approved.task_id ? "Edit saved and approved. Publisher task saved." : "Edit saved and approved." };
    }
    if (operation === "person-done") {
      await finishCampaignPersonStep(campaignId, publicationId, { revision: reviewed.revision, approver: user.id });
      return { message: "Thanks. The publisher is carrying on." };
    }
    // A profile change the owner made themselves: one still waiting is approved first, then both count as done.
    if (operation === "profile-done") {
      if (reviewed.status === "pending_approval") {
        await approveCampaignPublication(campaignId, publicationId, { revision: reviewed.revision,
          schedule_version: reviewed.schedule_version || undefined, approver: user.id });
      }
      await markCampaignPublicationPosted(campaignId, publicationId, { revision: reviewed.revision, approver: user.id });
      return { message: "Marked as done. OMA checks the profile afterwards." };
    }
    if (operation === "delete") {
      const reason = form.get("reason");
      await deleteCampaignPublication(campaignId, publicationId, { revision: reviewed.revision, approver: user.id,
        ...(typeof reason === "string" && reason.trim() && { reason: reason.trim() }) });
      return { message: typeof reason === "string" && reason.trim() ? "Skipped. OMA learns from the reason."
        : "It won’t go out. You can put it back from History." };
    }
    if (operation === "skip") {
      const note = form.get("note");
      const why = form.getAll("why");
      const words = typeof note === "string" ? note.trim() : "";
      const skipped = await skipCampaignPublication(campaignId, publicationId, { revision: reviewed.revision, approver: user.id,
        why, ...(words && { note: words }), ...(form.get("remake") === "true" && { remake: true }) });
      // oma-agent says whether the team makes a better one (not for a draft it already made again, or without a why).
      return { message: skippedLine(why.length > 0 || Boolean(words), skipped.remake === true) };
    }
    if (operation === "restore") {
      await restoreCampaignPublication(campaignId, publicationId, { approver: user.id });
      return { message: "Put back. It waits for your approval in Approvals." };
    }
    if (operation === "posted") {
      const url = form.get("url");
      const posted = await markCampaignPublicationPosted(campaignId, publicationId, { revision: reviewed.revision, approver: user.id,
        ...(typeof url === "string" && url.trim() && { url: url.trim() }) });
      return { message: posted.result && "url" in posted.result && posted.result.url
        ? "Thanks. OMA tracks replies to your post." : "Thanks. OMA finds your post and tracks replies to it." };
    }
    if (operation === "account") {
      const password = form.get("password");
      const answered = await answerListingAccount(campaignId, publicationId, form.get("reset") === "true"
        ? { revision: reviewed.revision, approver: user.id, reset: true }
        : { revision: reviewed.revision, approver: user.id, password: typeof password === "string" ? password : "" });
      return { message: answered.task_id ? "Thanks. The listing is queued again." : "Saved · waiting for publisher" };
    }
    if (operation === "retry" || operation === "drop") {
      const scheduledAt = form.get("scheduled_at");
      const blocked = { revision: reviewed.revision, approver: user.id, result_digest: form.get("result_digest") };
      // A delivery card that asks the owner is dropped by its open question: "Don't publish it".
      const question = publicationVersion(form.get("block_event"));
      if (operation === "drop" && question !== undefined) {
        await dropCampaignPublication(campaignId, publicationId,
          { revision: reviewed.revision, approver: user.id, block_event: question });
        return { message: "It won’t go out. History shows you stopped it." };
      }
      if (operation === "drop") {
        await dropCampaignPublication(campaignId, publicationId, blocked);
        return { message: "Dropped. The campaign can fill its place." };
      }
      // The owner's answer about a directory's mail OMA didn't open.
      const mail = form.get("mail");
      if (mail) {
        await retryCampaignPublication(campaignId, publicationId, { ...blocked, mail });
        return { message: mail === "open" ? "Thanks. OMA opens the mail and carries on." : "Thanks. OMA carries on with the listing." };
      }
      const at = typeof scheduledAt === "string" && scheduledAt ? scheduledAt : undefined;
      await retryCampaignPublication(campaignId, publicationId, { ...blocked, ...(at && { scheduled_at: at }) });
      return { message: at ? "It goes out again at the time you picked." : "Trying it again now." };
    }
    if (operation === "unapprove") {
      await unapproveCampaignPublication(campaignId, publicationId,
        { revision: reviewed.revision, schedule_version: reviewed.schedule_version, approver: user.id });
      return { message: "Approval undone. It waits for approval again." };
    }
    if (operation === "answer") {
      const questions = form.getAll("question");
      const replies = form.getAll("answer");
      if (questions.length !== replies.length || [...questions, ...replies].some((value) => typeof value !== "string")) {
        return { error: "Answer every question." };
      }
      const answers = Object.fromEntries(questions.map((question, index) => [question, String(replies[index]).trim()]));
      const answered = await answerCampaignPublication(campaignId, publicationId,
        { revision: reviewed.revision, approver: user.id, answers });
      return { message: answered.task_id ? "Thanks. The listing is queued again." : "Saved · waiting for publisher" };
    }
    const approval = { ...reviewed, approver: user.id };
    const publication = operation === "post-now" ? await postCampaignPublicationNow(campaignId, publicationId, approval)
      : operation === "approve" ? await approveCampaignPublication(campaignId, publicationId, {
        ...approval, schedule_version: approval.schedule_version || undefined,
        ...(typeof form.get("account_id") === "string" && form.get("account_id") && { account_id: form.get("account_id") }),
      }) : null;
    if (!publication) return { error: "Invalid publication action." };
    return { message: publication.task_id ? "Publisher task saved." : "Approved · waiting for publisher" };
  } catch (error) {
    if (error instanceof WorkspaceRequestError) return { error: error.message, ...(error.code && { code: error.code }) };
    return { error: "Couldn’t update the publication." };
  } finally {
    revalidatePath("/approvals");
    revalidatePath("/calendar");
    revalidatePath("/campaigns/[id]", "page");
  }
}

export async function saveStandaloneModelAction(
  setup: boolean, _previous: StandaloneModelResult, form: FormData,
): Promise<StandaloneModelResult> {
  const user = await requireUser();
  if (hostSuppliesKeys()) return { error: hostKeysMessage };
  const result = await saveStandaloneModel({
    revision: form.get("revision"), provider: form.get("provider"), modelId: form.get("modelId"), baseUrl: form.get("baseUrl"),
    modelKey: form.get("modelKey"),
    reasoningEffort: form.get("reasoningEffort"),
    speed: form.get("speed") ?? undefined,
    composioUrl: form.get("composioUrl") ?? "", composioKey: form.get("composioKey") ?? "",
  }, { requireKey: setup || needsAgentSetup(user.id), requireComposio: true });
  if (result.models && !result.error) {
    completeAgentSetup(user.id);
    revalidatePath("/settings");
    revalidatePath("/campaigns");
    if (setup) redirect(isProjectSetupComplete(readProjectSetup(user.id)) ? "/campaigns" : "/onboarding", "replace");
  }
  return result;
}

export async function deployCampaignAction(
  id: string,
  _previous: CampaignConfigurationResult,
  form: FormData,
): Promise<CampaignConfigurationResult> {
  return runCampaignAction(id, async (userId) => {
    const result = await saveCampaignConfiguration(id, Object.fromEntries(form), true);
    // Deploy writes the monitoring plan; the dashboard is designed from it in the background, ready with the campaign.
    if (!("error" in result && result.error)) void prepareCampaignDashboard({ userId, id });
    return result;
  });
}

export async function loadSavedCampaignPublications(id: string, before?: number) {
  await requireUser();
  if (before !== undefined && !publicationRevision.safeParse(before).success) {
    return { ok: false, status: 422, message: "Invalid publications page." };
  }
  try {
    return { ok: true, page: await listWorkspacePublications(id, before) };
  } catch (error) {
    if (error instanceof WorkspaceRequestError) return { ok: false, status: error.status, message: error.message };
    throw error;
  }
}

export async function approveSavedCampaignPublication(id: string, publicationId: string, revision: unknown) {
  const user = await requireUser();
  requireAgentSetup(user.id);
  const parsed = publicationRevision.safeParse(revision);
  if (!parsed.success) return { ok: false, status: 422, message: "A positive publication revision is required." };
  try {
    const publication = await approveWorkspacePublication(id, publicationId, parsed.data, user.id);
    revalidatePath("/campaigns/" + id);
    revalidatePath("/approvals");
    return { ok: true, publication };
  } catch (error) {
    if (error instanceof WorkspaceRequestError) return { ok: false, status: error.status, message: error.message };
    throw error;
  }
}
