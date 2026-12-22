/** Whether Home still has its one question for this person, kept with their other marks. */

import { headers } from "next/headers";

import { browserAnalytics } from "@/lib/server/product-analytics";
import { readUserMarks, setUserMark } from "@/lib/server/user-marks";
import { surveyEvent, type SurveyAnswer } from "@/lib/survey";

const MARK = "survey:working";

/** Not once it is answered or closed, while product analytics is off, or in a browser that asks not to be tracked. */
export async function surveyOpen(userId: string) {
  if (readUserMarks(userId)[MARK] === "done" || (await headers()).get("dnt") === "1") return false;
  return await browserAnalytics() !== null;
}

/** Saves the answer and gives the event to send, or null when this one was already counted. */
export function markSurvey(userId: string, answer: SurveyAnswer) {
  const mark = readUserMarks(userId)[MARK];
  if (mark === "done" || (answer === "shown" && mark)) return null;
  setUserMark(userId, MARK, answer === "shown" ? "shown" : "done");
  return surveyEvent(answer);
}
