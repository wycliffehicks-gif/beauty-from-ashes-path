import { createFileRoute } from "@tanstack/react-router";
import { PrivateSavedReflectionEntry } from "@/components/return-and-reflect/PrivateSavedReflectionEntry";

export const Route = createFileRoute("/saved-reflection-staging")({
  head: () => ({
    meta: [
      { title: "Private saved reflection test — Beauty from Ashes" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: PrivateSavedReflectionEntry,
});
