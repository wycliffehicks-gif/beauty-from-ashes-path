import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import type { PracticePath } from "@/content/journey-types";
import { downloadTextFile } from "@/lib/journey/export";
import { feelings, preferences, type CheckIn } from "@/lib/return-and-reflect/model";
import { writtenVisit, writtenVisitText } from "@/lib/return-and-reflect/written-visit";

type Step = "start" | "choices" | "reading" | "closing";

function OptionalScripture({ path }: { path: PracticePath }) {
  return (
    <details className="space-y-3 rounded-lg border border-border p-4">
      <summary className="bfa-copy cursor-pointer font-medium">Optional Scripture and reflection</summary>
      <p>{path.summary}</p>
      {path.scripture && (
        <>
          <blockquote className="bfa-copy font-serif">{path.scripture.body}</blockquote>
          <p className="bfa-copy-support">{path.scripture.reference}</p>
          <p>{path.scripture.note}</p>
        </>
      )}
      <ol className="list-decimal space-y-2 pl-5">
        {path.steps.map((line) => <li key={line}>{line}</li>)}
      </ol>
      <p>{path.notRequired}</p>
    </details>
  );
}

export function WrittenCheckIn({ showSpiritual, children }: { showSpiritual: boolean; children: ReactNode }) {
  const [step, setStep] = useState<Step>("start");
  const [feeling, setFeeling] = useState<CheckIn["feeling"] | null>(null);
  const [preference, setPreference] = useState<CheckIn["preference"]>(null);
  const start = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const previous = useRef(step);
  const visit = feeling && writtenVisit({ feeling, preference, showSpiritual });

  function leave() {
    setFeeling(null);
    setPreference(null);
    setStep("start");
  }

  useEffect(() => {
    // The route handles initial focus. Only announce changes inside this visit.
    if (previous.current !== step) {
      previous.current = step;
      (step === "start" ? start : heading).current?.focus();
    }
  }, [step]);

  useEffect(() => {
    const restore = (event: PageTransitionEvent) => { if (event.persisted) leave(); };
    window.addEventListener("pagehide", leave);
    window.addEventListener("pageshow", restore);
    return () => {
      window.removeEventListener("pagehide", leave);
      window.removeEventListener("pageshow", restore);
    };
  }, []);

  if (step === "start") return (
    <>
      <div className="space-y-3">
        <p className="bfa-copy">How is it being you today? You can check in with a short reading from the journey or revisit an earlier day.</p>
        <button type="button" className="btn-primary-journey" ref={start} onClick={() => setStep("choices")}>
          Start a check-in
        </button>
      </div>
      {children}
    </>
  );

  return (
    <section aria-labelledby="check-in-title" className="min-w-0 space-y-5 [overflow-wrap:anywhere]">
      <h2 key={step} tabIndex={-1} id="check-in-title" ref={heading} className="bfa-h2 font-serif">
        {step === "choices" ? "What feels most present today?" : step === "reading" ? "A reading for today" : "Before you go"}
      </h2>
      {step === "choices" ? (
        <>
          <p className="bfa-copy-support">
            Choose one word that comes close. The app uses your choices for this visit only.
          </p>
          <fieldset className="grid min-w-0 gap-2 sm:grid-cols-2">
            <legend className="sr-only">What feels most present today?</legend>
            {feelings.map((item) => (
              <label className="bfa-journey-choice cursor-pointer has-checked:border-primary" key={item}>
                <input type="radio" name="today-feeling" autoComplete="off" className="mt-1 size-5 shrink-0 accent-primary"
                  checked={feeling === item} onChange={() => setFeeling(item)} />
                {item}
              </label>
            ))}
          </fieldset>
          <label className="bfa-copy block">
            What might help today? (optional)
            <select className="mt-2 block min-h-12 w-full min-w-0 rounded-lg border border-border bg-background px-2"
              autoComplete="off" value={preference ?? ""}
              onChange={(event) => setPreference(preferences.find((p) => p === event.target.value) ?? null)}>
              <option value="">No preference</option>
              {preferences.map((item) => <option key={item}>{item}</option>)}
            </select>
          </label>
          <button type="button" className="btn-primary-journey" disabled={!feeling} onClick={() => setStep("reading")}>
            Read my reflection
          </button>
        </>
      ) : !visit ? (
        <p role="status">This reading is unavailable. You can still revisit a day.</p>
      ) : step === "reading" ? (
        <>
          <div className="surface-card space-y-3">
            <p className="eyebrow">{feeling}</p>
            <p className="bfa-copy">{visit.opening}</p>
          </div>
          <p className="bfa-copy whitespace-pre-line" id="visit-prompt">{visit.prompt}</p>
          <p id="visit-privacy" className="bfa-copy-support text-muted-foreground">
            Answering is optional. Anything you type disappears when you move on, change choices or leave.
            The app won’t send it, save it or use it for the closing.
          </p>
          {/* Uncontrolled and unmounted on exit. The app never reads the value. */}
          <label className="bfa-copy block">
            A private note (optional)
            <textarea className="mt-2 block w-full rounded-lg border border-border bg-background p-3"
              aria-describedby="visit-prompt visit-privacy" rows={3} autoComplete="off" spellCheck={false} />
          </label>
          {visit.spiritual && <OptionalScripture path={visit.spiritual} />}
          <button type="button" className="btn-primary-journey" onClick={() => setStep("closing")}>Continue</button>
        </>
      ) : (
        <>
          <p className="bfa-copy">{visit.ending}</p>
          {visit.practice && (
            <p className="bfa-copy-support">
              If you’d like a practice, you can open{" "}
              <Link to="/practice/$id" params={{ id: visit.practice.id }} className="text-link">{visit.practice.title}</Link>.
              Opening it ends this check-in.
            </p>
          )}
          <div className="space-y-3">
            <p className="bfa-copy-support text-muted-foreground">
              You can keep the reading, prompt and closing as a text file. The words may reveal how you feel.
              Anyone with access to the file could read it. Your note stays out of the file.
            </p>
            <button type="button" className="btn-quiet" onClick={() => downloadTextFile(writtenVisitText(visit), "reflection.txt")}>
              Download reading
            </button>
          </div>
        </>
      )}
      <div className="flex flex-wrap gap-3">
        {step === "reading" && (
          <button type="button" className="btn-quiet" onClick={() => setStep("choices")}>Change choices</button>
        )}
        <button type="button" className="btn-quiet" onClick={leave}>
          {step === "closing" ? "Finish check-in" : "Leave check-in"}
        </button>
      </div>
    </section>
  );
}
