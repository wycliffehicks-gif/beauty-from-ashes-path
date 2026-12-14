import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { CONVERSATION_MESSAGE_MAX_CHARS } from "@/lib/ai/conversation/contract";
import { createFreeTypingRehearsal } from "@/lib/ai/conversation/service/free-typing";
import { FICTIONAL_SITUATIONS } from "./fictional-situations";

type Session = ReturnType<typeof createFreeTypingRehearsal>;
type Exchange = { message: string; receipt: string };
type Situation = (typeof FICTIONAL_SITUATIONS)[number];
type Selection = { situation: Situation; next: number; afterReceipt: number };

// Separate from the scripted preview store. No journey data or saved thread is loaded.
export function FreeTypingRehearsal({ onBack, clearEvent }: { onBack: () => void; clearEvent: string }) {
  const session = useRef<Session | null>(null);
  const sending = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const [phase, setPhase] = useState<"intro" | "typing" | "ended" | "failed">("intro");
  const [exchanges, setExchanges] = useState<Exchange[]>([]);
  const [draft, setDraft] = useState("");
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState("");
  const [selection, setSelection] = useState<Selection | null>(null);
  const nextLine = selection && exchanges.length >= selection.afterReceipt
    ? selection.situation.turns[selection.next]
    : undefined;

  const retire = useCallback(() => {
    const current = session.current;
    session.current = null;
    sending.current = false;
    current?.end();
  }, []);

  const finish = useCallback((result: "ended" | "failed") => {
    retire();
    setExchanges([]);
    setSelection(null);
    setDraft("");
    setWaiting(false);
    setError("");
    setPhase(result);
  }, [retire]);

  useEffect(() => {
    const clear = () => { if (session.current) finish("ended"); };
    // Remove the visible draft before the browser can freeze this page for Back.
    const leave = () => flushSync(clear);
    window.addEventListener(clearEvent, clear);
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener(clearEvent, clear);
      window.removeEventListener("pagehide", leave);
      retire();
    };
  }, [clearEvent, finish, retire]);

  useEffect(() => {
    if (phase === "typing") input.current?.focus();
    else heading.current?.focus();
  }, [phase]);

  function start(situation?: Situation) {
    if (session.current) return;
    try {
      session.current = createFreeTypingRehearsal();
      setSelection(situation ? { situation, next: 1, afterReceipt: 1 } : null);
      setDraft(situation?.turns[0] ?? "");
      setPhase("typing");
    } catch {
      finish("failed");
    }
  }

  function insertExample() {
    if (!session.current || sending.current || !selection || !nextLine || draft || input.current?.value !== "") return;
    setDraft(nextLine);
    setError("");
    // A custom reply doesn't skip an example. Inserting one requires another
    // receipt before we offer the next, even if the draft is edited or cleared.
    setSelection({ ...selection, next: selection.next + 1, afterReceipt: exchanges.length + 1 });
    input.current?.focus();
  }

  async function send() {
    const current = session.current;
    if (!current || sending.current) return;
    input.current?.focus();
    if (!draft.trim() || draft.length > CONVERSATION_MESSAGE_MAX_CHARS) {
      setError("Enter a fictional message within the character limit.");
      return;
    }
    sending.current = true;
    setWaiting(true);
    setError("");
    try {
      const result = await current.send(draft);
      if (session.current !== current) return;
      if (result.kind === "reply") {
        setExchanges((previous) => [...previous, { message: draft, receipt: result.text }]);
        setDraft("");
      } else if (result.kind === "invalid" || result.kind === "busy") {
        setError("This message wasn’t added. Your draft is still here.");
      } else {
        finish("failed");
      }
    } catch {
      if (session.current === current) finish("failed");
    } finally {
      if (session.current === current) {
        sending.current = false;
        setWaiting(false);
      }
    }
  }

  return (
    <main className="conversation-ui mx-auto w-full max-w-2xl space-y-4 px-4 pb-16 pt-6 [overflow-wrap:anywhere]">
      <h1 ref={heading} tabIndex={-1} className="font-serif text-2xl">Free typing</h1>
      <p className="font-medium">Use fictional details only. No AI or microphone is connected.</p>
      <p>
        Each receipt counts earlier messages in this test. Your journal stays private and Christian content
        is off. The app clears the conversation and draft when you stop or leave.
      </p>
      {phase === "typing" ? (
        <>
          <div role="log" aria-label="Test conversation" className="space-y-3">
            {exchanges.map(({ message, receipt }, index) => (
              <div key={index} className="space-y-2 rounded-md border border-border bg-card p-3">
                <p className="text-sm font-medium">You</p>
                <p dir="auto" className="whitespace-pre-wrap">{message}</p>
                <p className="rounded-md bg-muted p-2 text-sm">{receipt}</p>
              </div>
            ))}
          </div>
          {nextLine && !waiting && (
            <section className="space-y-2 rounded-lg border border-border bg-card p-4" aria-labelledby="next-example-heading">
              <h2 id="next-example-heading" className="font-serif text-lg">Another line you can try</h2>
              <p id="next-example-line" className="whitespace-pre-wrap">{nextLine}</p>
              <Button type="button" variant="outline" aria-describedby="next-example-line"
                disabled={draft.length > 0} onClick={insertExample}>
                Use next example
              </Button>
              <p className="text-sm">You can always write your own line. An example can only fill an empty draft.</p>
            </section>
          )}
          <form className="space-y-3" autoComplete="off" onSubmit={(e) => { e.preventDefault(); void send(); }}>
            <label htmlFor="free-typing-message" className="block font-medium">Fictional message</label>
            <textarea
              ref={input} id="free-typing-message" rows={3} value={draft} readOnly={waiting} autoComplete="off"
              className="w-full rounded-md border border-[var(--bfa-control-border)] bg-background px-3 py-2"
              aria-describedby="free-typing-length" aria-invalid={draft.length > CONVERSATION_MESSAGE_MAX_CHARS}
              onChange={(e) => { setDraft(e.target.value); setError(""); }}
            />
            <p id="free-typing-length" className="text-sm">{draft.length} of {CONVERSATION_MESSAGE_MAX_CHARS} characters</p>
            {error && <p role="alert">{error}</p>}
            <div className="flex flex-wrap gap-3">
              <Button type="submit" disabled={waiting}>Send test message</Button>
              <Button type="button" variant="outline" onClick={() => finish("ended")}>Stop and clear</Button>
            </div>
            <p role="status">{waiting ? "Preparing your receipt…" : ""}</p>
          </form>
        </>
      ) : (
        <>
          {phase === "ended" && <p role="status">Your test conversation and draft have been cleared.</p>}
          {phase === "failed" && <p role="alert">This test is unavailable. The conversation and draft have been cleared.</p>}
          <Button type="button" onClick={() => start()}>Start typing</Button>
          {phase !== "failed" && (
            <section className="space-y-3 border-t border-border pt-4" aria-labelledby="situations-heading">
              <h2 id="situations-heading" className="font-serif text-xl">Try a fictional situation</h2>
              <p>If you’d like a starting point, choose a title. You can edit the words before you send them.</p>
              <ul className="grid min-w-0 gap-3 sm:grid-cols-2">
                {FICTIONAL_SITUATIONS.map((situation) => (
                  <li key={situation.id} className="min-w-0 space-y-3 rounded-lg border border-border bg-card p-4">
                    <Button type="button" variant="outline" aria-describedby={`situation-${situation.id}`}
                      className="h-auto min-h-11 w-full whitespace-normal" onClick={() => start(situation)}>
                      {situation.title}
                    </Button>
                    <p id={`situation-${situation.id}`} className="whitespace-pre-wrap">{situation.turns[0]}</p>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" variant="outline" onClick={() => { retire(); onBack(); }}>Back to preview</Button>
        <Link to="/support" className="inline-flex min-h-11 items-center underline underline-offset-4">Support &amp; Safety</Link>
      </div>
    </main>
  );
}
