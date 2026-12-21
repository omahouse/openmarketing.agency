/**
 * "Leave setup for now": a browser-session cookie that lets the console open before the onboarding plan is confirmed.
 * Set by the onboarding screens' way out (`app/actions/leave-setup.ts`), read by the console layout, and cleared by
 * `proxy.ts` whenever an onboarding screen opens again.
 */

export const setupLaterCookie = "oma-setup-later";
