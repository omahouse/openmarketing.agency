import assert from "node:assert/strict";
import test from "node:test";

import { answerFailures, notSaved } from "../lib/action-failure";

type State = { message?: string; error?: string };

test("a request that fails on the way answers with a plain error, not a crash", async () => {
  const failing = answerFailures<State, [FormData]>(async () => {
    throw new Error("An unexpected response was received from the server.");
  });
  assert.deepEqual(await failing({}, new FormData()), { error: notSaved });

  const working = answerFailures<State, [FormData]>(async () => ({ message: "Approved." }));
  assert.deepEqual(await working({}, new FormData()), { message: "Approved." });
});

test("Next's redirect and not-found signals still pass through", async () => {
  const redirecting = answerFailures<State, []>(async () => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { digest: "NEXT_REDIRECT;replace;/login;307;" });
  });
  await assert.rejects(redirecting({}), /NEXT_REDIRECT/);
});
