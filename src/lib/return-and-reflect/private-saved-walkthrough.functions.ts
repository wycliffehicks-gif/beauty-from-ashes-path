import { createServerFn } from "@tanstack/react-start";
import { getRequest, setResponseHeader } from "@tanstack/react-start/server";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { privateSavedWalkthroughInput } from "./private-saved-walkthrough-input";

export const runPrivateSavedReflection = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((value) => privateSavedWalkthroughInput.parse(value))
  .handler(async ({ context, data }) => {
    setResponseHeader("Cache-Control", "private, no-store");
    const { runSavedWalkthrough } = await import("./private-saved-walkthrough.server");
    return runSavedWalkthrough(getRequest(), context.supabase, context.claims, data.action);
  });
