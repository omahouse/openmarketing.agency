/** A draft's words as plain text to copy: its title and text, or a listing's and a launch's fields under their names. */

import type { Field } from "@/components/launch-preview";
import { threadBreak, type Draft } from "@/lib/draft-identity";
import { htmlText, isHtmlArticle, isHtmlEmail } from "@/lib/email-html";
import { submissionFields } from "@/lib/submission-fields";

const submissions = new Set(["directory-listing", "product-launch"]);

/** `board` is a launch board's own form, so its fields copy under the names the board gives them. */
export function draftWords({ kind, content }: Pick<Draft, "kind" | "content">, board?: Field[]) {
  const fields = submissions.has(kind) ? submissionFields(content.title, content.text, board) : null;
  if (fields) {
    return fields.map(({ label, value, options }) => ({ label, value: options?.find(([option]) => option === value)?.[1] ?? value.trim() }))
      .filter(({ value }) => value).map(({ label, value }) => `${label}\n${value}`).join("\n\n");
  }
  const text = isHtmlEmail(content.text) || isHtmlArticle(content.text) ? htmlText(content.text)
    : content.text.split(threadBreak).map((part) => part.trim()).join("\n\n");
  return [content.title?.trim(), text.trim()].filter(Boolean).join("\n\n");
}
