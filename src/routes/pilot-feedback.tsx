import { Link, createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { LegalPage } from "@/components/LegalPage";
import {
  feedbackQuestions,
  previewFeedback,
  type FeedbackChoices,
} from "@/lib/pilot-feedback";

export const Route = createFileRoute("/pilot-feedback")({
  head: () => ({
    meta: [
      { title: "Pilot Feedback — Beauty from Ashes: The First Journey" },
      {
        name: "description",
        content:
          "Share non-sensitive feedback about the Beauty from Ashes private pilot. Not for crisis, therapy, or confidential disclosures.",
      },
      { property: "og:title", content: "Pilot Feedback — Beauty from Ashes" },
      {
        property: "og:description",
        content:
          "Share non-sensitive feedback about the Beauty from Ashes private pilot.",
      },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: PilotFeedbackPage,
});

const primaryAction = "btn-primary-journey min-w-0 max-w-full px-3 py-2 text-center [overflow-wrap:anywhere]";
const quietAction = "btn-quiet min-w-0 max-w-full px-3 py-2 text-center [overflow-wrap:anywhere]";

function FeedbackCard() {
  const [choices, setChoices] = useState<FeedbackChoices>({});
  const [reviewing, setReviewing] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const previous = useRef(reviewing);
  const preview = previewFeedback(choices);
  const [copyStatus, setCopyStatus] = useState("");
  const copyRequest = useRef(0);

  async function copyFeedback() {
    if (!preview || !reviewing) return;
    const request = ++copyRequest.current;
    setCopyStatus("");
    try {
      await navigator.clipboard.writeText(preview);
      if (copyRequest.current === request) setCopyStatus("Copied. You can paste your feedback into the email.");
    } catch {
      if (copyRequest.current === request) setCopyStatus("You can select and copy the feedback above yourself.");
    }
  }

  useEffect(() => {
    if (previous.current !== reviewing) heading.current?.focus();
    previous.current = reviewing;
  }, [reviewing]);

  useEffect(() => {
    const reset = () => {
      ++copyRequest.current;
      setCopyStatus("");
      setReviewing(false);
      setChoices({});
    };
    const restored = (event: PageTransitionEvent) => { if (event.persisted) reset(); };
    window.addEventListener("pagehide", reset);
    window.addEventListener("pageshow", restored);
    return () => {
      window.removeEventListener("pagehide", reset);
      window.removeEventListener("pageshow", restored);
    };
  }, []);

  return (
    <section
      data-testid="pilot-feedback-card"
      aria-labelledby="feedback-heading"
      className="surface-card min-w-0 space-y-4 px-[min(1.25rem,4vw)] [overflow-wrap:anywhere]"
    >
      <h2 id="feedback-heading" className="bfa-h2 font-serif" tabIndex={-1} ref={heading}>
        {reviewing ? "Review your feedback" : "How was it for you?"}
      </h2>
      {reviewing && preview ? (
        <>
          <p className="bfa-copy-support">
            Here are the answers you chose. Your journey answers and private writing stay out of this summary.
          </p>
          <p data-testid="pilot-feedback-body" className="bfa-copy select-text whitespace-pre-wrap">{preview}</p>
          <p className="bfa-copy-support">
            Copying puts this summary on your device’s clipboard, where it may remain after you leave.
            The email link below fills in the subject only. You choose what to paste and whether to send it.
          </p>
          <div className="flex flex-wrap gap-3">
            <button className={primaryAction} type="button" onClick={copyFeedback}>
              Copy feedback
            </button>
            <button className={quietAction} type="button" onClick={() => {
              ++copyRequest.current;
              setCopyStatus("");
              setReviewing(false);
            }}>
              Edit choices
            </button>
          </div>
          <p className="bfa-copy-support" role="status">{copyStatus}</p>
        </>
      ) : (
        <>
          <p className="bfa-copy-support">
            Answer as much or as little as you like. You can skip any question.
            The app doesn’t save your choices or send them for you. You can review your answers before deciding what to share.
          </p>
          {feedbackQuestions.map(({ id, prompt, options }) => (
            <fieldset key={id} className="min-w-0">
              <legend className="bfa-copy max-w-full font-medium">{prompt}</legend>
              <div className="mt-2 flex flex-wrap gap-2">
                {[...options, ""].map((option) => (
                  <label
                    key={option}
                    className="bfa-copy-support flex min-h-11 min-w-0 max-w-full cursor-pointer items-center gap-2 rounded-lg border border-[var(--bfa-control-border)] px-2 py-1 has-checked:border-primary has-checked:bg-muted"
                  >
                    <input
                      className="size-5 shrink-0 accent-primary"
                      type="radio"
                      autoComplete="off"
                      name={`feedback-${id}`}
                      value={option}
                      checked={choices[id] === option}
                      onChange={() => setChoices((current) => ({ ...current, [id]: option }))}
                    />
                    <span className="min-w-0 [overflow-wrap:anywhere]">{option || "Skip"}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          ))}
          <div className="flex flex-wrap gap-3">
            <button type="button" className={primaryAction} disabled={!preview} onClick={() => setReviewing(true)}>
              Preview feedback
            </button>
            <button
              type="button"
              className={quietAction}
              onClick={() => {
                setChoices({});
                heading.current?.focus();
              }}
            >
              Clear choices
            </button>
          </div>
        </>
      )}
    </section>
  );
}

function PilotFeedbackPage() {
  return (
    <LegalPage title="Pilot Feedback" lastUpdated="December 13, 2026">
      <p>
        What felt helpful, and where did we miss the mark? Your feedback is voluntary.
        You can leave without sharing anything. Your access to the journey stays the same.
      </p>

      <div className="surface-card space-y-2">
        <h2 className="bfa-h3 font-serif text-foreground">Please leave out personal details</h2>
        <p className="bfa-copy-support text-muted-foreground">
          This inbox is not monitored continuously and is not a crisis or clinical-support service.
          Please do not email confidential, identifying, or health information.
        </p>
        <p className="bfa-copy-support">
          If you need urgent help, please visit{" "}
          <Link
            to="/important-information"
            className="inline-link text-primary underline underline-offset-4"
          >
            Important Information &amp; Crisis Support
          </Link>{" "}
          or{" "}
          <Link
            to="/support"
            className="inline-link text-primary underline underline-offset-4"
          >
            Support &amp; Safety
          </Link>
          .
        </p>
      </div>

      <FeedbackCard />

      <div className="surface-card space-y-2">
        <h2 className="bfa-h3 font-serif text-foreground">If you wish to share</h2>
        <p className="bfa-copy-support">
          Email shows your address and may show your name. It is not confidential.
          You can paste your summary or use your own words.
        </p>
        <p className="bfa-copy-support">
          <a
            href="mailto:wycliffe.hicks@gmail.com?subject=Beauty%20from%20Ashes%20Pilot%20Feedback"
            className="inline-link text-primary underline underline-offset-4"
          >
            Email pilot feedback
          </a>{" "}
          to <strong className="[overflow-wrap:anywhere]">wycliffe.hicks@gmail.com</strong>
        </p>
        <p className="bfa-copy-support">If you prefer your own words, you might mention any of these.</p>
        <ul className="list-disc space-y-1 pl-5">
          <li>Which screen or day you were on.</li>
          <li>What felt unclear, rushed, or difficult.</li>
          <li>What felt supportive, grounding, or useful.</li>
          <li>Whether the language, length, or pacing felt right.</li>
          <li>Device and browser (for example, iPhone Safari or Android Chrome).</li>
        </ul>
        <p className="bfa-copy-support text-muted-foreground">
          Please leave out any personal, identifying, or health information — it is not needed to improve
          the app.
        </p>
      </div>

      <div className="surface-card space-y-2">
        <h2 className="bfa-h3 font-serif text-foreground">One question about value</h2>
        <p className="bfa-copy-support text-foreground">
          If you reached the end of the ten days, did this feel worth paying for?
          What amount would have felt fair? “Nothing” is a welcome answer.
        </p>
        <p className="bfa-copy-support text-muted-foreground">
          There is nothing to buy in this private version, and answering has no effect on your
          access. It helps us consider a future offer and what a fair one-time price might be.
          Please do not include payment details of any kind.
        </p>
      </div>

      <div className="surface-card space-y-2">
        <h2 className="bfa-h3 font-serif text-foreground">Response expectations</h2>
        <p className="bfa-copy-support text-muted-foreground">
          Feedback helps us improve the pilot. We can’t promise a personal reply or a response time.
        </p>
      </div>
    </LegalPage>
  );
}
