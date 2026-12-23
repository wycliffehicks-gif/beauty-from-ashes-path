import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { reviewStagingMessage } from "@/lib/ai/conversation/staging/private-typed-review.functions";
import type { ActiveThread } from "@/lib/ai/conversation/staging/adapter.server";

type Review = Awaited<ReturnType<typeof reviewStagingMessage>>;
interface Props {
  active: ActiveThread;
  message: string;
  preferenceOn: boolean;
  disabled: boolean;
  send: (requestId: string) => void;
  matchesPrivateSession?: () => Promise<boolean>;
}

function EarlierText({ active }: { active: ActiveThread }) {
  const earlier = active.inspection?.events.filter((event) => event.status === "delivered") ?? [];
  if (earlier.length === 0) {
    return <p className="bfa-copy-support">This is your first message. No earlier text will be included.</p>;
  }
  const messages = earlier.filter((event) => event.role !== "shared-source").length;
  const excerpts = earlier.filter((event) => event.sharedExcerpt).length;
  const other = earlier.length - messages - excerpts;
  const included = [
    messages && `${messages} earlier ${messages === 1 ? "message" : "messages"} from this conversation`,
    excerpts && `${excerpts} fictional ${excerpts === 1 ? "excerpt" : "excerpts"} you chose to share`,
    other && `${other} shared ${other === 1 ? "reading" : "readings"}`,
  ].filter(Boolean);
  return (
    <>
      <p className="bfa-copy-support">OpenAI will also receive {included.join(" and ")}.</p>
      <details data-testid="reviewed-context">
        <summary className="cursor-pointer py-2">Review the earlier text</summary>
        <ul className="mt-2 space-y-3">
          {earlier.map((event) => (
            <li key={event.eventId} className="border-l-2 border-border pl-3 [overflow-wrap:anywhere]">
              <span className="bfa-copy-support font-medium">
                {event.role === "user" ? "You" : event.role === "assistant" ? "Beauty from Ashes"
                  : event.sharedExcerpt ? "Selected fictional excerpt" : "Shared reading"}
              </span>
              <p dir="auto" className="bfa-copy whitespace-pre-wrap">{event.text}</p>
            </li>
          ))}
        </ul>
      </details>
    </>
  );
}

export function PrivateTypedReview({
  active,
  message,
  preferenceOn,
  disabled,
  send,
  matchesPrivateSession,
}: Props) {
  const review = useServerFn(reviewStagingMessage);
  const ticket = useRef(0);
  const busy = useRef(false);
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  const [working, setWorking] = useState(false);
  const [failure, setFailure] = useState("");
  const [reviewed, setReviewed] = useState<{
    result: Review;
    thread: ActiveThread;
    draft: string;
    preference: boolean;
  } | null>(null);
  // Keep the request ID only for this exact in-memory draft and authority.
  // Changing either, leaving the page, or starting a send retires it.
  useEffect(() => {
    setReviewed(null);
    setFailure("");
    setWorking(false);
    busy.current = false;
    return () => {
      ticket.current += 1;
    };
  }, [active, message, preferenceOn, disabled]);

  const current =
    !disabled &&
    reviewed?.thread === active &&
    reviewed.draft === message &&
    reviewed.preference === preferenceOn
      ? reviewed.result
      : null;
  useEffect(() => {
    if (current) reviewHeading.current?.focus();
  }, [current]);

  function keepEditing() {
    if (!current || busy.current) return;
    ++ticket.current;
    setReviewed(null);
    document.getElementById("staging-message")?.focus();
  }

  async function prepare() {
    if (disabled || busy.current || !message.trim()) return;
    const id = ++ticket.current;
    busy.current = true;
    setWorking(true);
    setFailure("");
    setReviewed(null);
    try {
      if (!(await matchesPrivateSession?.()) || ticket.current !== id) return;
      const requestId = crypto.randomUUID();
      const result = await review({
        data: {
          thread: active.thread,
          revision: active.revision,
          token: active.token,
          message,
          preferenceOn,
          requestId,
        },
      });
      if (ticket.current !== id) return;
      const visible = await matchesPrivateSession?.();
      if (!visible || ticket.current !== id) return;
      if (
        result.requestId !== requestId ||
        result.threadId !== active.thread ||
        result.revision !== active.revision
      )
        throw new Error();
      setReviewed({ result, thread: active, draft: message, preference: preferenceOn });
    } catch {
      if (ticket.current === id)
        setFailure("This message could not be prepared. Check that the private test is available.");
    } finally {
      if (ticket.current === id) {
        busy.current = false;
        setWorking(false);
      }
    }
  }
  function submit() {
    if (!current || busy.current || disabled) return;
    busy.current = true;
    ++ticket.current;
    setReviewed(null);
    document.getElementById("staging-message")?.focus();
    send(current.requestId);
  }
  return (
    <div className="mt-3 space-y-3">
      {current ? (
        <section aria-labelledby="review-message" className="surface-card space-y-3">
          <h2 className="bfa-h3 font-serif" tabIndex={-1} id="review-message" ref={reviewHeading}>
            Check your message before sending
          </h2>
          <p dir="auto" className="bfa-copy whitespace-pre-wrap [overflow-wrap:anywhere]" data-testid="reviewed-text">
            {message}
          </p>
          <p className="bfa-copy-support">
            Christian content is {preferenceOn ? "on" : "off"}.
            {preferenceOn && " To leave prayer and Scripture out, turn off the Christian content switch above and review your message again."}
            {" "}If you send, OpenAI will receive this message and your content preferences.
          </p>
          <EarlierText active={active} />
          <p className="bfa-copy-support">
            The app asks OpenAI not to store the response. We haven’t confirmed how long service logs are kept.
          </p>
          <p className="bfa-copy-support">
            AI can misunderstand what you mean. You can keep editing or leave without sending.
          </p>
          <p role="status" className="text-sm">
            Message prepared. Send after the test operator approves this request.
          </p>
          <details>
            <summary>Test operator details</summary>
            <pre className="mt-2 max-w-full overflow-auto text-xs">
              {JSON.stringify(current, null, 2)}
            </pre>
          </details>
          <div className="flex flex-wrap gap-3">
            <Button variant="outline" type="button" onClick={keepEditing}>Keep editing</Button>
            <Button type="button" onClick={submit}>Send reviewed message</Button>
          </div>
        </section>
      ) : (
        <Button disabled={disabled || working || !message.trim()} onClick={prepare}>
          {working ? "Preparing message…" : "Prepare fictional message"}
        </Button>
      )}
      {failure && (
        <p role="status" className="text-sm">
          {failure}
        </p>
      )}
    </div>
  );
}
