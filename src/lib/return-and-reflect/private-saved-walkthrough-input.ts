import { z } from "zod";
import type { SavedReflection } from "./model";

export const privateSavedWalkthroughInput = z
  .object({
    action: z.enum(["list", "save", "open", "delete"]),
  })
  .strict();

export type SavedWalkthroughAction = z.infer<typeof privateSavedWalkthroughInput>["action"];

export type SavedWalkthroughResult =
  | { status: "saved" | "present" | "deleted" }
  | { status: "absent"; sample?: SavedReflection }
  | { status: "opened"; entry: SavedReflection };
