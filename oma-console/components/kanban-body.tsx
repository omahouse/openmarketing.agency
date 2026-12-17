import { MarkdownContent } from "./workspace-document";

interface KanbanBodyProps {
  body: string;
  userSummary?: string | null;
  originalLabel: string;
  className?: string;
  plain?: boolean;
  /**
   * Show the summary and the full body together, with no fold around the body. A blocked task's thread opens inside
   * its own fold, so a second one would hide what the person opened it to read.
   */
  expanded?: boolean;
}

export function KanbanBody({ body, userSummary, originalLabel, className, plain, expanded }: KanbanBodyProps) {
  const summary = userSummary?.trim();
  if (expanded) {
    const full = body.trim() && body.trim() !== summary ? body : "";
    return <>
      {summary && <p className={"kanban-summary" + (className ? " " + className : "")}>{summary}</p>}
      {full && <MarkdownContent text={full} className={className} plain={plain} />}
    </>;
  }
  if (!summary) return body ? <MarkdownContent text={body} className={className} plain={plain} /> : null;
  return (
    <>
      <p className={className}>{summary}</p>
      {body && body !== summary && (
        <details className={className}>
          <summary className="cursor-pointer">{originalLabel}</summary>
          <MarkdownContent text={body} className={className} plain={plain} />
        </details>
      )}
    </>
  );
}
