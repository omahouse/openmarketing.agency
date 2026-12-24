/**
 * A directory's mail OMA didn't open, because it can't tell who sent it: what the owner reads, and the answers they
 * can give. The words stay short and plain; Approvals, the Overview and the calendar all use them.
 */

import { platformName } from "./publication-labels";

export type DirectoryMail = {
  from: string;
  receivedAt: string;
  /** Why OMA left it closed, as oma-agent says it (`directory_web`): unsure, other_sender, fake or no_link. */
  why: string;
  /** The mailbox it came to, and on Gmail a link that opens this one mail. */
  inbox?: string;
  link?: string;
};
/** open: it is real, OMA may open it. confirmed: they confirmed the account themselves. again: OMA looks once more. */
export type MailAnswer = "open" | "confirmed" | "again" | "stop";
type Blocked = { nextStep: string | null; mail?: DirectoryMail };

export const asksAboutMail = (blocked?: { nextStep: string | null }) => blocked?.nextStep === "sender_mismatch";

export function mailTitle(platform: string, { mail }: Blocked) {
  const name = platformName(platform);
  return mail?.why === "no_link" ? `Please confirm your ${name} account` : `Is this mail really from ${name}?`;
}

export function mailWords({ mail }: Blocked) {
  if (mail?.why === "fake") return "This mail looks fake. OMA did not open it. If you look at it, don’t click anything in it.";
  if (mail?.why === "no_link") return "OMA found no safe link in this mail. Open the mail and confirm the account yourself.";
  return "OMA is not sure who sent it, so OMA did not open it.";
}

/** Where the owner looks for a mail OMA has no link to. */
export const mailPlace = (inbox: string) => `Look for it in ${inbox}. Look in Spam too.`;

const labels: Record<MailAnswer, string> = {
  open: "Yes, open it", confirmed: "I confirmed it myself", again: "Look again", stop: "No, stop this listing",
};

/** The answers this mail allows, the likeliest first. OMA never opens one that looks fake or has nothing safe in it. */
export function mailAnswers({ mail }: Blocked): { answer: MailAnswer; label: string }[] {
  const answers: MailAnswer[] = !mail ? ["again", "stop", "confirmed"]
    : mail.why === "unsure" || mail.why === "other_sender" ? ["open", "stop", "confirmed"]
      : mail.why === "no_link" ? ["confirmed", "stop"] : ["stop", "confirmed"];
  return answers.map((answer) => ({ answer, label: answer === "stop" && mail?.why === "no_link" ? "Stop this listing" : labels[answer] }));
}
