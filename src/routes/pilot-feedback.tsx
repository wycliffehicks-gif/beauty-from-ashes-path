import { Link, createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { LegalPage } from "@/components/LegalPage";
import {
  feedbackQuestions,
  feedbackRecipient,
  feedbackSubject,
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
  const draft = previewFeedback(choices);

  useEffect(() => {
    if (previous.current !== reviewing) heading.current?.focus();
    previous.current = reviewing;
  }, [reviewing]);

  useEffect(() => {
    const reset = () => {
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
      {reviewing && draft ? (
        <>
          <p className="bfa-copy-support">
            The app won’t send an email. Only the feedback shown here goes into your draft.
            Your journey answers and private writing stay out of it.
          </p>
          <p className="bfa-copy-support">
            To <strong className="[overflow-wrap:anywhere]">{feedbackRecipient}</strong>
            <br />
            Subject · {feedbackSubject}
          </p>
          <p data-testid="pilot-feedback-body" className="bfa-copy whitespace-pre-wrap">{draft.body}</p>
          <p className="bfa-copy-support">
            Email is not confidential. Your email app may save a draft or add a signature. If
            you send it, your email address and possibly your name will be visible to the recipient.
          </p>
          <div className="flex flex-wrap gap-3">
            <a className={primaryAction} href={draft.href}>
              Open email draft
            </a>
            <button className={quietAction} type="button" onClick={() => setReviewing(false)}>
              Edit choices
            </button>
          </div>
          <p className="bfa-copy-support text-muted-foreground">
            If no email app opens, you can copy the answers above into a new email to the address shown.
            You decide whether to send it.
          </p>
        </>
      ) : (
        <>
          <p className="bfa-copy-support">
            Answer as much or as little as you like. You can skip any question.
            The app doesn’t save these choices. You can review them before opening
            an email draft. If you send it, your email address will be visible.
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
            <button type="button" className={primaryAction} disabled={!draft} onClick={() => setReviewing(true)}>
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
        <h2 className="bfa-h3 font-serif text-foreground">Please do not send sensitive information here</h2>
        <p className="bfa-copy-support text-muted-foreground">
          This is not a therapy, counselling, pastoral-care or crisis-response channel. Please do not include
          confidential, identifying, or health information in your feedback.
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
        <h2 className="bfa-h3 font-serif text-foreground">If you prefer your own words</h2>
        <p className="bfa-copy-support">
          You can also write directly to <strong className="[overflow-wrap:anywhere]">{feedbackRecipient}</strong>.
          Email shows your address and may show your name. It is not confidential.
        </p>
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
          This is not a continuously monitored channel. Feedback you send is reviewed as part of the
          pilot process. No response time is promised.
        </p>
      </div>
    </LegalPage>
  );
}
