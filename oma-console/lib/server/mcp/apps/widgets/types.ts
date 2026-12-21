/** One widget's own part of its HTML; `apps/index.ts` wraps it with the shared runtime and styles. */
export type WidgetSource = {
  /** The resource's human name. */
  title: string;
  description: string;
  /** Browser JavaScript that calls `OMA.start(name, render)`. No backticks or `${`: it is inlined in a template. */
  script: string;
  css?: string;
};
