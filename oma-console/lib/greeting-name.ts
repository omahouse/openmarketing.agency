/**
 * The name the chat greets the person by ("Hi Aasamsha"). The console knows only the sign-in email, so this is the
 * first word of its local part when that word reads as a name: letters only, at least two. Anything else (digits,
 * "info", "admin", a single letter) gives no name, and the greeting goes without one.
 */

const notNames = new Set(["admin", "contact", "hello", "hi", "info", "mail", "me", "office", "owner", "root", "support", "team", "test", "user"]);

export function greetingName(email?: string | null) {
  const word = email?.split("@")[0]?.split(/[._+-]/)[0] ?? "";
  if (!/^[a-z]{2,24}$/i.test(word) || notNames.has(word.toLowerCase())) return undefined;
  return word[0].toUpperCase() + word.slice(1).toLowerCase();
}
