/**
 * The Approve button of a draft whose platform isn't connected: a broken lock and "Connect X to approve". OMA posts
 * the draft through that connection, so approval waits for it; the button leads to the campaign's Tools.
 */

import Link from "next/link";

import { Cushion } from "@/components/design-system";

import { connectToApprove, type ConnectWait } from "@/lib/connect-to-approve";

/** A padlock whose shackle is snapped open and whose body is cracked: "this can't go out yet". */
export function BrokenLock({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="broken-lock">
      <path d="M7 11V7a5 5 0 0 1 8.6-3.5" />
      <path d="M17 7.5v1" />
      <rect x="3.5" y="11" width="17" height="10.5" rx="2" />
      <path d="M12.5 11l-1.6 3.2 2.2 1.6-1.6 3.4" />
    </svg>
  );
}

/** The locked Approve button and one line on why, for a draft that waits for its platform's connection. */
export function ConnectToApprove({ item, campaignId, className, size }: {
  item: ConnectWait; campaignId: string;
  /** The page's own button classes; without them the design-system cushion of this size. */
  className?: string; size?: "sm" | "md";
}) {
  const wait = connectToApprove(item, campaignId);
  if (!wait) return null;
  const link = <Link href={wait.href} title={wait.why} aria-label={`${wait.label}. ${wait.why}`} data-locked=""
    className={className}><BrokenLock />{wait.label}</Link>;
  return (
    <span className="connect-approve">
      {className ? link : <Cushion asChild tone="white" size={size ?? "md"} className="cmp-act">{link}</Cushion>}
      <small className="connect-approve-why">{wait.why}</small>
    </span>
  );
}
