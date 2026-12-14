// Inactive browser integration. No route imports this, and constructing a
// binding never prompts for permission or opens a provider connection.
import {
  createBrowserCapturePort,
  type BrowserCaptureEnvironment,
  type BrowserVoiceCapture,
} from "./browser-capture";
import type { ConversationService } from "./service";
import type { VoiceAdmission, VoiceAttempt, VoiceCapture } from "./voice-lifecycle";
import { ConversationVoiceBinding, type VoiceServicePorts } from "./voice-service-binding";

export interface BrowserVoiceHost extends BrowserCaptureEnvironment {
  document: EventTarget & Pick<Document, "visibilityState">;
  window: EventTarget;
  /** Consume the person's deliberate choice on each Start or Resume. A
   * previously granted browser permission does not replace this choice. */
  takeConsent(action: "start" | "resume", storeId: string | null): boolean;
  /** The server independently owns permission, expiry and usage limits. */
  admit: VoiceServicePorts["admit"];
  /** Borrow this initially muted stream only for the given attempt. The
   * transport must not clone or replace its tracks, store audio or auto-resume. */
  connect(
    attempt: VoiceAttempt,
    admission: VoiceAdmission,
    stream: MediaStream,
  ): ReturnType<VoiceServicePorts["connect"]>;
  /** Read the latest binding snapshot when an external event starts or
   * finishes shutdown, including any unconfirmed resources. */
  onStateChange(): void;
}

export function createBrowserVoiceBinding(service: ConversationService, host: BrowserVoiceHost) {
  const acquire = createBrowserCapturePort(host);
  const visible = () => host.document.visibilityState === "visible";
  const streams = new WeakMap<VoiceCapture, (owner: VoiceAttempt) => MediaStream>();

  function interrupted(attempt: VoiceAttempt) {
    if (attempt.signal.aborted) return;
    // connectionLost fences the exact attempt synchronously. The shared
    // controller keeps closing late handles and owns any explicit retry.
    const stopped = binding.connectionLost(attempt);
    void stopped.then(() => host.onStateChange());
    host.onStateChange();
  }

  // Consume a single explicit choice at invocation. The shared controller
  // may reject an unknown thread or duplicate start before calling admit.
  // In those cases an old choice must not carry into the next request.
  function chosen(action: "start" | "resume", storeId: string | null) {
    try {
      return host.takeConsent(action, storeId) === true;
    } catch {
      return false;
    }
  }
  class BrowserBinding extends ConversationVoiceBinding {
    override async start(storeId: string) {
      return chosen("start", storeId) && super.start(storeId);
    }
    override async resume() {
      return chosen("resume", this.snapshot().storeId) && super.resume();
    }
  }

  const binding = new BrowserBinding(service, {
    async admit(attempt) {
      const { signal } = attempt;
      if (
        signal.aborted ||
        !visible() ||
        !host.isSecureContext ||
        !host.mediaDevices
      ) {
        throw new Error("voice-start-unavailable");
      }
      // Start listening before either admission or permission can suspend.
      const stop = () => interrupted(attempt);
      host.window.addEventListener("pagehide", stop, { signal });
      host.window.addEventListener("offline", stop, { signal });
      host.document.addEventListener("visibilitychange", () => {
        if (!visible()) stop();
      }, { signal });
      return host.admit(attempt);
    },

    async acquireCapture(attempt) {
      if (!visible()) return { kind: "unavailable" };
      const result = await acquire(attempt);
      if (result.kind !== "granted") return result;

      // Only the existing browser port produces this handle. Return it to
      // the controller on every failure, even after a late permission grant.
      const capture = result.capture as BrowserVoiceCapture;
      const { stream } = capture;
      const { signal } = attempt;
      try {
        const [track] = stream.getTracks();
        const verify = (owner: VoiceAttempt) => {
          const tracks = stream.getTracks();
          if (
            owner !== attempt ||
            signal.aborted ||
            !visible() ||
            tracks.length !== 1 ||
            tracks[0] !== track ||
            track.kind !== "audio" ||
            track.readyState !== "live"
          ) {
            throw new Error("voice-input-unavailable");
          }
          return stream;
        };
        verify(attempt);
        const stop = () => interrupted(attempt);
        track.addEventListener("ended", stop, { signal });
        stream.addEventListener("removetrack", stop, { signal });
        stream.addEventListener("addtrack", stop, { signal });

        const handle: VoiceCapture = {
          async setMuted(muted) {
            if (!muted) verify(attempt);
            await capture.setMuted(muted);
          },
          close: () => capture.close(),
        };
        streams.set(handle, verify);
        return { kind: "granted", capture: handle };
      } catch {
        return { kind: "unavailable", capture };
      }
    },

    async connect(attempt, admission, capture) {
      const stream = streams.get(capture)?.(attempt);
      if (!stream) throw new Error("voice-input-unavailable");
      return host.connect(attempt, admission, stream);
    },
  });

  return binding;
}
