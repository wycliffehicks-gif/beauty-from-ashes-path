import { JOURNEY_DAYS } from "@/content/journey";
import type { Entitlement } from "./entitlement";

/** The device-local pilot unlock supplies access only to this pilot experience. */
export function getPilotReturnAccess(completedDays: readonly string[], entitlement: Entitlement) {
  const allComplete = JOURNEY_DAYS.every((day) => completedDays.includes(day.id));
  return {
    allComplete,
    canReturn: allComplete && entitlement.unlocked && entitlement.source === "pilot",
  };
}
