// Browser-only doubles loaded exclusively by check-private-text-ui.cjs.
const user = { id: "00000000-0000-4000-8000-000000000101" };
const claims = { sub: user.id, session_id: "00000000-0000-4000-8000-000000000102" };
const session = {
  user,
  access_token: "fixture." + btoa(JSON.stringify(claims)).replace(/=+$/, "") + ".fixture",
};
const thread = "00000000-0000-4000-8000-000000000103";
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
        { eventId: "1", role: "user", text: data.message },
        { eventId: "2", role: "assistant", text: reply },
      ]),
    );
  },
  setAvailable(next) {
    available = next;
    window.dispatchEvent(new Event("focus"));
  },
};
