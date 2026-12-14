import type { ThreadEvent } from "./service";

// A marker on sealed user/assistant events, never a client-supplied grant.
// Old exchanges remain readable, but scripted answers may not enter a private
// request. A stopped or unacknowledged turn cannot seed a later request.
export const PRIVATE_TYPED_VERSION = "bfa-private-typed-listening-v2";
export const COMPARISON_TYPED_VERSION = "bfa-private-typed-listening-v3";

export function canContinueTypedHistory(
  events: readonly ThreadEvent[],
  privateMode: boolean,
  version: typeof PRIVATE_TYPED_VERSION | typeof COMPARISON_TYPED_VERSION = PRIVATE_TYPED_VERSION,
): boolean {
  if (!privateMode) return events.every(e => e.privateTypedVersion === undefined);
  let pending: string | null = null;
  for (const event of events) {
    if (event.status !== "delivered") return false;
    // Explicitly shared selections still go through the separate P1 checks.
    if (event.role === "shared-source" && pending === null && version === PRIVATE_TYPED_VERSION) continue;
    if (event.privateTypedVersion !== version || !event.turnId) return false;
    if (event.role === "user" && pending === null) pending = event.turnId;
    else if (event.role === "assistant" && pending === event.turnId) pending = null;
    else return false;
  }
  return pending === null;
}
