import { useEffect, useRef, useState, type ComponentType, type FormEvent } from "react";
import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { StagingConsole } from "./StagingConsole";

import {
  privateSessionVisibilityKey,
  privateTypedReviewEnabled,
} from "./private-session-visibility";

export type SavedReflectionPanelProps = {
  matchesPrivateSession: () => Promise<boolean>;
  sessionId: string;
};

type View = "checking" | "signed-out" | "signed-in" | "unavailable";

/** Private UI entry only. Every staging operation still verifies Auth and its
 * expiring allowlist on the server; a displayed session grants no access. */
export function PrivateStagingSignIn({
  privateReview = privateTypedReviewEnabled(),
  previewIsOpen,
  savedReflectionPanel: SavedReflectionPanel,
}: {
  privateReview?: boolean;
  previewIsOpen?: () => boolean;
  savedReflectionPanel?: ComponentType<SavedReflectionPanelProps>;
} = {}) {
  const strictSession = privateReview || !!SavedReflectionPanel;
  const [view, setView] = useState<View>("checking");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("Checking sign-in status…");
  const [email, setEmail] = useState("");
  const [codeSent, setCodeSent] = useState(false);
  const [code, setCode] = useState("");
  const [consoleKey, setConsoleKey] = useState(0);
  const alive = useRef(false);
  const epoch = useRef(0);
  const pending = useRef(false);
  const identity = useRef<string | null>(null);
  const generation = useRef(0);
  const subscription = useRef<(() => void) | null>(null);
  // Deliberate local sign-out keeps this page closed even if its request fails
  // or an earlier session notification arrives. Only a new manual sign-in
  // clears this local UI fence; server authorization remains independent.
  const signedOut = useRef(false);

  function showIdentity(id: string | null, reset = false) {
    if (identity.current !== id || reset) {
      identity.current = id;
      generation.current += 1;
      setConsoleKey(generation.current);
    }
    setEmail("");
    setCode("");
    setCodeSent(false);
    setView(id ? "signed-in" : "signed-out");
  }

  function unavailableSession() {
    showIdentity(null, true);
    setView("unavailable");
    setStatus(
      "Your testing session changed or could not be checked. Check sign-in status to continue.",
    );
  }

  // The callback belongs to this mounted generation. Check SDK storage again
  // before sending or displaying a result, even if its Auth event is delayed.
  async function matchesPrivateSession() {
    const current = () =>
      previewIsOpen?.() !== false &&
      alive.current &&
      consoleKey === generation.current &&
      !!identity.current;
    if (!current()) return false;
    try {
      const { data, error } = await supabase.auth.getSession();
      if (!current()) return false;
      if (!error && privateSessionVisibilityKey(data.session) === identity.current) return true;
    } catch {
      if (!current()) return false;
    }
    unavailableSession();
    return false;
  }

  function subscribe() {
    if (subscription.current) return;
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (!alive.current || event === "INITIAL_SESSION" || signedOut.current) return;
      ++epoch.current;
      pending.current = false;
      setBusy(false);
      const id =
        event === "SIGNED_OUT"
          ? null
          : strictSession
            ? privateSessionVisibilityKey(session)
            : (session?.user.id ?? null);
      if (session && event !== "SIGNED_OUT" && !id) {
        unavailableSession();
        return;
      }
      showIdentity(id, event === "SIGNED_OUT");
      setStatus(id ? "Signed in for fictional testing." : "You are signed out.");
    });
    subscription.current = () => data.subscription.unsubscribe();
  }

  async function checkIdentity() {
    if (pending.current || signedOut.current) return;
    const ticket = ++epoch.current;
    pending.current = true;
    setBusy(true);
    setView("checking");
    setStatus("Checking sign-in status…");
    try {
      subscribe();
      const { data, error } = await supabase.auth.getUser();
      if (!alive.current || ticket !== epoch.current) return;
      if (error && error.name !== "AuthSessionMissingError") throw new Error();
      let id = error ? null : (data.user?.id ?? null);
      if (id && strictSession) {
        const local = await supabase.auth.getSession();
        if (!alive.current || ticket !== epoch.current) return;
        if (local.error || local.data.session?.user.id !== id) throw new Error();
        id = privateSessionVisibilityKey(local.data.session);
        if (!id) throw new Error();
      }
      showIdentity(id);
      setStatus(
        data.user && !error
          ? "Signed in for fictional testing."
          : "Sign in with your existing fictional tester account.",
      );
    } catch {
      if (!alive.current || ticket !== epoch.current) return;
      showIdentity(null, true);
      setView("unavailable");
      setStatus("We couldn’t check sign-in status. Please try again.");
    } finally {
      if (alive.current && ticket === epoch.current) {
        pending.current = false;
        setBusy(false);
      }
    }
  }

  useEffect(() => {
    alive.current = true;
    void checkIdentity();
    return () => {
      alive.current = false;
      // Invalidate the latest operation, not the mount's earlier counter value.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      ++epoch.current;
      pending.current = false;
      subscription.current?.();
      subscription.current = null;
    };
    // This subscription is owned by this mount. Its callbacks use only refs
    // and stable setters, never a captured credential or rendered session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function requestCode(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    if (previewIsOpen?.() === false || pending.current || view !== "signed-out" || !email.trim())
      return;
    const submittedEmail = email.trim();
    signedOut.current = false;
    pending.current = true;
    const ticket = ++epoch.current;
    setBusy(true);
    setCode("");
    setCodeSent(false);
    setStatus("Requesting a sign-in code…");
    try {
      const { error } = await supabase.auth.signInWithOtp({
        email: submittedEmail,
        options: { shouldCreateUser: false },
      });
      if (!alive.current || ticket !== epoch.current) return;
      if (error) throw new Error();
      setEmail(submittedEmail);
      setCodeSent(true);
      setStatus(
        "If this email belongs to an existing tester account, a sign-in code has been sent. Enter the 6-digit code from the email.",
      );
    } catch {
      if (!alive.current || ticket !== epoch.current) return;
      setCodeSent(false);
      setStatus("We couldn’t request a sign-in code. Check the email address and try again.");
    } finally {
      if (alive.current && ticket === epoch.current) {
        pending.current = false;
        setBusy(false);
      }
    }
  }

  async function verifyCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const submittedCode = code.trim();
    if (
      previewIsOpen?.() === false ||
      pending.current ||
      view !== "signed-out" ||
      !codeSent ||
      !email.trim() ||
      !/^\d{6}$/.test(submittedCode)
    )
      return;
    signedOut.current = false;
    pending.current = true;
    const ticket = ++epoch.current;
    setBusy(true);
    setStatus("Checking the sign-in code…");
    try {
      const { data, error } = await supabase.auth.verifyOtp({
        email: email.trim(),
        token: submittedCode,
        type: "email",
      });
      if (!alive.current || ticket !== epoch.current) return;
      if (error || !data.session || !data.user || data.session.user.id !== data.user.id)
        throw new Error();
      const id = strictSession ? privateSessionVisibilityKey(data.session) : data.user.id;
      if (!id) throw new Error();
      showIdentity(id);
      setStatus("Signed in for fictional testing.");
    } catch {
      if (!alive.current || ticket !== epoch.current) return;
      setCode("");
      setStatus("Sign-in was not completed. Check the code or request a new one.");
    } finally {
      if (alive.current && ticket === epoch.current) {
        pending.current = false;
        setBusy(false);
      }
    }
  }

  async function signOut() {
    if (pending.current) return;
    signedOut.current = true;
    pending.current = true;
    const ticket = ++epoch.current;
    // Clear the private console synchronously, before any remote logout wait.
    showIdentity(null, true);
    setBusy(true);
    setStatus("Signing out on this device…");
    try {
      const { error } = await supabase.auth.signOut({ scope: "local" });
      if (!alive.current || ticket !== epoch.current) return;
      if (error) throw new Error();
      setStatus("Signed out on this device.");
    } catch {
      if (!alive.current || ticket !== epoch.current) return;
      setView("unavailable");
      setStatus(
        SavedReflectionPanel
          ? "We couldn’t confirm sign-out. The saved sample is hidden. Try signing out again."
          : "We couldn’t confirm sign-out. The conversation is hidden. Try signing out again.",
      );
    } finally {
      if (alive.current && ticket === epoch.current) {
        pending.current = false;
        setBusy(false);
      }
    }
  }

  const sessionId = identity.current?.split("/")[1];
  return (
    <>
      <section
        className="conversation-ui mx-auto max-w-3xl px-5 pt-10"
        aria-labelledby="private-staging-auth-heading"
      >
        <h1 id="private-staging-auth-heading" className="font-serif text-2xl">
          Private fictional testing
        </h1>
        <p className="mt-3">
          {SavedReflectionPanel
            ? "Use your existing fictional tester account to check one saved reflection. No password is needed."
            : privateReview
              ? "Use your existing fictional tester account. No password is needed. An approved message can be sent to the AI provider. The microphone stays off."
              : "Use your existing fictional tester account. No password is needed. Replies are simulated and the microphone stays off."}
        </p>
        <p
          role="status"
          aria-live="polite"
          data-testid="private-staging-auth-status"
          className="my-4"
        >
          {status}
        </p>
        {view === "signed-out" && !codeSent && (
          <form
            method="post"
            data-testid="private-staging-sign-in"
            onSubmit={requestCode}
            className="space-y-3"
          >
            <div>
              <label htmlFor="private-staging-email">Tester email</label>
              <input
                id="private-staging-email"
                data-testid="private-staging-email"
                type="email"
                autoComplete="email"
                autoCapitalize="none"
                spellCheck={false}
                required
                maxLength={254}
                value={email}
                disabled={busy}
                onChange={(e) => setEmail(e.target.value)}
                className="mt-1 block w-full rounded-md border border-input bg-background px-3 py-2"
              />
            </div>
            <Button type="submit" data-testid="private-staging-submit" disabled={busy}>
              Email me a sign-in code
            </Button>
          </form>
        )}
        {view === "signed-out" && codeSent && (
          <form
            method="post"
            data-testid="private-staging-code-form"
            onSubmit={verifyCode}
            className="space-y-3"
          >
            <div>
              <label htmlFor="private-staging-code">6-digit sign-in code</label>
              <input
                id="private-staging-code"
                data-testid="private-staging-code"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]{6}"
                required
                maxLength={6}
                value={code}
                disabled={busy}
                onChange={(e) => setCode(e.target.value)}
                className="mt-1 block w-full rounded-md border border-input bg-background px-3 py-2"
              />
            </div>
            <div className="flex flex-wrap gap-3">
              <Button type="submit" data-testid="private-staging-verify" disabled={busy}>
                Sign in with code
              </Button>
              <Button
                type="button"
                variant="outline"
                data-testid="private-staging-resend"
                disabled={busy}
                onClick={() => void requestCode()}
              >
                Send a new code
              </Button>
              <Button
                type="button"
                variant="ghost"
                disabled={busy}
                onClick={() => {
                  setCode("");
                  setCodeSent(false);
                  setStatus("Sign in with your existing fictional tester account.");
                }}
              >
                Use a different email
              </Button>
            </div>
          </form>
        )}
        {view === "signed-out" && (
          <div className="mt-6 border-t border-border pt-5">
            <Link
              to="/conversation-preview"
              className="font-medium text-primary underline"
              data-testid="private-staging-unauthenticated-preview"
            >
              Test the conversation without an account
            </Link>
            <p className="mt-2 text-sm text-muted-foreground">
              Uses simulated replies and temporary in-browser fictional data only. No database
              record, AI call or microphone connection.
            </p>
          </div>
        )}
        {view === "unavailable" && !signedOut.current && (
          <Button
            data-testid="private-staging-auth-retry"
            disabled={busy}
            onClick={() => void checkIdentity()}
          >
            Check sign-in status
          </Button>
        )}
        {(view === "signed-in" || view === "unavailable") && (
          <Button
            data-testid="private-staging-sign-out"
            variant="outline"
            className="mt-3"
            disabled={busy}
            onClick={() => void signOut()}
          >
            Sign out on this device
          </Button>
        )}
      </section>
      {view === "signed-in" &&
        (SavedReflectionPanel ? (
          sessionId && (
            <SavedReflectionPanel
              key={consoleKey}
              matchesPrivateSession={matchesPrivateSession}
              sessionId={sessionId}
            />
          )
        ) : (
          <StagingConsole
            key={consoleKey}
            matchesPrivateSession={privateReview ? matchesPrivateSession : undefined}
          />
        ))}
    </>
  );
}
