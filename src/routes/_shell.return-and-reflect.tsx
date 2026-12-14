import { useEffect, useReducer, useRef, useState } from "react";
import { Link, createFileRoute } from "@tanstack/react-router";
import { WrittenCheckIn } from "@/components/return-and-reflect/WrittenCheckIn";
import { getFirstJourneyDay } from "@/content/first-journey";
import { JOURNEY_DAYS, JOURNEY_FINAL_DAY } from "@/content/journey";
import { getPractice } from "@/content/practices";
import { hasCurrentAcceptance } from "@/lib/agreement";
import { JOURNEY_AI_EVENT } from "@/lib/ai/journey-ai-store";
import { readCompletedDayReflection } from "@/lib/journey/completed-reading";
import { useEntitlement } from "@/lib/journey/entitlement";
import { getPilotReturnAccess } from "@/lib/journey/pilot-return-access";
import { useJourneyProgress, type JourneyProgress } from "@/lib/journey/progress";
import { usePrefs } from "@/lib/prefs";
import { usePageFocus } from "@/lib/use-page-focus";

export const Route = createFileRoute("/_shell/return-and-reflect")({
  head: () => ({
    meta: [
      { title: "Return and Reflect — Beauty from Ashes" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: ReturnPage,
});

const returnQuestion = getFirstJourneyDay(JOURNEY_FINAL_DAY)?.questions.find(
  (question) => question.id === "unfinished",
);
const returnPractice = getPractice("start-where-you-are");

function ReturnPage() {
  const { progress, hydrated: progressReady } = useJourneyProgress();
  const { entitlement, hydrated: entitlementReady } = useEntitlement();
  const [prefs, , prefsReady] = usePrefs();
  const ready = progressReady && entitlementReady && prefsReady;
  const allowed =
    ready && hasCurrentAcceptance(prefs) && getPilotReturnAccess(progress.completedDays, entitlement).canReturn;
  const contentRef = usePageFocus({ screenKey: "page:return-and-reflect", ready });
  const hadFocus = useRef(false);
  const screen = !ready ? "loading" : allowed ? String(prefs.showSpiritual) : "closed";
  const previousScreen = useRef(screen);

  useEffect(() => {
    const previous = previousScreen.current;
    previousScreen.current = screen;
    // A preference or access change in another tab can remove the focused
    // control. Keep focus on this page without interrupting a surviving link.
    if (previous !== "loading" && previous !== screen && hadFocus.current && document.activeElement === document.body) {
      contentRef.current?.querySelector("h1")?.focus();
    }
  }, [contentRef, screen]);

  return (
    <section ref={contentRef} className="return-visit space-y-6 pb-6"
      onFocusCapture={() => { hadFocus.current = true; }}
      onBlurCapture={(event) => { if (event.relatedTarget) hadFocus.current = false; }}>
      <h1 tabIndex={-1} className="bfa-heading bfa-h1 font-serif">Return and Reflect</h1>
      {!ready ? (
        <p role="status" className="bfa-copy-support text-muted-foreground">Checking your journey…</p>
      ) : allowed ? (
        <WrittenCheckIn key={String(prefs.showSpiritual)} showSpiritual={prefs.showSpiritual}>
          <ReturnVisit progress={progress} showSpiritual={prefs.showSpiritual} />
        </WrittenCheckIn>
      ) : (
        <p data-testid="return-ineligible" className="bfa-copy">
          This visit opens after you finish all ten days of the invited pilot on this device.
        </p>
      )}
      <div className="flex flex-wrap items-center gap-4">
        <Link to="/" className="btn-quiet inline-flex">Back to your journey</Link>
        <a href="/support" className="bfa-copy-support inline-flex min-h-[44px] items-center text-primary underline underline-offset-4">Support &amp; Safety</a>
      </div>
    </section>
  );
}

function ReturnVisit({ progress, showSpiritual }: { progress: JourneyProgress; showSpiritual: boolean }) {
  const [dayId, setDayId] = useState("");
  // Device storage changes in other tabs refresh the progress hook. Reading changes
  // within this tab have their own notification and need no availability request.
  const [, refreshReading] = useReducer((revision: number) => revision + 1, 0);
  useEffect(() => {
    window.addEventListener(JOURNEY_AI_EVENT, refreshReading);
    return () => window.removeEventListener(JOURNEY_AI_EVENT, refreshReading);
  }, []);
  const reading = dayId
    ? readCompletedDayReflection(progress, dayId, { hydrated: true, showSpiritual })
    : null;

  return (
    <>
      {returnQuestion && (
        <section className="surface-card space-y-3" aria-labelledby="return-today">
          <h2 id="return-today" className="bfa-h2 font-serif">A question for today</h2>
          <p className="bfa-copy">{returnQuestion.prompt}</p>
          {returnPractice && (
            <Link to="/practice/$id" params={{ id: returnPractice.id }} className="bfa-copy-support inline-flex min-h-[44px] items-center text-primary underline underline-offset-4">
              {returnPractice.title}
            </Link>
          )}
        </section>
      )}
      <section className="space-y-3" aria-labelledby="return-reread">
        <h2 id="return-reread" className="bfa-h2 font-serif">Reread a reflection</h2>
        <p className="bfa-copy-support text-muted-foreground">
          You can return to a reading from your ten days. Your choices stay as you left them.
        </p>
        <label htmlFor="return-day" className="bfa-copy block font-medium">Choose a completed day</label>
        <select
          id="return-day"
          value={dayId}
          onChange={(event) => setDayId(event.target.value)}
          className="bfa-copy min-h-[48px] w-full min-w-0 max-w-full rounded-lg border border-[var(--bfa-control-border)] bg-background px-3"
        >
          <option value="">Choose</option>
          {JOURNEY_DAYS.map((day) => (
            <option key={day.id} value={day.id}>Day {day.day} · {day.title}</option>
          ))}
        </select>
        {reading && (
          <article data-testid="return-reading" aria-labelledby="return-reading-heading" className="surface-card space-y-3">
            <h3 id="return-reading-heading" className="bfa-h3 font-serif">
              Day {reading.day.day} · {reading.day.title}
            </h3>
            {reading.aiMissing ? (
              <p role="status" className="bfa-copy-support">
                A matching AI reflection is unavailable on this device for these choices and settings.
              </p>
            ) : (
              <>
                <p className="bfa-copy-support text-muted-foreground">
                  {reading.isAi ? "Saved AI reflection" : "Written reflection from the journey"}
                </p>
                <p data-testid="return-reading-text" className="bfa-copy whitespace-pre-line">
                  {reading.reflection}
                </p>
              </>
            )}
          </article>
        )}
      </section>
      <Link to="/pilot-feedback" className="bfa-copy-support inline-flex min-h-[44px] items-center text-primary underline underline-offset-4">
        Share pilot feedback (optional)
      </Link>
    </>
  );
}
