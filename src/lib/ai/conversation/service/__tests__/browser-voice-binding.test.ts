import { describe, expect, it } from "vitest";
import { createBrowserVoiceBinding, type BrowserVoiceHost } from "../browser-voice-binding";
import { ConversationService } from "../service";

function deferred<T>() {
  let resolve!: (result: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

function microphone() {
  const track = Object.assign(new EventTarget(), {
    kind: "audio", enabled: true, readyState: "live", failStop: false,
    stop() {
      if (this.failStop) throw new Error("fictional device error");
      this.readyState = "ended";
    },
  });
  const tracks = [track];
  const stream = Object.assign(new EventTarget(), { getTracks: () => tracks });
  return { track, tracks, stream: stream as unknown as MediaStream };
}

async function fixture() {
  const service = new ConversationService({ registryRecords: async () => [] });
  await service.ready();
  service.ensureThread("first", false);
  const device = microphone();
  const events = new EventTarget();
  const page = Object.assign(new EventTarget(), { visibilityState: "visible" as DocumentVisibilityState });
  const state = {
    consent: false,
    admitted: true,
    admissions: 0,
    requests: [] as (MediaStreamConstraints | undefined)[],
    connections: 0,
    mutedAtConnect: false,
    closed: [] as string[],
    updates: 0,
    permission: async () => device.stream,
  };
  const resource = (name: string) => ({ async close() { state.closed.push(name); } });
  const host: BrowserVoiceHost = {
    document: page,
    window: events,
    isSecureContext: true,
    takeConsent() {
      const allowed = state.consent;
      state.consent = false;
      return allowed;
    },
    async admit() {
      state.admissions++;
      return { ...resource("admission"), revalidate: async () => state.admitted };
    },
    mediaDevices: {
      async getUserMedia(constraints) {
        state.requests.push(constraints);
        return state.permission();
      },
    },
    async connect(_attempt, _admission, stream) {
      state.connections++;
      state.mutedAtConnect = stream.getTracks().every((track) => !track.enabled);
      return { connection: resource("connection"), playback: { ...resource("playback"), async stop() {} } };
    },
    onStateChange() { state.updates++; },
  };
  const binding = createBrowserVoiceBinding(service, host);
  function start() {
    state.consent = true;
    return binding.start("first");
  }
  return { binding, state, page, events, device, start, host };
}

async function until(done: () => boolean) {
  for (let i = 0; i < 60 && !done(); i++) await Promise.resolve();
  expect(done()).toBe(true);
}

describe("browser microphone and shared voice lifecycle with fictional devices", () => {
  it("retires a choice even when the controller rejects the request before admission", async () => {
    const { binding, state, start } = await fixture();
    state.consent = true;
    expect(await binding.start("missing")).toBe(false);
    expect(await binding.start("first")).toBe(false);
    expect(state.admissions).toBe(0);
    expect(await start()).toBe(true);
    state.consent = true;
    expect(await binding.resume()).toBe(false);
    await binding.pause();
    expect(await binding.resume()).toBe(false);
    expect(state.requests).toHaveLength(1);
  });

  it("requires deliberate consent and admission before a prompt, even after prior permission", async () => {
    const { binding, state, start } = await fixture();
    expect(await binding.start("first")).toBe(false);
    expect(state.admissions).toBe(0);
    state.admitted = false;
    expect(await start()).toBe(false);
    expect(state.requests).toHaveLength(0);
    state.admitted = true;
    expect(await start()).toBe(true);
    await binding.pause();
    expect(await binding.resume()).toBe(false);
    expect(state.requests).toHaveLength(1);
  });

  it("borrows muted audio only, distinguishes mute from stop and releases on Type instead", async () => {
    const { binding, state, device, start } = await fixture();
    expect(await start()).toBe(true);
    expect(state.requests).toEqual([{ audio: true, video: false }]);
    expect(state.mutedAtConnect).toBe(true);
    expect(device.track.enabled).toBe(true);
    await binding.setMuted(true);
    expect(device.track.enabled).toBe(false);
    expect(device.track.readyState).toBe("live");
    await binding.typeInstead();
    expect(device.track.readyState).toBe("ended");
    expect(state.closed.sort()).toEqual(["admission", "connection", "playback"]);
    expect(binding.snapshot().cleanupComplete).toBe(true);
  });

  it("keeps a dismissed or denied permission out of the transport", async () => {
    const { binding, state, start } = await fixture();
    state.permission = async () => { throw new DOMException("private detail", "NotAllowedError"); };
    expect(await start()).toBe(false);
    expect(state.connections).toBe(0);
    expect(binding.snapshot().error).toBe("microphone-denied");
    expect(state.closed).toEqual(["admission"]);
  });

  it("consumes a hidden start without carrying it into the next visible attempt", async () => {
    const { binding, state, page, start } = await fixture();
    page.visibilityState = "hidden";
    expect(await start()).toBe(false);
    page.visibilityState = "visible";
    expect(await binding.start("first")).toBe(false);
    expect(state.admissions).toBe(0);
    expect(state.requests).toHaveLength(0);
  });

  it("releases every track in an unexpected multi-track grant before connecting", async () => {
    const { state, device, start } = await fixture();
    device.tracks.push(microphone().track);
    expect(await start()).toBe(false);
    expect(state.connections).toBe(0);
    for (const track of device.tracks) expect(track.readyState).toBe("ended");
  });

  it("holds cleanup open on cancellation and stops a late permission grant", async () => {
    const { binding, state, device, start } = await fixture();
    const permission = deferred<MediaStream>();
    state.permission = () => permission.promise;
    const starting = start();
    await until(() => state.requests.length === 1);
    await binding.finishTalking();
    expect(binding.snapshot().cleanupComplete).toBe(false);
    permission.resolve(device.stream);
    expect(await starting).toBe(false);
    expect(device.track.readyState).toBe("ended");
    expect(state.connections).toBe(0);
    expect(binding.snapshot().cleanupComplete).toBe(true);
  });

  it("remembers a background interruption while admission is pending, even after return", async () => {
    const { state, page, start, host } = await fixture();
    const gate = deferred<void>();
    const admit = host.admit;
    host.admit = async (attempt) => { await gate.promise; return admit(attempt); };
    const starting = start();
    page.visibilityState = "hidden";
    page.dispatchEvent(new Event("visibilitychange"));
    page.visibilityState = "visible";
    page.dispatchEvent(new Event("visibilitychange"));
    gate.resolve();
    expect(await starting).toBe(false);
    expect(state.closed).toEqual(["admission"]);
    expect(state.requests).toHaveLength(0);
  });

  it("closes a late connection after hardware loss and never re-enables the microphone", async () => {
    const { binding, state, device, start, host } = await fixture();
    const gate = deferred<void>();
    const connect = host.connect;
    host.connect = async (...args) => {
      const handles = await connect(...args);
      await gate.promise;
      return handles;
    };
    const starting = start();
    await until(() => state.connections === 1);
    device.track.readyState = "ended";
    device.track.dispatchEvent(new Event("ended"));
    expect(binding.snapshot().cleanupComplete).toBe(false);
    gate.resolve();
    expect(await starting).toBe(false);
    expect(device.track.enabled).toBe(false);
    expect(binding.snapshot().cleanupComplete).toBe(true);
    expect(state.closed.sort()).toEqual(["admission", "connection", "playback"]);
  });

  for (const event of ["pagehide", "offline", "visibilitychange", "ended", "removetrack", "addtrack"]) {
    it(`closes on ${event} without automatically resuming or losing old tracks`, async () => {
      const { binding, state, page, events, device, start } = await fixture();
      expect(await start()).toBe(true);
      if (event === "visibilitychange") {
        page.visibilityState = "hidden";
        page.dispatchEvent(new Event(event));
      } else if (event === "ended") {
        device.track.readyState = "ended";
        device.track.dispatchEvent(new Event(event));
      } else if (event === "removetrack" || event === "addtrack") {
        if (event === "removetrack") device.tracks.pop();
        else device.tracks.push(microphone().track);
        device.stream.dispatchEvent(new Event(event));
      } else {
        events.dispatchEvent(new Event(event));
      }
      await until(() => state.updates === 2);
      expect(binding.snapshot().state).toBe("paused");
      expect(device.track.readyState).toBe("ended");
      for (const track of device.tracks) expect(track.readyState).toBe("ended");
      expect(state.closed.sort()).toEqual(["admission", "connection", "playback"]);
      page.visibilityState = "visible";
      page.dispatchEvent(new Event("visibilitychange"));
      events.dispatchEvent(new Event("online"));
      binding.networkRecovered();
      expect(state.requests).toHaveLength(1);

      const next = microphone();
      state.permission = async () => next.stream;
      state.consent = true;
      expect(await binding.resume()).toBe(true);
      device.track.dispatchEvent(new Event("ended"));
      expect(binding.snapshot().state).toBe("active");
      expect(state.updates).toBe(2);
      await binding.finishTalking();
    });
  }

  it("keeps an unconfirmed stop retryable without requesting another microphone", async () => {
    const { binding, device, start, events, state } = await fixture();
    expect(await start()).toBe(true);
    device.track.failStop = true;
    events.dispatchEvent(new Event("pagehide"));
    await until(() => state.updates === 2);
    expect(binding.snapshot().cleanupComplete).toBe(false);
    expect(binding.snapshot().privatePracticeAvailable).toBe(false);
    expect(await binding.resume()).toBe(false);
    device.track.failStop = false;
    await binding.retryShutdown();
    expect(binding.snapshot().cleanupComplete).toBe(true);
    expect(device.track.readyState).toBe("ended");
    expect(state.requests).toHaveLength(1);
  });
});
