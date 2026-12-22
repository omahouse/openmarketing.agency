/** Home's one question about OMA: that it was shown, closed or answered. */

"use server";

import { requireUser } from "@/lib/dal";
import { captureServerEvent } from "@/lib/server/product-analytics";
import { markSurvey } from "@/lib/server/survey";
import { surveyScores, type SurveyAnswer } from "@/lib/survey";

const answers = new Set<unknown>(["shown", "dismissed", ...surveyScores]);

export async function answerSurvey(answer: SurveyAnswer) {
  const user = await requireUser();
  if (!answers.has(answer)) return;
  const event = markSurvey(user.id, answer);
  if (event) void captureServerEvent(...event);
}
