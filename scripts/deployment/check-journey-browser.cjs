// Run through check-journey-browser.sh against the current AI-off Node build.
const assert = require("node:assert/strict");
const { spawn, execFileSync } = require("node:child_process");
const { once } = require("node:events");
const path = require("node:path");
const { mkdtemp, rm } = require("node:fs/promises");
const { tmpdir } = require("node:os");
const { setTimeout: delay } = require("node:timers/promises");
const { pathToFileURL } = require("node:url");
const { chromium } = require(process.env.BFA_PLAYWRIGHT_MODULE);

const source = path.resolve(__dirname, "../..");
const origin = "http://127.0.0.1:4178";
const days = Array.from({ length: 10 }, (_, i) => i + 1);
const note = "FICTIONAL_UNSAVED_REVIEW_NOTE";
const rowId = (day) => "day-row-day-" + String(day).padStart(2, "0");

function checkLoopback() {
  const ip = (...args) => JSON.parse(execFileSync("/usr/sbin/ip", ["-j", ...args], { encoding: "utf8" }));
  const interfaces = ip("link").map((x) => x.ifname);
  assert.deepEqual(interfaces, ["lo"], "requires a loopback-only namespace");
  assert.ok([...ip("route"), ...ip("-6", "route")].every((route) => route.dev === "lo"));
}

async function startServer() {
  const child = spawn(process.execPath, ["--import", pathToFileURL(path.join(__dirname, "no-outbound-fetch.mjs")).href,
    path.join(__dirname, "start-cloud.mjs")], {
    cwd: source,
    env: { NODE_ENV: "production", HOST: "127.0.0.1", PORT: "4178",
      JOURNEY_AI_ENABLED: "false", JOURNEY_AI_RELEASE_READY: "false", LIVE_AI_ENABLED: "false" },
    stdio: ["ignore", "ignore", "inherit", "ipc"],
  });
  const stopped = once(child, "exit");
  let installed = false;
  child.on("message", (msg) => {
    if (msg?.type === "bfa-smoke-fetch-guard" && msg.event === "installed") installed = true;
  });
  const api = {
    async ready() {
      for (let i = 0; i < 80; i++) {
        assert.equal(child.exitCode, null, "server exited before serving the journey");
        try {
          const response = await fetch(origin, { signal: AbortSignal.timeout(1000) });
          await response.arrayBuffer();
          if (response.ok && installed) return;
        } catch { /* listener is not ready yet */ }
        await delay(250);
      }
      throw new Error("AI-off Node build did not become ready with outbound fetch blocked");
    },
    async checkGuard() {
      assert.equal(child.exitCode, null, "server exited during the journey");
      const reply = once(child, "message", { signal: AbortSignal.timeout(3000) });
      child.send({ type: "bfa-smoke-fetch-guard-status" });
      const [msg] = await reply;
      assert.equal(msg.event, "status");
      assert.equal(msg.installed, true);
      assert.equal(msg.attempts, 0);
    },
    async close() {
      if (child.exitCode === null && child.signalCode === null) child.kill();
      const force = setTimeout(() => child.kill("SIGKILL"), 2000);
      try { await stopped; } finally { clearTimeout(force); }
    },
  };
  return api;
}

async function guardBrowser(context, errors) {
  await context.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin === origin || ["blob:", "data:", "about:"].includes(url.protocol)) return route.continue();
    if (url.hostname === "fonts.googleapis.com" && route.request().resourceType() === "stylesheet") {
      return route.fulfill({ status: 200, contentType: "text/css", body: "" });
    }
    errors.push("unexpected off-origin request to " + url.hostname);
    return route.abort("blockedbyclient");
  });
  context.on("page", (page) => page.on("pageerror", (err) => errors.push(err.message)));
  await context.exposeBinding("recordForbiddenJourneyCall", (_source, name) => errors.push(name));
  await context.addInitScript(() => {
    window.WebSocket = class { constructor() { void window.recordForbiddenJourneyCall("WebSocket"); throw new Error("WebSocket blocked"); } };
    if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = async () => {
      await window.recordForbiddenJourneyCall("microphone"); throw new Error("microphone blocked");
    };
    navigator.sendBeacon = () => { void window.recordForbiddenJourneyCall("beacon"); return false; };
    const open = window.open.bind(window);
    window.journeyPrintCalls = 0;
    window.open = (...args) => {
      const popup = open(...args);
      if (popup) popup.print = () => { window.journeyPrintCalls++; };
      return popup;
    };
  });
}

async function goForward(page, button) {
  const before = page.url();
  await button.click();
  await page.waitForURL((url) => url.href !== before);
}

async function acceptAgreement(page) {
  const begin = page.getByTestId("opening-continue");
  await page.getByTestId("agree-adult").waitFor({ state: "visible" });
  assert.equal(await begin.isDisabled(), true);
  await page.getByTestId("agree-adult").check();
  assert.equal(await begin.isDisabled(), true);
  await page.getByTestId("agree-terms").check();
  await begin.click();
}

async function checkOfflineSupport(browser, errors) {
  const context = await browser.newContext({ serviceWorkers: "allow", viewport: { width: 390, height: 844 } });
  try {
    await guardBrowser(context, errors);
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    await page.goto(origin, { waitUntil: "networkidle" });
    await page.waitForFunction(() => navigator.serviceWorker.controller?.state === "activated");

    // Support has never been opened in this profile. Use the ordinary landing-page link after losing connectivity.
    const homeLink = page.getByRole("link", { name: "Support & Safety", exact: true }).first();
    await homeLink.waitFor();
    await context.setOffline(true);
    await homeLink.click();
    await page.waitForURL(origin + "/support");
    await page.getByRole("heading", { name: "Support & Safety", exact: true }).waitFor();
    for (const href of ["tel:911", "tel:988", "sms:988"]) {
      await page.locator(`a[href="${href}"]`).first().waitFor({ state: "visible" });
    }

    const first = await page.goto(origin + "/support/", { waitUntil: "domcontentloaded" });
    assert.ok(first?.fromServiceWorker() && first.ok(), "worker serves offline support on a direct visit");
    await page.getByRole("heading", { name: "Support & Safety", exact: true }).waitFor();
    assert.match(await page.locator("main").innerText(), /You are offline/);

    // Simulate the browser evicting cached files without uninstalling its active worker.
    await page.evaluate(async () => Promise.all((await caches.keys()).map((key) => caches.delete(key))));
    const day = await page.goto(origin + "/day/2", { waitUntil: "domcontentloaded" });
    assert.ok(day?.fromServiceWorker());
    assert.equal(day.status(), 503);
    // Follow the offline fallback with only the keyboard. No phone or text link is activated.
    await page.setViewportSize({ width: 320, height: 640 });
    await page.emulateMedia({ forcedColors: "active", reducedMotion: "reduce" });
    const session = await context.newCDPSession(page);
    await session.send("Page.setFontSizes", { fontSizes: { standard: 32 } });
    const supportLink = page.getByRole("link", { name: "Support & Safety", exact: true });
    await page.keyboard.press("Tab");
    assert.ok(await supportLink.evaluate(link => link === document.activeElement));
    await page.keyboard.press("Enter");
    await page.waitForURL(origin + "/support");
    await page.getByRole("heading", { name: "Support & Safety", exact: true }).waitFor();
    assert.match(await page.locator("main").innerText(), /This app is not monitored/);
    assert.ok(await page.evaluate(() =>
      getComputedStyle(document.documentElement).fontSize === "32px" &&
      matchMedia("(forced-colors: active)").matches &&
      matchMedia("(prefers-reduced-motion: reduce)").matches
    ), "enlarged text and accessibility settings applied");
    assert.ok(await page.evaluate(() =>
      document.documentElement.scrollWidth <= document.documentElement.clientWidth
    ), "offline support fits the narrow screen without sideways scrolling");
    for (const href of ["tel:911", "tel:988", "sms:988"]) {
      await page.keyboard.press("Tab");
      const focused = page.locator(":focus");
      assert.equal(await focused.getAttribute("href"), href);
      assert.ok(await focused.evaluate(link => {
        const box = link.getBoundingClientRect();
        const style = getComputedStyle(link);
        return box.width > 0 && box.height > 0 && box.left >= 0 &&
          box.right <= document.documentElement.clientWidth &&
          style.outlineStyle !== "none" && parseFloat(style.outlineWidth) > 0;
      }), "focused contact link fits the screen and has a visible outline: " + href);
    }
    assert.equal(await page.locator("script, form").count(), 0);
    assert.ok(await page.evaluate(async () => !(await caches.match("/support")) && !(await caches.match("/day/2"))));

    await context.setOffline(false);
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.getByRole("heading", { name: "Crisis lines in Canada", exact: true }).waitFor();
    console.log("Passed offline Support & Safety: first landing-page link, direct visit, empty cache, contact actions and online recovery");
  } finally {
    await context.close();
  }
}

async function checkStagingReturn(browser, errors) {
  // Each visit starts with a new tab and empty device preferences.
  for (const scenario of ["staging history", "reload at agreement", "inconsistent history", "URL parameters"]) {
    const context = await browser.newContext({ reducedMotion: "reduce", serviceWorkers: "block" });
    try {
      await guardBrowser(context, errors);
      const page = await context.newPage();
      page.setDefaultTimeout(15000);
      if (scenario === "URL parameters") {
        // URL parameters cannot impersonate the tab's navigation state or choose a destination.
        await page.goto(origin + "/onboarding?s=agreement&bfaReturnToStaging=true&returnTo=https%3A%2F%2Fexample.invalid&after=staging");
        await acceptAgreement(page);
        await page.getByTestId(rowId(1)).waitFor({ state: "visible" });
        assert.equal(page.url(), origin + "/");
      } else {
        await page.goto(origin + "/support");
        await page.getByRole("heading", { name: "Support & Safety", exact: true }).waitFor();
        await page.goto(origin + "/conversation-staging?unused=fictional#fictional");
        await page.waitForURL(origin + "/onboarding");
        await page.getByTestId("opening-continue").waitFor({ state: "visible" });
        assert.equal(await page.getByTestId("private-staging-sign-in").count(), 0);
        for (let i = 0; i < 4; i++) await goForward(page, page.getByTestId("opening-continue"));
        if (scenario === "staging history") {
          await page.getByRole("button", { name: "Back", exact: true }).click();
          await page.waitForURL((url) => url.searchParams.get("s") === "how-it-works");
          await page.goForward();
          await page.waitForURL((url) => url.searchParams.get("s") === "agreement");
        } else {
          if (scenario === "inconsistent history") {
            // This index refers to Step 4. It cannot be the start of a five-step visit.
            await page.evaluate(() => history.replaceState({
              ...history.state, bfaStagingOpeningIndex: history.state.__TSR_index - 1,
            }, ""));
          }
          await page.reload();
        }
        await acceptAgreement(page);
        await page.getByTestId("private-staging-sign-in").waitFor({ state: "visible" });
        assert.equal(page.url(), origin + "/conversation-staging");
        assert.equal(await page.getByRole("button", { name: "New conversation" }).count(), 0);
        await page.goBack();
        if (scenario === "inconsistent history") {
          await page.waitForURL((url) => url.pathname === "/onboarding" && url.searchParams.get("s") === "how-it-works");
        } else {
          await page.getByRole("heading", { name: "Support & Safety", exact: true }).waitFor();
          assert.equal(page.url(), origin + "/support");
        }
      }
      console.log("Passed onboarding return:", scenario);
    } finally {
      await context.close();
    }
  }
}

async function checkSavedReflectionReturn(browser, errors) {
  const context = await browser.newContext({ reducedMotion: "reduce", serviceWorkers: "block" });
  try {
    await guardBrowser(context, errors);
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    await page.goto(origin + "/saved-reflection-staging");
    await page.waitForURL(origin + "/onboarding");
    for (let i = 0; i < 4; i++) await goForward(page, page.getByTestId("opening-continue"));
    await acceptAgreement(page);
    await page.waitForURL(origin + "/saved-reflection-staging");
    await page.getByText("Private testing is closed.", { exact: true }).waitFor();
    assert.equal(await page.getByTestId("private-staging-sign-in").count(), 0);
    assert.equal(await page.getByRole("button", { name: "Check saved sample", exact: true }).count(), 0);
    console.log("Passed saved reflection onboarding return and closed-origin gate");
  } finally {
    await context.close();
  }
}

async function completedRow(page, day) {
  const row = page.locator(`[data-testid="${rowId(day)}"][data-state="complete"]`);
  await row.waitFor({ state: "visible" });
  assert.match(await row.innerText(), /Finished/);
}
async function completeDay(page, day, selections) {
  assert.equal(await page.getByTestId("completion-card").count(), 0);
  await page.getByTestId(rowId(day)).click();
  await page.waitForURL((url) => url.pathname === "/day/" + day);
  if (day === 4) {
    const unlock = page.getByTestId("boundary-continue");
    await unlock.waitFor({ state: "visible" });
    assert.match(await page.locator("body").innerText(), /There is nothing to pay and nothing to enter/);
    await unlock.click();
    await unlock.waitFor({ state: "hidden" });
    const entitlement = await page.evaluate(() => JSON.parse(localStorage.getItem("bfa.entitlement.v1")));
    assert.deepEqual(entitlement, { unlocked: true, source: "pilot" });
  }
  const close = page.getByTestId("close-return-home");
  const startCount = selections.length;
  let writtenReading;
  let screens = 0;
  while (screens < 28) {
    await page.locator("h1").first().waitFor({ state: "visible" });
    if (await close.isVisible()) break;
    if (new URL(page.url()).searchParams.get("s") === "reflection" && (day === 1 || day === 10)) {
      const label = page.getByText("Written reflection, drawn from the journey’s authored material.", { exact: true });
      await label.waitFor();
      const passages = await label.locator("..").locator("p.bfa-copy, section h2").allInnerTexts();
      assert.ok(passages.length > 2, "capture the written reading as seen in the daily journey");
      writtenReading = passages.join("\n\n");
    }
    const choices = page.locator('[role="group"][aria-labelledby="journey-question-prompt"] button.bfa-journey-choice');
    if (await choices.count()) {
      const choice = choices.first();
      const label = await choice.locator("span.block").first().innerText();
      await choice.click();
      assert.equal(await choice.getAttribute("aria-pressed"), "true");
      selections.push({ day, label });
    }
    await goForward(page, page.getByRole("button", { name: "Continue", exact: true }));
    screens++;
  }
  await close.waitFor({ state: "visible" });
  assert.ok(screens >= 5 && selections.length > startCount, "expected journey screens and one or more selections");
  assert.equal(await page.getByTestId("close-next-day").count(), day < 10 ? 1 : 0);
  await close.click();
  await completedRow(page, day);
  console.log(`Day ${day} completed through ${screens} screens`);
  return writtenReading;
}

async function downloadText(page, button, selections) {
  const pending = page.waitForEvent("download");
  await page.getByTestId(button).click();
  const file = await pending;
  assert.match(file.suggestedFilename(), /^beauty-from-ashes-reflections-\d{4}-\d\d-\d\d\.txt$/);
  const stream = await file.createReadStream();
  const bytes = [];
  for await (const chunk of stream) bytes.push(chunk);
  assert.equal(await file.failure(), null);
  const text = Buffer.concat(bytes).toString("utf8");
  assert.deepEqual([...text.matchAll(/^Day (\d+) · /gm)].map((match) => Number(match[1])), days);
  assert.equal((text.match(/^Your reflection:$/gm) || []).length, 10);
  assert.ok(!text.includes(note));
  const sections = text.split(/^---\n/gm).slice(1);
  assert.equal(sections.length, days.length);
  for (const day of days) {
    const section = sections[day - 1];
    assert.ok(section.startsWith(`Day ${day} · `));
    assert.match(section, /^Your reflection:\n\s*\S/m, "each day has a nonempty reflection");
    const selectedLines = section.split("\n");
    for (const { label } of selections.filter((entry) => entry.day === day)) {
      assert.ok(selectedLines.includes("  • " + label), `Day ${day} export contains its selected label`);
    }
  }
  return text;
}

async function checkExports(page, selections) {
  await page.getByTestId("completion-card").waitFor({ state: "visible" });
  for (const id of ["completion-card", "export-reflections", "export-printable"]) {
    const item = page.getByTestId(id);
    await item.scrollIntoViewIfNeeded();
    const box = await item.boundingBox();
    assert.ok(box && box.x >= 0 && box.x + box.width <= 391, id + " fits a 390px viewport");
  }
  await page.reload({ waitUntil: "networkidle" });
  for (const day of days) await completedRow(page, day);
  assert.ok(await page.getByTestId("completion-card").isVisible());
  const homeText = await downloadText(page, "export-reflections", selections);
  await page.getByTestId("shifted-link").click();
  await page.getByTestId("shifted-note-0").fill(note);
  assert.match(await page.getByTestId("shifted-unsaved-note").innerText(), /not saved/);
  const reviewText = await downloadText(page, "shifted-export-text", selections);
  assert.equal(homeText, reviewText);
  assert.ok(await page.evaluate((text) =>
    ![...Object.values(localStorage), ...Object.values(sessionStorage)].some((v) => v.includes(text)), note));
  const opened = page.waitForEvent("popup");
  await page.getByTestId("shifted-export-print").click();
  const popup = await opened;
  await popup.waitForLoadState("domcontentloaded");
  const printed = await popup.locator("body").textContent();
  assert.equal(typeof printed, "string");
  assert.ok(!printed.includes(note));
  const normalize = (text) => text.replace(/\s+/g, " ").trim();
  const printable = normalize(printed);
  for (const line of reviewText.split("\n").filter((line) => line.trim() && line !== "---")) {
    const expected = line.replace(/^  • /, "• ").replace(/^- /, "").replace(/^(Your selections|Your reflection):$/, "$1");
    assert.ok(printable.includes(normalize(expected)), "printable includes each export line");
  }
  await page.waitForFunction(() => window.journeyPrintCalls === 1);
  await popup.close();
  assert.equal(await page.getByTestId("shifted-note-0").inputValue(), note);
  await page.getByRole("link", { name: "Return to Your Journey", exact: true }).click();
  await page.getByTestId("shifted-link").click();
  assert.equal(await page.getByTestId("shifted-note-0").inputValue(), "");
}

const returnPath = origin + "/return-and-reflect";
const returnLink = (page) => page.getByRole("link", { name: "Return and Reflect", exact: true });
const dayChooser = (page) => page.getByRole("combobox", { name: "Choose a completed day" });
const backToJourney = (page) => page.getByRole("link", { name: "Back to your journey", exact: true });
const normalizeReading = (text) => text.replace(/\s+/g, " ").trim();

const startCheckIn = (page) => page.getByRole("button", { name: "Start a check-in", exact: true });
const privateNote = (page) => page.getByRole("textbox", { name: "A private note (optional)", exact: true });
const visitButton = (page, name) => page.getByRole("button", { name, exact: true });

async function openWrittenVisit(page, feeling, preference) {
  await startCheckIn(page).press("Enter");
  const read = visitButton(page, "Read my reflection");
  await read.waitFor();
  assert.equal(await read.isDisabled(), true);
  assert.equal(await page.locator('input[name="today-feeling"]:checked').count(), 0);
  const choose = page.getByRole("group", { name: /What might help today/ });
  assert.ok(await choose.getByRole("radio", { name: "No preference" }).isChecked());
  await page.getByRole("radio", { name: feeling, exact: true }).check();
  if (preference) await choose.getByRole("radio", { name: preference, exact: true }).check();
  await read.press("Enter");
  await privateNote(page).waitFor();
  await page.waitForFunction(() => document.activeElement?.id === "check-in-title");
  assert.equal(await privateNote(page).inputValue(), "");
  assert.equal(page.url(), returnPath);
}

// Use the completed pilot's context. No stored answers, account or device
// settings are injected into the page. Only this tab's font size changes.
async function checkNarrowVisit(context) {
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  try {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.emulateMedia({ forcedColors: "active", reducedMotion: "reduce" });
    const session = await context.newCDPSession(page);
    await session.send("Page.setFontSizes", { fontSizes: { standard: 32 } });
    await page.goto(origin, { waitUntil: "networkidle" });
    await returnLink(page).press("Enter");
    await page.waitForURL(returnPath);
    assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).fontSize), "32px");

    // Do not focus or scroll the target using Playwright. Exercise browser tab
    // order, radio arrows, activation and the app's own focus restoration.
    async function focused(locator, label) {
      await locator.and(page.locator(":focus")).waitFor();
      const issues = await locator.evaluate((el) => {
        const errors = [];
        const root = document.documentElement;
        if (root.scrollWidth > root.clientWidth) errors.push("horizontal scrolling");
        const box = el.getBoundingClientRect();
        if (box.left < -1 || box.right > root.clientWidth + 1 || box.bottom <= 0 || box.top >= root.clientHeight) {
          errors.push("focus outside viewport");
        }
        const style = getComputedStyle(el);
        if (style.outlineStyle === "none" || !parseFloat(style.outlineWidth)) errors.push("missing focus outline");
        for (const control of document.querySelectorAll("main button, main label, main a, main legend")) {
          if (control.classList.contains("sr-only")) continue;
          if (control.clientWidth && control.scrollWidth > control.clientWidth + 1) {
            errors.push("clipped " + control.textContent.trim().slice(0, 32));
          }
        }
        return errors;
      });
      assert.deepEqual(issues, [], label + ": " + issues.join(", "));
    }
    const role = (type, name) => page.getByRole(type, { name, exact: true });
    async function press(key, type, name) {
      await page.keyboard.press(key);
      await focused(role(type, name), name);
    }
    await focused(role("heading", "Return and Reflect"), "entry");
    await press("Tab", "button", "Start a check-in");
    await press("Enter", "heading", "What feels most present today?");
    await press("Tab", "radio", "Anxious");
    for (const name of ["Low", "Lonely", "Tired", "Grieving"]) await press("ArrowDown", "radio", name);
    await press("Tab", "radio", "No preference");
    for (const name of ["Understanding", "Steadiness", "Room for a feeling"]) await press("ArrowDown", "radio", name);
    assert.ok(await role("radio", "Room for a feeling").isChecked());
    await press("Tab", "button", "Read my reflection");
    await press("Enter", "heading", "A reading for today");
    await press("Tab", "textbox", "A private note (optional)");
    await page.keyboard.insertText(note);
    await press("Tab", "button", "Continue");
    await press("Tab", "button", "Change choices");
    await press("Shift+Tab", "button", "Continue");
    await press("Enter", "heading", "Before you go");
    assert.equal(await privateNote(page).count(), 0);
    await press("Tab", "link", "Lament");
    await press("Tab", "button", "Download reading");
    await press("Tab", "button", "Finish check-in");
    await press("Enter", "button", "Start a check-in");
    await press("Enter", "heading", "What feels most present today?");
    await press("Tab", "radio", "Anxious");
    await press("Tab", "radio", "No preference");
    await press("Tab", "button", "Leave check-in");
    await press("Tab", "link", "Back to your journey");
    await press("Tab", "link", "Support & Safety");
    await press("Shift+Tab", "link", "Back to your journey");
    await press("Shift+Tab", "button", "Leave check-in");
    await press("Enter", "button", "Start a check-in");
    console.log("Passed 320px Return and Reflect with doubled default text, forced colours and keyboard only");
  } finally {
    await page.close();
  }
}

async function checkWrittenVisit(page) {
  const stored = () => page.evaluate(() => [{ ...localStorage }, { ...sessionStorage }]);
  await page.waitForLoadState("networkidle");
  const before = await stored();
  const requests = [];
  const record = (request) => {
    if (["fetch", "xhr"].includes(request.resourceType())) requests.push(request.method());
  };
  page.on("request", record);
  try {
    await openWrittenVisit(page, "Grieving", "Room for a feeling");
    const body = await page.locator("main").innerText();
    assert.match(body, /many kinds of loss/);
    assert.match(body, /I am grieving/);
    assert.equal(await page.locator("main details").count(), 0);
    await privateNote(page).fill(note);
    await visitButton(page, "Change choices").click();
    await visitButton(page, "Read my reflection").click();
    assert.equal(await privateNote(page).inputValue(), "");
    await privateNote(page).fill(note);
    await visitButton(page, "Continue").click();
    assert.equal(await privateNote(page).count(), 0);
    assert.equal(await page.getByRole("link", { name: "Lament", exact: true }).getAttribute("href"), "/practice/lament");
    const pending = page.waitForEvent("download");
    await visitButton(page, "Download reading").click();
    const file = await pending;
    assert.equal(file.suggestedFilename(), "reflection.txt");
    const stream = await file.createReadStream();
    const chunks = [];
    for await (const chunk of stream) chunks.push(chunk);
    const saved = Buffer.concat(chunks).toString("utf8");
    assert.match(saved, /many kinds of loss/);
    assert.match(saved, /I am grieving/);
    assert.match(saved, /Do not search for a lesson/);
    assert.ok(!saved.includes(note));
    await visitButton(page, "Finish check-in").click();
    await page.waitForFunction(() => document.activeElement?.textContent?.trim() === "Start a check-in");
    await openWrittenVisit(page, "Not sure");
    assert.match(await page.locator("main").innerText(), /Not being able to tell/);
    await visitButton(page, "Continue").click();
    await visitButton(page, "Finish check-in").click();
    await openWrittenVisit(page, "Tired", "Steadiness");
    await privateNote(page).fill(note);
    await visitButton(page, "Leave check-in").click();
    await startCheckIn(page).waitFor();
    assert.deepEqual(await stored(), before);
    assert.deepEqual(requests, [], "no requests for a written visit or its download");
  } finally {
    page.off("request", record);
  }

  await openWrittenVisit(page, "Low");
  await privateNote(page).fill(note);
  await page.reload();
  await startCheckIn(page).waitFor();
  assert.equal(await privateNote(page).count(), 0);

  const settings = await page.context().newPage();
  const practice = await page.context().newPage();
  try {
    await settings.goto(origin + "/settings");
    const toggle = settings.getByRole("switch", { name: "Include Scripture and spiritual reflection" });
    await practice.goto(origin + "/practices");
    const row = practice.getByTestId("practice-row-sacred-reframing");
    await row.waitFor();
    assert.match(await row.innerText(), /Holding Two Truths/);
    await practice.goto(origin + "/practice/sacred-reframing");
    const exercise = practice.getByTestId("practice-sacred-reframing");
    await exercise.waitFor();
    assert.doesNotMatch(await exercise.innerText(), /about God|Sacred Reframing/);
    await toggle.click();
    await exercise.getByText(/about God/).waitFor();
    await openWrittenVisit(page, "Grieving");
    const faith = page.locator("main details");
    await faith.locator("summary").click();
    await faith.getByText(/Psalm 13:1/).waitFor();
    await privateNote(page).fill(note);
    await toggle.click();
    await startCheckIn(page).waitFor();
    await page.locator("main h1:focus").waitFor();
    assert.equal(await privateNote(page).count(), 0);
    assert.equal(await faith.count(), 0);
    await exercise.getByText("Holding Two Truths", { exact: true }).waitFor();
    assert.doesNotMatch(await exercise.innerText(), /about God/);
    await openWrittenVisit(page, "Lonely");
    await privateNote(page).fill(note);
    await page.getByRole("link", { name: "Support & Safety", exact: true }).first().click();
    await page.waitForURL(origin + "/support");
    await page.goBack();
    await startCheckIn(page).waitFor();
    assert.equal(await privateNote(page).count(), 0);
  } finally {
    await practice.close();
    await settings.close();
  }
  console.log("Passed written check-in, private note disposal, download, support exit and spiritual preference");
}

async function expectReturnUnavailable(page) {
  await page.getByTestId("return-ineligible").waitFor();
  assert.equal(await startCheckIn(page).count(), 0);
  assert.equal(await privateNote(page).count(), 0);
  assert.equal(await dayChooser(page).count(), 0);
  assert.equal(await page.getByTestId("return-reading").count(), 0);
}

async function checkIncompleteReturn(page) {
  assert.equal(await returnLink(page).count(), 0);
  await page.goto(returnPath);
  await expectReturnUnavailable(page);
  await backToJourney(page).click();
  await page.getByTestId(rowId(1)).waitFor();
}

async function checkFreeTyping(context) {
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  try {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto(origin + "/conversation-preview");
    const button = (name) => page.getByRole("button", { name, exact: true });
    const entry = button("Try free typing");
    await entry.waitFor();
    await page.waitForLoadState("networkidle");
    const storage = () => page.evaluate(() => [{ ...localStorage }, { ...sessionStorage }]);
    const before = await storage();
    const calls = [];
    page.on("request", (request) => {
      if (["fetch", "xhr"].includes(request.resourceType())) calls.push(request.method());
    });
    const input = page.getByRole("textbox", { name: "Fictional message" });
    const log = page.getByRole("log", { name: "Test conversation" });
    const send = button("Send test message");
    const start = button("Start typing");
    const stop = button("Stop and clear");
    await entry.press("Enter");
    await page.getByText(/No AI or microphone is connected/).waitFor();
    assert.equal(await input.count(), 0);
    await start.press("Enter");
    await input.waitFor();
    assert.ok(await input.evaluate((node) => document.activeElement === node));
    await input.fill("a".repeat(4001));
    await send.click();
    await page.getByRole("alert").waitFor();
    assert.equal(await log.innerText(), "");
    await input.fill("I came home yesterday and couldn't talk to anyone.");
    await send.press("Enter");
    await log.getByText(/first message/).waitFor();
    assert.doesNotMatch(await log.innerText(), /angry/);
    await input.fill("An ordinary Tuesday. The kettle clicked off.");
    await send.press("Enter");
    await log.getByText(/1 earlier message/).waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await input.fill("Discard this pending message");
    await send.click();
    await stop.click();
    await start.click();
    await input.fill("Another beginning.");
    await send.click();
    await log.getByText(/first message/).waitFor();
    assert.doesNotMatch(await log.innerText(), /Tuesday|Discard this|came home|earlier message/);
    await input.fill("Unsent fictional draft");
    await button("Back to preview").click();
    await entry.waitFor();
    assert.ok(await entry.evaluate((node) => document.activeElement === node));
    await entry.click();
    await start.click();
    assert.equal(await input.inputValue(), "");
    assert.equal(await log.innerText(), "");
    await stop.click();
    // Situations are optional. Each click prepares one editable message.
    // Only the send button should produce a local receipt or affect the log.
    const examples = [
      ["The extra jar", "wife’s favourite marmalade", "small way of loving her", "what I’m missing"],
      ["Who plans the visits?", "every visit to Dad", "She does show up", "without blaming her"],
      ["The first Monday", "retired on Friday", "the new staff", "who I am now"],
      ["After the laughter", "people to laugh with", "didn’t have to be funny", "leave it there"],
    ];
    const next = button("Use next example");
    for (const [title, first, second, third] of examples) {
      const choice = button(title);
      await choice.waitFor();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await choice.press("Enter");
      await input.waitFor();
      assert.ok(await input.evaluate((node) => document.activeElement === node));
      assert.equal(await log.innerText(), "");
      const original = await input.inputValue();
      assert.ok(original.includes(first));
      assert.ok(!original.includes(second));
      const edited = original + " An edit for this test only.";
      await input.fill(edited);
      await send.press("Enter");
      await log.getByText(/first message/).waitFor();
      assert.ok((await log.innerText()).includes(edited));
      assert.ok(!(await log.innerText()).includes(second));
      await input.fill("Keep this draft");
      assert.ok(await next.isDisabled());
      assert.equal(await input.inputValue(), "Keep this draft");
      await input.fill("");
      await next.press("Enter");
      assert.ok(await input.evaluate((node) => document.activeElement === node));
      assert.ok((await input.inputValue()).includes(second));
      assert.ok(!(await log.innerText()).includes(second));
      await send.press("Enter");
      await log.getByText(/1 earlier message/).waitFor();
      await next.press("Enter");
      assert.ok((await input.inputValue()).includes(third));
      await send.press("Enter");
      await log.getByText(/2 earlier messages/).waitFor();
      assert.ok((await log.innerText()).includes(third));
      assert.equal(await next.count(), 0);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await stop.press("Enter");
    }
    await button(examples[0][0]).click();
    await stop.click();
    await start.click();
    assert.equal(await input.inputValue(), "");
    assert.equal(await log.innerText(), "");
    await input.fill("My own fictional example.");
    await send.press("Enter");
    await log.getByText(/first message/).waitFor();
    assert.equal(await next.count(), 0);
    await stop.click();
    console.log("Passed four optional fictional situations, editing, focus and a clean blank start");
    assert.deepEqual(await storage(), before);
    assert.deepEqual(calls, [], "free typing stays inside this tab");
    console.log("Passed free typing, history counts, pending stop, clean restart and exit without sending");
  } finally {
    await page.close();
  }
}

async function checkOptionalFeedback(context) {
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  try {
    // Keep the OS clipboard untouched and record only explicit copy actions.
    await page.addInitScript(() => {
      window.feedbackCopies = [];
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: {
        async writeText(value) {
          if (window.denyCopy) throw new Error("Clipboard unavailable");
          window.feedbackCopies.push(value);
        },
      } });
    });
    const link = page.getByRole("link", { name: "Share pilot feedback (optional)" });
    await page.goto(origin);
    await link.waitFor();
    await returnLink(page).click();
    await link.press("Enter");
    await page.waitForURL(origin + "/pilot-feedback");
    const card = page.getByTestId("pilot-feedback-card");
    const button = (name) => card.getByRole("button", { name, exact: true });
    const answer = (name) => card.getByRole("radio", { name, exact: true });
    const preview = button("Preview feedback");
    const mail = page.locator('a[href^="mailto:"]');
    await card.waitFor();
    await page.waitForLoadState("networkidle");
    const storage = () => page.evaluate(() => [{ ...localStorage }, { ...sessionStorage }]);
    const before = await storage();
    const calls = [];
    page.on("request", (request) => {
      if (["fetch", "xhr"].includes(request.resourceType())) calls.push(request.method());
    });
    assert.ok(await preview.isDisabled());
    const emailLink = await mail.getAttribute("href");
    assert.equal(await button("Copy feedback").count(), 0);
    for (const name of ["Return and Reflect", "In part", "About right", "I felt pressured", "Clearer instructions"]) {
      await answer(name).check();
    }
    await preview.press("Enter");
    await card.locator("h2:focus").waitFor();
    const body = await page.getByTestId("pilot-feedback-body").innerText();
    // Inspect the fixed subject-only link. Never activate it from this test.
    const url = new URL(await mail.getAttribute("href"));
    assert.equal(url.protocol, "mailto:");
    assert.equal(await mail.getAttribute("href"), emailLink);
    assert.deepEqual([...url.searchParams.entries()], [["subject", "Beauty from Ashes Pilot Feedback"]]);
    assert.match(body, /I felt pressured/);
    assert.ok(!body.includes(note));
    assert.deepEqual(await page.evaluate(() => window.feedbackCopies), []);
    await button("Copy feedback").press("Enter");
    await card.getByText(/Copied\. You can paste/).waitFor();
    assert.deepEqual(await page.evaluate(() => window.feedbackCopies), [body]);
    await page.evaluate(() => { window.denyCopy = true; });
    await button("Copy feedback").click();
    await card.getByText(/select and copy the feedback/).waitFor();
    await button("Edit choices").press("Enter");
    assert.equal(await button("Copy feedback").count(), 0);
    assert.ok(await answer("In part").isChecked());
    await card.getByRole("group", { name: /free to pause/ }).getByRole("radio", { name: "Skip" }).check();
    await preview.click();
    assert.doesNotMatch(await page.getByTestId("pilot-feedback-body").innerText(), /pressured|free to pause/);
    await button("Edit choices").click();
    await button("Clear choices").click();
    assert.ok(await preview.isDisabled());
    assert.equal(await card.locator("input:checked").count(), 0);
    await answer("About right").check();
    await preview.click();
    assert.deepEqual(await storage(), before);
    assert.deepEqual(calls, [], "feedback choices and review stay in this tab");
    await page.reload({ waitUntil: "networkidle" });
    assert.ok(await preview.isDisabled());
    assert.equal(await card.locator("input:checked").count(), 0);
    assert.equal(await mail.getAttribute("href"), emailLink);
    assert.equal(await button("Copy feedback").count(), 0);
    console.log("Passed optional feedback review, skip, edit, clear and reload without sending");
  } finally {
    await page.close();
  }
}

async function checkPilotReturn(page, readings) {
  await page.getByRole("link", { name: "Return to Your Journey", exact: true }).click();
  await returnLink(page).click();
  const chooser = dayChooser(page);
  await chooser.waitFor();
  assert.equal(await chooser.inputValue(), "");
  assert.equal(await page.getByTestId("return-reading").count(), 0);
  assert.equal(await chooser.locator("option").count(), 11);
  await page.getByText("What, if anything, remains open or may deserve care beyond today?", { exact: true }).waitFor();
  const practice = page.getByRole("link", { name: "Start Where You Are", exact: true });
  assert.equal(await practice.getAttribute("href"), "/practice/start-where-you-are");

  async function reread(day) {
    const requests = [];
    const record = (request) => {
      if (["fetch", "xhr"].includes(request.resourceType())) requests.push(request.method());
    };
    // Observation covers the selection itself; normal document startup performs a pilot-gate check.
    await page.waitForLoadState("networkidle");
    page.on("request", record);
    try {
      const before = await page.evaluate(() => ({ ...localStorage }));
      await chooser.selectOption("day-" + String(day).padStart(2, "0"));
      await page.getByRole("heading", { name: new RegExp("^Day " + day + " · ") }).waitFor();
      const text = await page.getByTestId("return-reading-text").innerText();
      assert.equal(normalizeReading(text), normalizeReading(readings[day]), "reread the original daily reading");
      assert.deepEqual(await page.evaluate(() => ({ ...localStorage })), before);
      assert.deepEqual(requests, [], "rereading should work entirely on this device");
    } finally {
      page.off("request", record);
    }
  }

  await reread(1);
  await reread(10);
  await page.reload({ waitUntil: "networkidle" });
  await chooser.waitFor();
  assert.equal(await chooser.inputValue(), "");
  await reread(10);
  await backToJourney(page).click();
  await returnLink(page).click();
  await chooser.waitFor();
  assert.equal(await chooser.inputValue(), "");
  await reread(1);

  await checkWrittenVisit(page);
  await checkNarrowVisit(page.context());
  await checkOptionalFeedback(page.context());
  await checkFreeTyping(page.context());
  await openWrittenVisit(page, "Stuck", "A next step");
  await privateNote(page).fill(note);
  // The browser dispatches real storage events to the open return view when another tab changes access.
  const otherTab = await page.context().newPage();
  try {
    await otherTab.goto(origin + "/support");
    await otherTab.evaluate(() => localStorage.removeItem("bfa.entitlement.v1"));
    await expectReturnUnavailable(page);
    await page.locator("main h1:focus").waitFor();
    await otherTab.evaluate(() => localStorage.setItem("bfa.entitlement.v1",
      JSON.stringify({ unlocked: true, source: "purchase" })));
    await page.reload();
    await expectReturnUnavailable(page);
    await backToJourney(page).click();
    await page.getByTestId("completion-card").waitFor();
    assert.equal(await returnLink(page).count(), 0, "a purchase marker alone does not establish continuing access");
  } finally {
    await otherTab.close();
  }
  console.log("Passed pilot Return and Reflect: eligibility, exact rereads, refresh, exit and access withdrawal");
}

async function checkResumeAfterBrowserQuit(errors) {
  const profile = await mkdtemp(path.join(tmpdir(), "bfa-restart-"));
  let context;
  async function openJourney() {
    context = await chromium.launchPersistentContext(profile, {
      executablePath: process.env.BFA_CHROMIUM_EXECUTABLE, headless: true,
      viewport: { width: 390, height: 844 }, reducedMotion: "reduce", serviceWorkers: "block",
      args: ["--disable-background-networking", "--disable-component-update", "--no-first-run"],
    });
    await guardBrowser(context, errors);
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    await page.goto(origin, { waitUntil: "networkidle" });
    return page;
  }
  try {
    let page = await openJourney();
    await page.getByRole("link", { name: "Begin the journey", exact: true }).first().click();
    for (let i = 0; i < 4; i++) await goForward(page, page.getByTestId("opening-continue"));
    await acceptAgreement(page);
    await page.getByTestId(rowId(1)).click();
    const next = page.getByRole("button", { name: "Continue", exact: true });
    const choices = page.locator('button.bfa-journey-choice');
    for (let i = 0; i < 5 && !await choices.count(); i++) await goForward(page, next);
    const choice = choices.first();
    await choice.click();
    assert.equal(await choice.getAttribute("aria-pressed"), "true");
    const selectedLabel = await choice.innerText();
    const questionUrl = page.url();
    const questionHeading = await page.locator("h1").innerText();
    await goForward(page, next);
    await page.waitForFunction(previous => document.querySelector("h1")?.innerText !== previous, questionHeading);
    const resumeUrl = page.url();
    const resumeHeading = await page.locator("h1").innerText();

    // Closing a persistent context quits its browser. Reuse only its temporary
    // profile, with no injected storage or session restoration.
    await context.close();
    page = await openJourney();
    const resume = page.getByTestId("resume-card");
    assert.match(await resume.innerText(), /Day 1/);
    await resume.getByRole("link", { name: "Continue", exact: true }).click();
    await page.waitForURL(resumeUrl);
    await page.getByRole("heading", { name: resumeHeading, exact: true }).waitFor();
    await page.getByRole("button", { name: /Back/ }).click();
    await page.waitForURL(questionUrl);
    const selected = page.locator('button.bfa-journey-choice[aria-pressed="true"]');
    assert.equal(await selected.innerText(), selectedLabel);
    await page.goto(origin + "/day/4");
    await page.getByTestId("boundary-continue").waitFor();
    console.log("PASS: browser quit and relaunch restored the Day 1 stage and answer, with the Day 4 boundary intact");
  } finally {
    try { await context?.close(); } finally { await rm(profile, { recursive: true, force: true }); }
  }
}

async function main() {
  checkLoopback();
  const server = await startServer();
  let browser;
  try {
    await server.ready();
    browser = await chromium.launch({ executablePath: process.env.BFA_CHROMIUM_EXECUTABLE, headless: true,
      args: ["--disable-background-networking", "--disable-component-update", "--no-first-run"] });
    const errors = [];
    await checkResumeAfterBrowserQuit(errors);
    await checkOfflineSupport(browser, errors);
    await checkStagingReturn(browser, errors);
    await checkSavedReflectionReturn(browser, errors);
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce",
      acceptDownloads: true, serviceWorkers: "block" });
    await guardBrowser(context, errors);
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    await page.goto(origin, { waitUntil: "networkidle" });
    assert.ok(await page.evaluate(() => Object.keys(localStorage).length === 0));
    await page.getByRole("link", { name: "Begin the journey", exact: true }).first().click();
    for (let i = 0; i < 4; i++) await goForward(page, page.getByTestId("opening-continue"));
    await acceptAgreement(page);
    await page.getByTestId(rowId(1)).waitFor({ state: "visible" });
    assert.equal(page.url(), origin + "/");
    const selections = [];
    const readings = {};
    await checkIncompleteReturn(page);
    for (const day of days) {
      readings[day] = await completeDay(page, day, selections);
      if (day === 4) await checkIncompleteReturn(page);
    }
    await checkExports(page, selections);
    await checkPilotReturn(page, readings);
    assert.deepEqual(errors, [], "no page errors, outbound calls, socket, microphone or beacon attempts");
    await server.checkGuard();
    console.log(`PASS: ten days, pilot unlock, reload, exports, print preview and unsaved-note privacy (${selections.length} selections)`);
  } finally {
    try { await browser?.close(); } finally { await server.close(); }
  }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
