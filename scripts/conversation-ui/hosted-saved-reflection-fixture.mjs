// Browser-only stand-ins for Auth and the owner-scoped rehearsal operation.
// All state is in memory and resets with the isolated browser context.
import { createElement } from "react";

export const Link = ({ to, children, ...props }) =>
  createElement("a", { href: to, ...props }, children);

const owners = new Map([
  ["riley@example.invalid", "00000000-0000-4000-8000-000000000201"],
  ["sam@example.invalid", "00000000-0000-4000-8000-000000000202"],
]);
const sample = {
  checkIn: { feeling: "Not sure", preference: null, showSpiritual: false },
  reading: {
    text: "Fictional sample: Riley paused for one quiet minute before an appointment.",
    question: "What did Riley notice?",
  },
  closing: { text: "Fictional sample: Riley chose to pause again tomorrow." },
};
const savedOwners = new Set();
const deletedOwners = new Set();
const listeners = new Set();
const operations = [];
const authActions = [];
const unexpected = [];
let session = null;
let sessionId = null;
let requestedEmail = null;
let dropWriteResponse = false;
let deferOpen = false;
let completeOpen;

function signIn(email, notify = true) {
  const id = owners.get(email);
  if (!id) throw new Error("Unknown fictional fixture owner");
  const user = { id };
  sessionId = crypto.randomUUID();
  const claims = btoa(JSON.stringify({ sub: id, session_id: sessionId })).replace(/=+$/, "");
  session = { user, access_token: "fixture." + claims + ".fixture" };
  if (notify) {
    for (const listener of listeners) listener("SIGNED_IN", session);
  }
  return { data: { user, session }, error: null };
}

export const useServerFn = (operation) => operation;
export const supabase = {
  auth: {
    getUser: async () => ({ data: { user: session?.user ?? null }, error: null }),
    getSession: async () => ({ data: { session }, error: null }),
    onAuthStateChange(listener) {
      listeners.add(listener);
      return { data: { subscription: { unsubscribe: () => listeners.delete(listener) } } };
    },
    async signInWithOtp({ email, options }) {
      authActions.push("request");
      if (
        options?.shouldCreateUser !== false ||
        options.emailRedirectTo !== window.location.origin + "/saved-reflection-staging"
      ) {
        unexpected.push("Invalid private sign-in destination or account creation setting");
        throw new Error("Expected an existing tester returning to the saved sample");
      }
      requestedEmail = email;
      return { data: {}, error: null };
    },
    async verifyOtp({ email, token, type }) {
      authActions.push("code");
      if (type !== "email" || token !== "123456" || email !== requestedEmail) {
        return { data: {}, error: { name: "InvalidCode" } };
      }
      requestedEmail = null;
      return signIn(email);
    },
    async signOut({ scope }) {
      if (scope !== "local") throw new Error("Expected a local sign-out");
      session = null;
      sessionId = null;
      requestedEmail = null;
      for (const listener of listeners) listener("SIGNED_OUT", null);
      return { error: null };
    },
  },
};

function finishWrite(status) {
  if (dropWriteResponse) {
    dropWriteResponse = false;
    throw new Error("Fictional connection interruption after the write");
  }
  return { status };
}

export async function runPrivateSavedReflection({ data, headers }) {
  if (
    !session ||
    Object.keys(data).length !== 1 ||
    new Headers(headers).get("x-bfa-saved-session") !== sessionId
  )
    return forbidden();
  const owner = session.user.id;
  operations.push(data.action);
  switch (data.action) {
    case "list":
      if (deletedOwners.has(owner)) return { status: "deleted" };
      return savedOwners.has(owner) ? { status: "present" } : { status: "absent", sample };
    case "save":
      if (deletedOwners.has(owner)) throw new Error("Sample was deleted");
      savedOwners.add(owner);
      return finishWrite("saved");
    case "open": {
      const result = savedOwners.has(owner)
        ? { status: "opened", entry: sample }
        : { status: "absent" };
      if (deferOpen) {
        deferOpen = false;
        await new Promise((resolve) => {
          completeOpen = resolve;
        });
      }
      return result;
    }
    case "delete":
      if (!savedOwners.delete(owner)) return { status: "absent" };
      deletedOwners.add(owner);
      return finishWrite("deleted");
    default:
      return forbidden();
  }
}

function forbidden() {
  unexpected.push("Unexpected server operation");
  throw new Error("Unexpected server operation");
}

// Any attempt to call an unrelated staging operation fails the test, even if
// the UI catches its error before a network request can be made.
export const reviewStagingMessage = forbidden;
export const runStagingOperation = forbidden;

window.savedWalkthroughFixture = {
  operations,
  authActions,
  unexpected,
  // Model the SDK's result when a link is opened in another tab. There is
  // no real email, token, navigation or persisted session in this fixture.
  completeEmailLink(notify) {
    if (!requestedEmail) throw new Error("No pending sign-in email");
    const email = requestedEmail;
    requestedEmail = null;
    signIn(email, notify);
  },
  dropNextWriteResponse() {
    dropWriteResponse = true;
  },
  deferNextOpen() {
    deferOpen = true;
  },
  hasPendingOpen: () => Boolean(completeOpen),
  resolveOpen() {
    const resolve = completeOpen;
    completeOpen = undefined;
    resolve();
  },
  switchToOtherOwner() {
    signIn("sam@example.invalid");
  },
};
