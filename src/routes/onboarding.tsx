import {
  Link,
  createFileRoute,
  useNavigate,
  useRouter,
  useRouterState,
} from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { SupportIcon } from "@/components/Icons";
import { usePageFocus } from "@/lib/use-page-focus";
import { keepFocusAboveDock } from "@/lib/focus-dock-clearance";

import { LEGAL_BUNDLE_VERSION, usePrefs } from "@/lib/prefs";
import { AGREEMENT_COPY, OPENING_SCREENS } from "@/content/opening";

/** Stable, non-answer screen keys so real history matches the visible steps. */
const OPENING_KEYS = [...OPENING_SCREENS.map((s) => s.key), "agreement"] as const;
const SAFE_KEY = /^[a-z-]{1,32}$/;

export const Route = createFileRoute("/onboarding")({
  /**
   * `s` names the visible opening screen, so browser and Android Back and
   * Forward move exactly one screen and match the visible Back and Continue.
   * It is never answer data and never anything a person typed.
   */
  validateSearch: (search: Record<string, unknown>): { s?: string } =>
    typeof search.s === "string" && SAFE_KEY.test(search.s) ? { s: search.s } : {},
  head: () => ({
    meta: [
      { title: "Welcome — Beauty from Ashes: The First Journey" },
      {
        name: "description",
        content:
          "A private, self-paced 10-day reflection journey for adults when life feels painful, stuck or hard to carry. Not psychotherapy or crisis care.",
      },
      { property: "og:title", content: "Welcome — Beauty from Ashes" },
      {
        property: "og:description",
        content:
          "A private, self-paced 10-day reflection journey for adults. Not psychotherapy or crisis care.",
      },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: Opening,
});

const TOTAL = OPENING_SCREENS.length + 1; // four explanatory screens + agreement

function Opening() {
  const [, update] = usePrefs();
  const navigate = useNavigate();
  const router = useRouter();
  const search = Route.useSearch();
  const historyState = useRouterState({ select: (s) => s.location.state });
  const historyIndex = historyState.__TSR_index ?? router.history.length - 1;
  const returnMarker = historyState.bfaReturnToStaging;
  const returnToStaging = returnMarker === true || returnMarker === "saved-reflection";
  const destination = returnMarker === "saved-reflection" ? "/saved-reflection-staging"
    : returnMarker === true ? "/conversation-staging" : "/";
  const [adultConfirmed, setAdultConfirmed] = useState(false);
  const [termsAgreed, setTermsAgreed] = useState(false);

  const fromUrl = search.s ? OPENING_KEYS.indexOf(search.s as (typeof OPENING_KEYS)[number]) : -1;
  const step = fromUrl >= 0 ? fromUrl : 0;

  // A staging visit starts on the first screen and pushes one entry per step.
  // Restore its starting index after reload only when that count matches the
  // current step. An ordinary direct link has no staging trail to walk back.
  const entryHistoryIndex = useRef<number | null>(null);
  if (entryHistoryIndex.current === null) {
    const savedIndex = historyState.bfaStagingOpeningIndex;
    const validStagingIndex = returnToStaging && typeof savedIndex === "number" &&
      Number.isSafeInteger(savedIndex) && savedIndex >= 0 && historyIndex - savedIndex === step;
    entryHistoryIndex.current = validStagingIndex ? savedIndex : historyIndex;
  }

  const isAgreement = step === OPENING_SCREENS.length;
  const canAdvance = !isAgreement || (adultConfirmed && termsAgreed);

  const goToStep = (next: number, opts: { replace?: boolean } = {}) => {
    const key = OPENING_KEYS[Math.max(0, Math.min(OPENING_KEYS.length - 1, next))];
    if (key === search.s) return;
    navigate({
      to: "/onboarding",
      search: { s: key },
      state: returnToStaging ? {
        bfaReturnToStaging: returnMarker,
        bfaStagingOpeningIndex: entryHistoryIndex.current ?? historyIndex,
      } : {},
      replace: opts.replace,
    });
    if (typeof window !== "undefined") window.scrollTo(0, 0);
  };

  const goBack = () => {
    if (step <= 0) return;
    const depth = historyIndex - (entryHistoryIndex.current ?? historyIndex);
    if (depth > 0) {
      router.history.back();
      if (typeof window !== "undefined") window.scrollTo(0, 0);
      return;
    }
    goToStep(step - 1, { replace: true });
  };





  // Replace the entry that started this visit only after our pushed history
  // entries have collapsed. The staging return is confined to this tab.
  const [collapsing, setCollapsing] = useState(false);
  // Immediate (pre-rerender) single-flight guard: a rapid double activation must
  // not be able to issue a second history.go.
  const acceptStarted = useRef(false);
  useEffect(() => {
    if (!collapsing) return;
    const entry = entryHistoryIndex.current ?? historyIndex;
    if (historyIndex === entry) {
      setCollapsing(false);
      navigate({ to: destination, replace: true });
    }
  }, [collapsing, historyIndex, navigate, destination]);

  const accept = () => {
    if (!canAdvance) return;
    if (acceptStarted.current) return;
    acceptStarted.current = true;
    update({
      onboarded: true,
      legalAcceptance: {
        version: LEGAL_BUNDLE_VERSION,
        acceptedAt: new Date().toISOString(),
      },
    });
    // Collapse only the history entries this onboarding visit pushed, then
    // replace the remaining entry with the destination, so browser/Android Back after
    // Begin cannot reveal an earlier onboarding screen. Unrelated prior
    // site/browser history is never erased.
    const depth = historyIndex - (entryHistoryIndex.current ?? historyIndex);
    if (depth <= 0) {
      navigate({ to: destination, replace: true });
      return;
    }
    setCollapsing(true);
    router.history.go(-depth);
  };

  // Announce client entry and each opening step, but never the temporary
  // historical screens collapsed after acceptance. A direct load stays quiet.
  const mainRef = usePageFocus({
    screenKey: `opening:${step}`,
    ready: !acceptStarted.current,
  });


  return (
    <div className="journey-page">
      <div className="container-page flex min-h-[100dvh] flex-col">
        <header className="grid grid-cols-2 items-center gap-2 bfa-top-safe pb-1 sm:grid-cols-[auto_minmax(0,1fr)_auto]">
          {step > 0 ? (
            <button
              type="button"
              onClick={goBack}
              className="journey-chrome-btn journey-chrome-btn-labelled col-start-1 row-start-1 justify-self-start"
              aria-label="Back"
            >
              <span aria-hidden className="shrink-0">←</span>
              <span className="min-w-0 [overflow-wrap:anywhere]">Back</span>
            </button>
          ) : (
            <span aria-hidden className="min-h-[44px] min-w-[44px]" />
          )}
          <p className="journey-chrome-label col-span-2 row-start-2 min-w-0 text-center text-muted-foreground sm:col-span-1 sm:col-start-2 sm:row-start-1">
            {step + 1} of {TOTAL}
          </p>
          <Link
            to="/support"
            className="journey-chrome-btn journey-chrome-btn-labelled col-start-2 row-start-1 justify-self-end sm:col-start-3"
            aria-label="Support and safety"
            title="Support and safety"
          >
            <span aria-hidden className="shrink-0"><SupportIcon /></span>
            <span className="min-w-0 [overflow-wrap:anywhere]">Support</span>
          </Link>
        </header>

        <main ref={mainRef} onFocusCapture={keepFocusAboveDock} className="bfa-safe-center journey-main flex-1 py-2 outline-none">
          {isAgreement ? (
            <AgreementScreen
              adultConfirmed={adultConfirmed}
              termsAgreed={termsAgreed}
              setAdultConfirmed={setAdultConfirmed}
              setTermsAgreed={setTermsAgreed}
            />
          ) : (
            <ExplanatoryScreen index={step} />
          )}
        </main>

        <nav aria-label="Opening navigation" className="journey-dock">
          <button
            type="button"
            data-testid="opening-continue"
            disabled={!canAdvance || collapsing}
            aria-disabled={!canAdvance || collapsing}
            onClick={() => {
              // Inert on every opening screen reached during the collapse.
              if (collapsing) return;
              if (isAgreement) accept();
              else goToStep(step + 1);
            }}
            className="btn-primary-journey w-full"
          >
            {collapsing
              ? "Opening your journey…"
              : isAgreement
                ? AGREEMENT_COPY.beginLabel
                : "Continue"}
          </button>
          {isAgreement && !canAdvance && !collapsing && (
            <p className="bfa-copy-support pt-2 text-center text-muted-foreground">
              Please confirm both statements above to continue.
            </p>
          )}
        </nav>
      </div>
    </div>
  );
}

function ExplanatoryScreen({ index }: { index: number }) {
  const screen = OPENING_SCREENS[index];
  return (
    <section className="space-y-5" data-screen={screen.key}>
      <p className="eyebrow">{screen.eyebrow}</p>
      <h1 className="bfa-heading bfa-h1 font-serif">{screen.title}</h1>
      <hr className="gold-seam w-24" />
      <p className="bfa-copy-lead text-foreground">{screen.lead}</p>
      <ul className="space-y-3.5">
        {screen.points.map((p) => (
          <li key={p} className="bfa-copy flex gap-3 text-foreground">
            <span aria-hidden className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[color:var(--gold)]" />
            <span>{p}</span>
          </li>
        ))}
      </ul>
      {screen.closing && (
        <p className="bfa-copy italic text-muted-foreground">{screen.closing}</p>
      )}
    </section>
  );
}

function AgreementScreen({
  adultConfirmed,
  termsAgreed,
  setAdultConfirmed,
  setTermsAgreed,
}: {
  adultConfirmed: boolean;
  termsAgreed: boolean;
  setAdultConfirmed: (v: boolean) => void;
  setTermsAgreed: (v: boolean) => void;
}) {
  return (
    <section className="space-y-4" data-screen="agreement">
      <p className="eyebrow">{AGREEMENT_COPY.eyebrow}</p>
      <h1 className="bfa-heading bfa-h1 font-serif">{AGREEMENT_COPY.title}</h1>
      <p className="bfa-copy-lead text-foreground">{AGREEMENT_COPY.lead}</p>

      <div className="rounded-xl border border-border bg-card p-4">
        <p className="eyebrow">What this is</p>
        <ul className="bfa-copy mt-2 space-y-2 text-foreground">
          {AGREEMENT_COPY.isPoints.map((p) => (
            <li key={p}>· {p}</li>
          ))}
        </ul>
        <p className="eyebrow mt-4">What it is not</p>
        <ul className="bfa-copy mt-2 space-y-2 text-foreground">
          {AGREEMENT_COPY.isNotPoints.map((p) => (
            <li key={p}>· {p}</li>
          ))}
        </ul>
      </div>

      <p className="bfa-copy-support text-muted-foreground">
        {AGREEMENT_COPY.automatedProcessingSentence}
      </p>
      <p className="bfa-copy-support text-muted-foreground">{AGREEMENT_COPY.safetySentence}</p>

      {/* A standalone, readable link row — the three documents, nothing else. */}
      <p className="bfa-copy-support text-muted-foreground">
        <Link to="/terms" target="_blank" className="inline-link text-primary underline underline-offset-4">
          Terms
        </Link>
        {" · "}
        <Link to="/privacy" target="_blank" className="inline-link text-primary underline underline-offset-4">
          Privacy
        </Link>
        {" · "}
        <Link
          to="/important-information"
          target="_blank"
          className="inline-link text-primary underline underline-offset-4"
        >
          Important Information
        </Link>
      </p>

      <label className="flex min-h-[52px] items-start gap-3 rounded-xl border border-[color:var(--bfa-control-border)] bg-card p-4">
        <input
          type="checkbox"
          data-testid="agree-adult"
          checked={adultConfirmed}
          onChange={(e) => setAdultConfirmed(e.target.checked)}
          className="mt-1 h-6 w-6 shrink-0"
        />
        <span className="bfa-copy text-foreground">
          {AGREEMENT_COPY.adultLabel}
        </span>
      </label>

      <label className="flex min-h-[52px] items-start gap-3 rounded-xl border border-[color:var(--bfa-control-border)] bg-card p-4">
        <input
          type="checkbox"
          data-testid="agree-terms"
          checked={termsAgreed}
          onChange={(e) => setTermsAgreed(e.target.checked)}
          className="mt-1 h-6 w-6 shrink-0"
        />
        <span className="bfa-copy text-foreground">
          {AGREEMENT_COPY.termsLabel}
        </span>
      </label>
    </section>
  );
}
