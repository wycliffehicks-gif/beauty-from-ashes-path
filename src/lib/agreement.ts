// One hydrated agreement gate for The First Journey.
//
// Restricted therapeutic surfaces may not render or write any state until the
// current legal bundle has been accepted on this device. This covers every
// route, including root-level ones such as /day/$day and ordinary /practice/*
// pages — not only children of the _shell layout.

import { LEGAL_BUNDLE_VERSION, type Prefs } from "@/lib/prefs";

// A tab that entered through the staging page can return there after consent.
// No URL, query string, fragment or credential is stored in this marker.
declare module "@tanstack/history" {
  interface HistoryState {
    bfaReturnToStaging?: true | "saved-reflection";
    bfaStagingOpeningIndex?: number;
  }
}

/**
 * Reachable before (or without) current acceptance: the opening flow itself,
 * plus the safety and information pages. The older standalone practices are
 * outside this pilot and are never reachable before acceptance.
 */
export const PUBLIC_PATHS = [
  "/",
  "/onboarding",
  "/support",
  "/privacy",
  "/terms",
  "/important-information",
  "/contact-support",
] as const;

function normalizePath(pathname: string): string {
  const trimmed = pathname.replace(/\/+$/, "");
  return trimmed.length === 0 ? "/" : trimmed;
}

export function isPublicPath(pathname: string): boolean {
  return (PUBLIC_PATHS as readonly string[]).includes(normalizePath(pathname));
}

/** True only for an acceptance of the current legal bundle version. */
export function hasCurrentAcceptance(prefs: Pick<Prefs, "onboarded" | "legalAcceptance">) {
  return Boolean(prefs.onboarded) && prefs.legalAcceptance?.version === LEGAL_BUNDLE_VERSION;
}
