// Real local React interaction in Chromium. No application route, account, provider or database.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const { chromium } = require(process.env.BFA_PLAYWRIGHT_MODULE || "playwright");
const esbuild = require("esbuild");

const fixture = `
import React, { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import { ReturnAndReflect, SavedReturnAndReflect } from "./src/components/return-and-reflect/ReturnAndReflect";
const records = window.records = { readings: [], closings: [], saved: [], leaves: 0 };
const options = window.fixtureOptions;
const calls = window.fixtureCalls = { reading: [], closing: [] };
function recordCall(stage, signal, pause) {
  const call = { signal, stopped: false };
  calls[stage].push(call);
  if (!pause) return;
  return new Promise((resolve, reject) => {
    function stop() {
      call.stopped = true;
      reject(new DOMException("Fictional operation stopped", "AbortError"));
    }
    call.resume = () => {
      signal.removeEventListener("abort", stop);
      resolve();
    };
    if (options.honorAbort) signal.addEventListener("abort", stop, { once: true });
  });
}
const operations = {
  async reading(input, signal) {
    records.readings.push(input);
    await recordCall("reading", signal, options.pause);
    if (options.readError) throw Error("fixture");
    return { kind: "ok", value: {text: "Fixture reading for " + input.feeling, question: "Fixture question?", diagnostics: "fixture operation metadata"} };
  },
  async closing(input, reading, reply, signal) {
    records.closings.push({input, reading, reply});
    await recordCall("closing", signal, options.pauseClosing);
    if (options.support) return {kind:"support"};
    return {kind:"ok", value:{text:"Fixture closing", practice:"Fixture optional practice", rawReply:reply}};
  },
};
function App() {
  const [entries, setEntries] = useState([]);
  const nextId = React.useRef(1);
  const [open, setOpen] = useState(true);
  const [visit, setVisit] = useState(1);
  const [faith, setFaith] = useState(Boolean(options.faith));
  return <><button onClick={() => setFaith(!faith)}>Fixture change preference</button>
    {open && <button onClick={() => setOpen(false)}>Fixture unmount</button>}
    {open ? <ReturnAndReflect key={visit} operations={options.unavailable ? undefined : operations}
      showSpiritual={faith} onLeave={() => { records.leaves++; setOpen(false); }}
      onSave={entry => {if (options.saveError) throw Error("fixture"); records.saved.push(entry);
        const item = {id: nextId.current++, entry};
        setEntries(previous => [...previous, item]); }} /> :
      <>{entries.map(({id, entry}) => <SavedReturnAndReflect key={id} entry={entry} showSpiritual={faith}
          onDelete={async () => {
            (window.deletions ||= []).push(id);
            if (options.rejectDeletion) { options.rejectDeletion = false; throw Error("fixture"); }
            setEntries(previous => previous.filter(item => item.id !== id));
          }}/>)}
        <button onClick={() => {setVisit(visit+1); setOpen(true)}}>Fixture new visit</button></>}
  </>;
}
createRoot(document.getElementById("root")).render(<StrictMode><App/></StrictMode>);
`;
let script, browser;
before(async () => {
  const result = await esbuild.build({
    stdin: { contents: fixture, loader: "tsx", resolveDir: process.cwd() },
    jsx: "automatic",
    platform: "browser",
    bundle: true,
    write: false,
    define: { "process.env.NODE_ENV": '"production"' },
  });
  script = result.outputFiles[0].text;
  browser = await chromium.launch({
    ...(process.env.BFA_CHROMIUM_EXECUTABLE && {
      executablePath: process.env.BFA_CHROMIUM_EXECUTABLE,
    }),
  });
});
after(async () => {
  await browser?.close();
});

async function setup(t, options = {}) {
  const ctx = await browser.newContext({ serviceWorkers: "block" });
  const forbidden = [];
  await ctx.route("**/*", (route) => {
    forbidden.push(route.request().url());
    return route.abort();
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(4000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  t.after(async () => {
    await ctx.close();
    assert.deepEqual(forbidden, []);
    assert.deepEqual(errors, []);
  });
  await page.setContent('<html lang="en"><body><div id="root"></div></body></html>');
  await page.evaluate((value) => {
    window.fixtureOptions = value;
  }, options);
  await page.addScriptTag({ content: script });
  return page;
}
const button = (page, name) => page.getByRole("button", { name, exact: true });
const records = (page) => page.evaluate(() => window.records);
const resume = (page, stage, index = 0) =>
  page.evaluate(([stage, index]) => window.fixtureCalls[stage][index].resume(), [stage, index]);
const callStates = (page, stage) =>
  page.evaluate(
    (stage) =>
      window.fixtureCalls[stage].map(({ signal, stopped }) => ({
        aborted: signal.aborted,
        stopped,
      })),
    stage,
  );
const activateTwice = (control) =>
  control.evaluate((el) => {
    el.click();
    el.click();
  });
async function start(page, feeling = "Tired") {
  await page.getByLabel(feeling, { exact: true }).check();
  await button(page, "Read my reflection").click();
  await page.getByRole("textbox").waitFor();
}
async function exit(page) {
  await button(page, "Leave without saving").click();
  await button(page, "Fixture new visit").waitFor();
}

test("a new visit starts without the prior feeling, support preference or draft", async (t) => {
  const page = await setup(t);
  await page.getByRole("combobox").selectOption("Steadiness");
  await start(page, "Grieving");
  await page.getByRole("textbox").fill("An unsent fictional thought");
  await exit(page);
  await button(page, "Fixture new visit").click();
  assert.equal(await page.getByLabel("Grieving", { exact: true }).isChecked(), false);
  assert.equal(await page.getByRole("combobox").inputValue(), "");
  await start(page);
  assert.equal(await page.getByRole("textbox").inputValue(), "");
  assert.deepEqual((await records(page)).closings, []);
  assert.deepEqual((await records(page)).saved, []);
});

test("double activation creates one reading and one closing, and skipping omits the draft", async (t) => {
  const page = await setup(t, { pause: true, pauseClosing: true });
  await page.getByLabel("Lonely", { exact: true }).check();
  await activateTwice(button(page, "Read my reflection"));
  assert.equal((await records(page)).readings.length, 1);
  await resume(page, "reading");
  await page.getByRole("textbox").fill("Discard this fictional draft");
  await activateTwice(button(page, "Skip the question"));
  assert.equal((await records(page)).closings.length, 1);
  assert.equal((await records(page)).closings[0].reply, null);
  await resume(page, "closing");
  await page.getByText("One practice you could try: Fixture optional practice").waitFor();
  await exit(page);
  assert.equal((await records(page)).saved.length, 0);
});

test("explicit reply, save and read use only the selected session and never regenerate", async (t) => {
  const page = await setup(t, { faith: true });
  await page.getByRole("combobox").selectOption("Understanding");
  await start(page, "Stuck");
  await page.getByRole("textbox").fill("A fictional step");
  await button(page, "Use my reply").click();
  await button(page, "Save and leave").waitFor();
  const beforeSave = await records(page);
  assert.deepEqual(beforeSave.readings, [
    { feeling: "Stuck", preference: "Understanding", showSpiritual: true },
  ]);
  assert.equal(beforeSave.closings[0].reply, "A fictional step");
  assert.deepEqual(beforeSave.saved, []);
  await activateTwice(button(page, "Save and leave"));
  await page.getByRole("heading", { name: "Saved reflection" }).waitFor();
  await page.getByText("Fixture reading for Stuck").waitFor();
  const saved = await records(page);
  assert.equal(saved.saved.length, 1);
  assert.deepEqual(Object.keys(saved.saved[0]).sort(), ["checkIn", "closing", "reading"]);
  assert.equal(JSON.stringify(saved.saved[0]).includes("A fictional step"), false);
  assert.deepEqual(Object.keys(saved.saved[0].reading).sort(), ["question", "text"]);
  assert.deepEqual(Object.keys(saved.saved[0].closing).sort(), ["practice", "text"]);
  assert.equal(saved.leaves, 1);
  await button(page, "Fixture change preference").click();
  await page.getByText(/hidden with your current setting/).waitFor();
  assert.equal(await page.getByText("Fixture reading for Stuck").count(), 0);
  assert.deepEqual((await records(page)).readings, saved.readings);
  assert.deepEqual((await records(page)).closings, saved.closings);
});

test("leaving aborts only the old reading when a new visit starts one of its own", async (t) => {
  const page = await setup(t, { pause: true });
  await page.getByLabel("Anxious", { exact: true }).check();
  await button(page, "Read my reflection").click();
  await exit(page);
  await button(page, "Fixture new visit").click();
  assert.equal(await button(page, "Read my reflection").isDisabled(), true);
  await page.getByLabel("Low", { exact: true }).check();
  await button(page, "Read my reflection").click();
  await resume(page, "reading", 0);
  assert.deepEqual(await callStates(page, "reading"), [
    { aborted: true, stopped: false },
    { aborted: false, stopped: false },
  ]);
  assert.equal(await page.getByRole("textbox").count(), 0);
  await resume(page, "reading", 1);
  await page.getByText("Fixture reading for Low").waitFor();
  assert.equal(await page.getByText("Fixture reading for Anxious").count(), 0);
  assert.deepEqual((await records(page)).saved, []);
});

test("leaving stops a pending closing after an explicit fictional reply", async (t) => {
  const page = await setup(t, { pauseClosing: true, honorAbort: true });
  await start(page);
  await page.getByRole("textbox").fill("One fictional thought");
  await button(page, "Use my reply").click();
  await exit(page);
  assert.deepEqual(await callStates(page, "closing"), [{ aborted: true, stopped: true }]);
  assert.deepEqual(await callStates(page, "reading"), [{ aborted: false, stopped: false }]);
  assert.equal((await records(page)).closings[0].reply, "One fictional thought");
  assert.deepEqual((await records(page)).saved, []);
  await button(page, "Fixture new visit").click();
  await start(page, "Low");
  assert.equal(await page.getByRole("textbox").inputValue(), "");
  assert.equal(await button(page, "Save and leave").count(), 0);
});

for (const stage of ["reading", "closing"]) {
  test(`changing spiritual preference aborts the pending ${stage} and discards its late result`, async (t) => {
    const page = await setup(t, { pause: stage === "reading", pauseClosing: stage === "closing" });
    if (stage === "reading") {
      await page.getByLabel("Lonely", { exact: true }).check();
      await button(page, "Read my reflection").click();
    } else {
      await start(page);
      await button(page, "Skip the question").click();
    }
    await button(page, "Fixture change preference").click();
    await resume(page, stage);
    assert.deepEqual(await callStates(page, stage), [{ aborted: true, stopped: false }]);
    assert.equal(await button(page, "Read my reflection").isDisabled(), true);
    assert.equal(await page.getByRole("textbox").count(), 0);
    assert.equal(await button(page, "Save and leave").count(), 0);
    assert.deepEqual((await records(page)).saved, []);

    await page.getByLabel("Not sure", { exact: true }).check();
    await button(page, "Read my reflection").click();
    if (stage === "reading") await resume(page, "reading", 1);
    await page.getByText("Fixture reading for Not sure").waitFor();
    assert.deepEqual(
      (await records(page)).readings.map(({ showSpiritual }) => showSpiritual),
      [false, true],
    );
  });
}

test("unmounting the component stops a pending reading without invoking Leave", async (t) => {
  const page = await setup(t, { pause: true, honorAbort: true });
  await page.getByLabel("Grieving", { exact: true }).check();
  await button(page, "Read my reflection").click();
  await button(page, "Fixture unmount").click();
  await button(page, "Fixture new visit").waitFor();
  assert.deepEqual(await callStates(page, "reading"), [{ aborted: true, stopped: true }]);
  assert.equal((await records(page)).leaves, 0);
  assert.deepEqual((await records(page)).saved, []);
  await button(page, "Fixture new visit").click();
  assert.equal(await button(page, "Read my reflection").isDisabled(), true);
});

test("unavailable service gives an exit and support without fabricating a reading", async (t) => {
  const page = await setup(t, { unavailable: true });
  await page.getByText("A reflection is unavailable right now.").waitFor();
  assert.equal(
    await page.getByRole("link", { name: "Support & Safety" }).getAttribute("href"),
    "/support",
  );
  assert.equal(await button(page, "Read my reflection").count(), 0);
  await exit(page);
  assert.deepEqual((await records(page)).readings, []);
});

test("a support outcome shows the existing support path without an ordinary closing", async (t) => {
  const page = await setup(t, { support: true });
  await start(page);
  await button(page, "Skip the question").click();
  await page.getByText("Support & Safety is available here.").waitFor();
  assert.equal(await button(page, "Save and leave").count(), 0);
  assert.equal(await page.getByText("Fixture closing").count(), 0);
  await exit(page);
  assert.equal((await records(page)).saved.length, 0);
});

test("a save failure retains the visible closing without generating again", async (t) => {
  const page = await setup(t, { saveError: true });
  await start(page);
  await button(page, "Skip the question").click();
  await button(page, "Save and leave").click();
  await page.getByText("Your reflection could not be saved.").waitFor();
  const state = await records(page);
  assert.deepEqual(
    [state.readings.length, state.closings.length, state.saved.length, state.leaves],
    [1, 1, 0, 0],
  );
});

test("reopen two saved check-ins, keep one and delete only the chosen one after a failed attempt", async (t) => {
  const page = await setup(t, { rejectDeletion: true });
  for (const feeling of ["Tired", "Grieving"]) {
    await start(page, feeling);
    await button(page, "Skip the question").click();
    await button(page, "Save and leave").click();
    await button(page, "Fixture new visit").click();
  }
  await exit(page);
  const first = page.getByRole("region", { name: "Saved reflection" }).filter({ hasText: "Fixture reading for Tired" });
  const second = page.getByRole("region", { name: "Saved reflection" }).filter({ hasText: "Fixture reading for Grieving" });
  await button(first, "Delete saved reflection").click();
  await button(first, "Keep reflection").click();
  assert.deepEqual(await page.evaluate(() => window.deletions || []), []);
  await button(second, "Delete saved reflection").click();
  await button(second, "Confirm deletion").click();
  await second.getByText(/Deletion could not be confirmed/).waitFor();
  await activateTwice(button(second, "Confirm deletion"));
  await second.waitFor({ state: "detached" });
  await first.waitFor();
  assert.deepEqual(await page.evaluate(() => window.deletions), [2, 2]);
  const state = await records(page);
  assert.equal(state.readings.length, 2);
  assert.equal(state.closings.length, 2);
});
