/**
 * The console's search field, as the design draws it on Campaigns and in the chat's history: a warm, fully rounded
 * well with the magnifier on the left and the words beside it. The label is read out; the placeholder shows.
 */

import type { ComponentProps } from "react";

import { OmaIcon } from "@/components/oma-icons";

export function SearchField({ label, className, ...input }: { label: string } & Omit<ComponentProps<"input">, "type">) {
  return (
    <label className={className ? `ds-search ${className}` : "ds-search"}>
      <OmaIcon name="search18" />
      <span className="sr-only">{label}</span>
      <input type="search" {...input} />
    </label>
  );
}
