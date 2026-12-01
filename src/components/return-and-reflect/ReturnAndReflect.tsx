import { useLayoutEffect, useRef, useState } from "react";

const feelings = ["Anxious", "Low", "Lonely", "Tired", "Grieving", "Stuck", "Not sure"] as const;
const preferences = ["Understanding", "Steadiness", "Room for a feeling", "A next step"] as const;

export type CheckIn = Readonly<{
  feeling: (typeof feelings)[number];
  preference: (typeof preferences)[number] | null;
  showSpiritual: boolean;
}>;

type Reading = Readonly<{ text: string; question: string }>;
type Closing = Readonly<{ text: string; practice?: string }>;
type Outcome<T> = { kind: "ok"; value: T } | { kind: "support" } | { kind: "unavailable" };

// Neither a temporary reply nor its form state belongs in the saved record.
export type SavedReflection = Readonly<{ checkIn: CheckIn; reading: Reading; closing: Closing }>;
export type ReflectionOperations = {
  reading: (input: CheckIn, signal: AbortSignal) => Promise<Outcome<Reading>>;
  closing: (
    input: CheckIn,
    reading: Reading,
    reply: string | null,
    signal: AbortSignal,
  ) => Promise<Outcome<Closing>>;
};

type Props = {
  showSpiritual: boolean;
  operations?: ReflectionOperations;
  onSave: (entry: SavedReflection) => void | Promise<void>;
  onLeave: () => void;
};

type Step =
  | "check-in"
  | "getting-reading"
  | "question"
  | "getting-closing"
  | "finished"
  | "saving"
  | "support"
  | "unavailable"
  | "left";

function ClosingText({ closing }: { closing: Closing }) {
  return (
    <>
      <p>{closing.text}</p>
      {closing.practice && <p>One practice you could try: {closing.practice}</p>}
    </>
  );
}

/** Render only what the visitor chose to save. Reading this view performs no operations. */
export function SavedReturnAndReflect({
  entry,
  showSpiritual,
  onDelete,
}: {
  entry: SavedReflection;
  showSpiritual: boolean;
  /** The caller binds this to one stable record and removes the view after success. */
  onDelete?: () => Promise<void>;
}) {
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteFailed, setDeleteFailed] = useState(false);
  const inFlight = useRef(false);

  async function remove() {
    if (!confirming || !onDelete || inFlight.current) return;
    inFlight.current = true;
    setDeleting(true);
    setDeleteFailed(false);
    try {
      await onDelete();
    } catch {
      setDeleteFailed(true);
    } finally {
      inFlight.current = false;
      setDeleting(false);
    }
  }
  return (
    <section aria-label="Saved reflection">
      <h2>Saved reflection</h2>
      {entry.checkIn.showSpiritual && !showSpiritual ? (
        <p>
          This reflection was saved with Christian content on. It is hidden with your current
          setting.
        </p>
      ) : (
        <>
          <p>{entry.reading.text}</p>
          <ClosingText closing={entry.closing} />
        </>
      )}
      {onDelete && (
        confirming ? (
          <div>
            <p>Delete this saved reflection?</p>
            <button type="button" disabled={deleting} onClick={() => { setConfirming(false); setDeleteFailed(false); }}>
              Keep reflection
            </button>
            <button type="button" disabled={deleting} onClick={() => void remove()}>Confirm deletion</button>
            {deleting && <p role="status">Deleting reflection…</p>}
            {deleteFailed && <p role="status">Deletion could not be confirmed. You can try again.</p>}
          </div>
        ) : <button type="button" onClick={() => setConfirming(true)}>Delete saved reflection</button>
      )}
    </section>
  );
}

// Deliberately unlinked. Only the local fictional test harness supplies operations.
export function ReturnAndReflect(props: Props) {
  // A change in spiritual preference retires the entire previous session and any pending result.
  return <Session key={String(props.showSpiritual)} {...props} />;
}

function Session({ operations, showSpiritual, onSave, onLeave }: Props) {
  const [step, setStep] = useState<Step>(operations ? "check-in" : "unavailable");
  const currentStep = useRef(step);
  const mounted = useRef(false);
  const pending = useRef<AbortController | null>(null);
  const [feeling, setFeeling] = useState<CheckIn["feeling"] | null>(null);
  const [preference, setPreference] = useState<CheckIn["preference"]>(null);
  const [checkIn, setCheckIn] = useState<CheckIn | null>(null);
  const [reading, setReading] = useState<Reading | null>(null);
  const [reply, setReply] = useState("");
  const [closing, setClosing] = useState<Closing | null>(null);
  const [saveFailed, setSaveFailed] = useState(false);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      pending.current?.abort();
    };
  }, []);

  function move(next: Step) {
    currentStep.current = next;
    setStep(next);
  }

  function active(expected: Step) {
    return mounted.current && currentStep.current === expected;
  }

  function leave() {
    if (currentStep.current === "left") return;
    move("left");
    pending.current?.abort();
    setReply("");
    setCheckIn(null);
    setReading(null);
    setClosing(null);
    setFeeling(null);
    setPreference(null);
    onLeave();
  }

  async function prepare<T>(
    waiting: "getting-reading" | "getting-closing",
    run: (signal: AbortSignal) => Promise<Outcome<T>>,
    accept: (value: T) => void,
  ) {
    const controller = new AbortController();
    pending.current = controller;
    move(waiting);
    try {
      const result = await run(controller.signal);
      if (controller.signal.aborted || !active(waiting)) return;
      if (result.kind !== "ok") return move(result.kind);
      accept(result.value);
    } catch {
      if (!controller.signal.aborted && active(waiting)) move("unavailable");
    } finally {
      if (pending.current === controller) pending.current = null;
    }
  }

  function begin() {
    if (currentStep.current !== "check-in" || !feeling || !operations) return;
    const input = { feeling, preference, showSpiritual };
    setCheckIn(input);
    return prepare(
      "getting-reading",
      (signal) => operations.reading(input, signal),
      (value) => {
        setReading(value);
        move("question");
      },
    );
  }

  function finish(withReply: boolean) {
    if (currentStep.current !== "question" || !operations || !checkIn || !reading) return;
    const sharedReply = withReply ? reply.trim() : null;
    if (withReply && !sharedReply) return;
    setReply("");
    return prepare(
      "getting-closing",
      (signal) => operations.closing(checkIn, reading, sharedReply, signal),
      (value) => {
        setClosing(value);
        move("finished");
      },
    );
  }

  async function save() {
    if (currentStep.current !== "finished" || !checkIn || !reading || !closing) return;
    move("saving");
    setSaveFailed(false);
    try {
      // Operation results may carry extra runtime fields. Only the material
      // named in the save notice belongs in the saved record.
      await onSave({
        checkIn: { feeling: checkIn.feeling, preference: checkIn.preference, showSpiritual: checkIn.showSpiritual },
        reading: { text: reading.text, question: reading.question },
        closing: closing.practice === undefined
          ? { text: closing.text }
          : { text: closing.text, practice: closing.practice },
      });
    } catch {
      if (active("saving")) {
        setSaveFailed(true);
        move("finished");
      }
      return;
    }
    if (active("saving")) leave();
  }

  if (step === "left") return null;
  return (
    <section aria-label="Return and Reflect">
      <h1>Return and Reflect</h1>
      {step === "check-in" && (
        <>
          <fieldset>
            <legend>What feels most present for you today?</legend>
            {feelings.map((option) => (
              <label key={option}>
                <input
                  type="radio"
                  name="feeling"
                  checked={feeling === option}
                  onChange={() => setFeeling(option)}
                />
                {option}
              </label>
            ))}
          </fieldset>
          <label>
            What might help today? (optional)
            <select
              value={preference ?? ""}
              onChange={(e) => setPreference(preferences.find((p) => p === e.target.value) ?? null)}
            >
              <option value="">No preference</option>
              {preferences.map((option) => (
                <option key={option}>{option}</option>
              ))}
            </select>
          </label>
          <button type="button" disabled={!feeling} onClick={() => void begin()}>
            Read my reflection
          </button>
        </>
      )}
      {(step === "getting-reading" || step === "getting-closing") && (
        <p role="status">Preparing your reflection…</p>
      )}
      {step === "question" && reading && (
        <>
          <p>{reading.text}</p>
          <label>
            {reading.question} (optional)
            <textarea value={reply} onChange={(e) => setReply(e.target.value)} />
          </label>
          <p>A reply is used for this closing. You can skip the question.</p>
          <button type="button" disabled={!reply.trim()} onClick={() => void finish(true)}>
            Use my reply
          </button>
          <button type="button" onClick={() => void finish(false)}>
            Skip the question
          </button>
        </>
      )}
      {step === "finished" && closing && (
        <>
          <ClosingText closing={closing} />
          <p>
            Saving keeps your check-in choices, reading and closing. The closing may reflect what
            you shared.
          </p>
          <button type="button" onClick={() => void save()}>
            Save and leave
          </button>
          {saveFailed && <p role="status">Your reflection could not be saved.</p>}
        </>
      )}
      {step === "saving" && <p role="status">Saving your reflection…</p>}
      {step === "unavailable" && <p role="status">A reflection is unavailable right now.</p>}
      {step === "support" && <p role="status">Support &amp; Safety is available here.</p>}
      <a href="/support">Support &amp; Safety</a>
      {step !== "saving" && (
        <button type="button" onClick={leave}>
          Leave without saving
        </button>
      )}
    </section>
  );
}
