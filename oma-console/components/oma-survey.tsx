/** One question on Home about OMA itself, asked once: five numbers, no text. The answer goes to the OMA team. */

"use client";

import { useEffect, useState } from "react";
import { X } from "lucide-react";

import { answerSurvey } from "@/app/actions/survey";
import { SURVEY, surveyScores, type SurveyAnswer } from "@/lib/survey";
import "./oma-survey.css";

export function OmaSurvey() {
  const [state, setState] = useState<"open" | "thanks" | "closed">("open");
  // The answer is OMA's to lose: a failed save never bothers the person.
  useEffect(() => { void answerSurvey("shown").catch(() => {}); }, []);

  function answer(value: SurveyAnswer) {
    setState(value === "dismissed" ? "closed" : "thanks");
    void answerSurvey(value).catch(() => {});
  }

  if (state === "closed") return null;
  if (state === "thanks") return <p className="oma-survey oma-survey-thanks" role="status">Thanks. This helps us improve OMA.</p>;
  return <section className="oma-survey" aria-labelledby="oma-survey">
    <header>
      <h2 id="oma-survey">{SURVEY.question}</h2>
      <button type="button" className="oma-survey-close" aria-label="Close" onClick={() => answer("dismissed")}><X size={14} aria-hidden="true" /></button>
    </header>
    <div className="oma-survey-scores" role="group" aria-labelledby="oma-survey">
      {surveyScores.map((score) => <button key={score} type="button" onClick={() => answer(score)}
        aria-label={score === 1 ? `1, ${SURVEY.low}` : score === surveyScores.length ? `${score}, ${SURVEY.high}` : String(score)}>{score}</button>)}
    </div>
    <p className="oma-survey-ends" aria-hidden="true"><span>{SURVEY.low}</span><span>{SURVEY.high}</span></p>
    <p className="oma-survey-note">Only the number is sent to the OMA team, anonymously.</p>
  </section>;
}
