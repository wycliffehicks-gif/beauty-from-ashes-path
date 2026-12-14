// Browser-only doubles loaded exclusively by check-private-text-ui.cjs.
import { confirmSelection } from "@/lib/ai/conversation/staging/excerpt";

const user = { id: "00000000-0000-4000-8000-000000000101" };
const claims = { sub: user.id, session_id: "00000000-0000-4000-8000-000000000102" };
const session = {
  user,
  access_token: "fixture." + btoa(JSON.stringify(claims)).replace(/=+$/, "") + ".fixture",
};
const thread = "00000000-0000-4000-8000-000000000103";
const previousThread = "00000000-0000-4000-8000-000000000104";
const operations = [];
const reviews = [];
let available = window.initialPrivateTestOpen;
let pending;

export const useServerFn = (operation) => operation;
export const isPrivateProjectPreview = (value) =>
  new URL(value).origin === "https://private-test.invalid";
export const readPrivatePreviewAvailability = async () => available;
export const supabase = {
  auth: {
    getUser: async () => ({ data: { user } }),
    getSession: async () => ({ data: { session } }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
  },
};

function active(revision, events) {
  return {
    kind: "active",
    thread,
    revision,
    token: "fictional-seal-" + revision,
    saved: false,
    inspection: { preferenceOn: false, events },
    microphone: "off",
  };
}

export async function reviewStagingMessage({ data }) {
  reviews.push(data);
  return { requestId: data.requestId, threadId: data.thread, revision: data.revision };
}

export async function runStagingOperation({ data }) {
  operations.push(data);
  if (data.action === "create") return active(0, []);
  if (data.action === "list") {
    return { kind: "list", threads: [{ thread: previousThread, revision: 3, savedAt: "2026-11-12T17:00:00Z" }] };
  }
  if (data.action === "reopen" && data.thread === previousThread && data.revision === 3) {
    // Older scripted exchanges lack the private typing version marker.
    return {
      ...active(4, [
        { eventId: "1", turnId: "prior-turn", role: "user", text: "Earlier test message", status: "delivered" },
        { eventId: "2", turnId: "prior-turn", role: "assistant", text: "Earlier scripted reply", status: "delivered" },
      ]),
      thread: previousThread, saved: true,
    };
  }
  if (data.action === "excerpt" && data.revision === 0 && !pending) {
    const selected = confirmSelection(data.selection);
    return active(1, [{
      eventId: "1", turnId: null, role: "shared-source", status: "delivered",
      sourceKey: "private-note", text: selected.exactText, textSha256: selected.excerptHash,
      sharedExcerpt: {
        previewId: "bfa-preview-1", sourceRevision: selected.sourceRevision,
        previewedAtIso: "2026-12-13T19:00:00.000Z",
      },
    }]);
  }
  if (data.action !== "private-append" || pending) throw new Error("Unexpected fixture operation");
  return new Promise((resolve, reject) => {
    pending = { resolve, reject, data };
  });
}

window.privateTextFixture = {
  operations,
  reviews,
  hasPending: () => Boolean(pending),
  finish(reply) {
    if (!pending) throw new Error("No pending fictional response");
    const { resolve, reject, data } = pending;
    pending = undefined;
    if (reply === null) return reject(new Error("Fictional response lost"));
    resolve(
      active(1, [
        {
          eventId: "1", role: "user", text: data.message, status: "delivered",
          turnId: "bfa-turn-e0-t1", privateTypedVersion: "bfa-private-typed-listening-v2",
        },
        {
          eventId: "2", role: "assistant", text: reply, status: "delivered",
          turnId: "bfa-turn-e0-t1", privateTypedVersion: "bfa-private-typed-listening-v2",
        },
      ]),
    );
  },
  setAvailable(next) {
    available = next;
    window.dispatchEvent(new Event("focus"));
  },
};
