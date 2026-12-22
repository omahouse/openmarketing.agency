/** The one question Home asks, once per person, after a post is published. It matches the survey in OMA's PostHog project. */

export const SURVEY = {
  id: "01a29cc7-0282-0000-425c-ac08eaa32e91",
  questionId: "c14518f8-76b1-4250-8d8e-008c86101503",
  question: "How well is OMA working for you?",
  low: "Not well",
  high: "Very well",
} as const;
export const surveyScores = [1, 2, 3, 4, 5] as const;
export type SurveyAnswer = "shown" | "dismissed" | (typeof surveyScores)[number];

/** The PostHog event for an answer. Its only answers are the five numbers: there is nowhere to write. */
export function surveyEvent(answer: SurveyAnswer): [event: string, properties: Record<string, string | number | boolean | object>] {
  const survey = { $survey_id: SURVEY.id };
  if (answer === "shown" || answer === "dismissed") return [`survey ${answer}`, survey];
  return ["survey sent", {
    ...survey, $survey_questions: [{ id: SURVEY.questionId, question: SURVEY.question }], $survey_completed: true,
    [`$survey_response_${SURVEY.questionId}`]: answer,
  }];
}
