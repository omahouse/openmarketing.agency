/**
 * Whether this installation's host supplies the agents' model and Composio keys. A hosting service says so with
 * `hostKeys` in `oma configure-agents`; the Console then asks the owner for no key and keeps the host's model.
 */

import { getDb } from "../db";

export const hostKeysMessage = "Your hosting service supplies the AI model and its keys, so they can’t be changed here.";

export function hostSuppliesKeys(): boolean {
  return Boolean(getDb().prepare("SELECT 1 FROM host_keys WHERE id = 1").get());
}

export function recordHostKeys(): void {
  getDb().prepare("INSERT INTO host_keys (id, recorded_at) VALUES (1, ?) ON CONFLICT (id) DO NOTHING").run(Date.now());
}
