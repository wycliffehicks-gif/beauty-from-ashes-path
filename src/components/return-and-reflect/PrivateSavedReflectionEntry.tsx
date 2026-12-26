import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useServerFn } from "@tanstack/react-start";
import {
  PrivateStagingSignIn,
  type SavedReflectionPanelProps,
} from "@/components/conversation-staging/PrivateStagingSignIn";
import { Button } from "@/components/ui/button";
import { isPrivateProjectPreview } from "@/lib/ai/conversation/staging/private-preview-origin";
import { usePrefs } from "@/lib/prefs";
import type { SavedWalkthroughAction } from "@/lib/return-and-reflect/private-saved-walkthrough-input";
import { runPrivateSavedReflection } from "@/lib/return-and-reflect/private-saved-walkthrough.functions";
import { SavedReturnAndReflect } from "./ReturnAndReflect";

function isPreview() {
  return typeof window !== "undefined" && isPrivateProjectPreview(window.location.href);
}

export function PrivateSavedReflectionEntry() {
  const [available, setAvailable] = useState<boolean | null>(null);
  useEffect(() => {
    setAvailable(isPreview());
  }, []);

  return (
    <main>
      {available ? (
        <PrivateStagingSignIn
          previewIsOpen={isPreview}
          savedReflectionPanel={SavedReflectionWalkthrough}
        />
      ) : (
        <p role="status" className="mx-auto max-w-3xl px-5 py-10">
          {available === null ? "Checking staging availability…" : "Private testing is closed."}
        </p>
      )}
    </main>
  );
}

type Result = Awaited<ReturnType<typeof runPrivateSavedReflection>>;

const messages = {
  saved: "Fictional sample saved. Sign out, then sign in again to check it.",
  present: "A saved fictional sample is available.",
  opened: "The saved fictional sample is open.",
  deleted: "The saved fictional sample was deleted.",
  absent: "There is no saved fictional sample.",
};

export function SavedReflectionWalkthrough({
  matchesPrivateSession,
  sessionId,
}: SavedReflectionPanelProps) {
  const run = useServerFn(runPrivateSavedReflection);
  const [prefs] = usePrefs();
  const [result, setResult] = useState<Result | null>(null);
  const [status, setStatus] = useState("Check whether this tester has a saved sample.");
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);

  useEffect(() => {
    function hide() {
      request.current?.abort();
      request.current = null;
      setBusy(false);
      setResult(null);
      setStatus("Check whether this tester has a saved sample.");
    }
    // A browser history snapshot must not restore an earlier open reflection.
    const beforeFreeze = () => flushSync(hide);
    window.addEventListener("pagehide", beforeFreeze);
    window.addEventListener("pageshow", hide);
    return () => {
      window.removeEventListener("pagehide", beforeFreeze);
      window.removeEventListener("pageshow", hide);
      request.current?.abort();
      request.current = null;
    };
  }, []);

  async function act(action: SavedWalkthroughAction) {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setResult(null);
    setStatus("Checking the saved reflection…");
    async function stillVisible() {
      if (controller.signal.aborted) return false;
      const matches = await matchesPrivateSession();
      return matches && !controller.signal.aborted;
    }
    try {
      if (!(await stillVisible())) throw new Error();
      const next = await run({
        data: { action },
        // The global Auth middleware reads the SDK again. Pin this click to its
        // original session if another account signs in during that second read.
        headers: { "x-bfa-saved-session": sessionId },
        signal: controller.signal,
      });
      if (!(await stillVisible())) throw new Error();
      setResult(next);
      setStatus(messages[next.status]);
    } catch {
      if (!controller.signal.aborted) {
        // A lost confirmation can follow a successful write. Check its outcome
        // through the existing read-only control before offering another action.
        switch (action) {
          case "save":
            setStatus("Saving could not be confirmed. Choose Check saved sample to see whether it was saved.");
            break;
          case "delete":
            setStatus("Deletion could not be confirmed. Choose Check saved sample to see whether it was deleted.");
            break;
          default:
            setStatus("The saved reflection could not be checked. Check the sample again.");
        }
      }
    } finally {
      if (request.current === controller) {
        request.current = null;
        setBusy(false);
      }
    }
  }

  const sample = result?.status === "absent" ? result.sample : undefined;
  return (
    <section
      className="conversation-ui mx-auto max-w-3xl space-y-4 px-5 py-8"
      aria-labelledby="saved-sample-heading"
    >
      <h2 id="saved-sample-heading" className="font-serif text-2xl">
        Saved reflection test
      </h2>
      <p role="status">{status}</p>
      {sample && (
        <section aria-label="Fictional sample to save" className="space-y-2 rounded-md border p-4">
          <h3 className="font-semibold">Fictional sample to save</h3>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3">
            <dt>Feeling</dt>
            <dd>{sample.checkIn.feeling}</dd>
            <dt>Preference</dt>
            <dd>{sample.checkIn.preference ?? "None selected"}</dd>
            <dt>Christian content</dt>
            <dd>{sample.checkIn.showSpiritual ? "On" : "Off"}</dd>
          </dl>
          <p>{sample.reading.text}</p>
          <p>{sample.reading.question}</p>
          <p>{sample.closing.text}</p>
          {sample.closing.practice && <p>{sample.closing.practice}</p>}
        </section>
      )}
      <div className="flex flex-wrap gap-3">
        <Button variant="outline" disabled={busy} onClick={() => void act("list")}>
          Check saved sample
        </Button>
        {sample && <Button onClick={() => void act("save")}>Save fictional sample</Button>}
        {result?.status === "present" && (
          <Button onClick={() => void act("open")}>Reopen saved sample</Button>
        )}
      </div>
      {result?.status === "opened" && (
        <SavedReturnAndReflect
          entry={result.entry}
          showSpiritual={prefs.showSpiritual}
          onDelete={() => act("delete")}
        />
      )}
    </section>
  );
}
