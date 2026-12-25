/**
 * OMA's thoughts as a screen writes them out. The agent saves a thought once it is done with it, so they come whole and
 * seconds apart: each is written out bit by bit, faster the more there is to catch up with.
 */

export type Thought = { kind: "thought" | "tool"; name: string; text: string };

/** All thoughts so far, and how far they are written: `at` is the one being written, `chars` how much of it. */
export type ThoughtStream = { thoughts: Thought[]; at: number; chars: number };

export const noThoughts: ThoughtStream = { thoughts: [], at: 0, chars: 0 };

/** How long a thought takes to write. A tool's line appears at once. */
const length = ({ kind, text }: Thought) => kind === "tool" ? 1 : text.length;

/**
 * Adds what came in; a tool's line isn't told twice in a row. With `first`, these are the thoughts from before the screen
 * opened: they replace the others and are there at once, up to the newest one.
 */
export function addThoughts(stream: ThoughtStream, more: Thought[], first = false): ThoughtStream {
  const thoughts = first ? [] : [...stream.thoughts];
  for (const thought of more) {
    const last = thoughts.at(-1);
    if (thought.kind !== "tool" || last?.kind !== "tool" || last.text !== thought.text) thoughts.push(thought);
  }
  if (!first) return { ...stream, thoughts };
  return { thoughts, at: Math.max(0, thoughts.findLastIndex(({ kind }) => kind === "thought")), chars: 0 };
}

/** Writes a little more, or gives the same stream back when all of it is written. */
export function writeOn(stream: ThoughtStream): ThoughtStream {
  const { thoughts } = stream;
  let { at, chars } = stream;
  if (at >= thoughts.length) return stream;
  const behind = thoughts.slice(at).reduce((sum, thought) => sum + length(thought), -chars);
  let more = Math.max(2, Math.ceil(behind / 150));
  while (at < thoughts.length && more > 0) {
    const rest = length(thoughts[at]) - chars;
    if (more < rest) {
      chars += more;
      break;
    }
    more -= rest;
    at++;
    chars = 0;
  }
  return { thoughts, at, chars };
}

/** What is written so far, with the one being written cut where it is. */
export function written({ thoughts, at, chars }: ThoughtStream): Thought[] {
  // An emoji is two units long: one cut in half waits for its other half.
  const part = thoughts[at]?.text.slice(0, chars).replace(/[\ud800-\udbff]$/, "");
  return [...thoughts.slice(0, at), ...(part ? [{ ...thoughts[at], text: part }] : [])];
}
