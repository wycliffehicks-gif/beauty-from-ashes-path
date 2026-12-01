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
const operations = {
  async reading(input) {
    records.readings.push(input);
    if (options.pause) await new Promise(resolve => window.resumeReading = resolve);
    if (options.readError) throw Error("fixture");
    return { kind: "ok", value: {text: "Fixture reading for " + input.feeling, question: "Fixture question?"} };
  },
  async closing(input, reading, reply) {
    records.closings.push({input, reading, reply});
    if (options.pauseClosing) await new Promise(resolve => window.resumeClosing = resolve);
    if (options.support) return {kind:"support"};
    return {kind:"ok", value:{text:"Fixture closing", practice:"Fixture optional practice"}};
  },
};
function App() {
  const [open, setOpen] = useState(true);
  const [visit, setVisit] = useState(1);
  const [faith, setFaith] = useState(Boolean(options.faith));
  return <><button onClick={() => setFaith(!faith)}>Fixture change preference</button>
    {open ? <ReturnAndReflect key={visit} operations={options.unavailable ? undefined : operations}
      showSpiritual={faith} onLeave={() => { records.leaves++; setOpen(false); }}
      onSave={entry => {if (options.saveError) throw Error("fixture"); records.saved.push(entry)}} /> :
      <>{records.saved.map((entry, i) => <SavedReturnAndReflect key={i} entry={entry} showSpiritual={faith}/>)}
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
  await page.evaluate(() => window.resumeReading());
  await page.getByRole("textbox").fill("Discard this fictional draft");
  await activateTwice(button(page, "Skip the question"));
  assert.equal((await records(page)).closings.length, 1);
  assert.equal((await records(page)).closings[0].reply, null);
  await page.evaluate(() => window.resumeClosing());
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
  assert.equal(saved.leaves, 1);
  await button(page, "Fixture change preference").click();
  await page.getByText(/hidden with your current setting/).waitFor();
  assert.equal(await page.getByText("Fixture reading for Stuck").count(), 0);
  assert.deepEqual((await records(page)).readings, saved.readings);
  assert.deepEqual((await records(page)).closings, saved.closings);
});

test("leaving during a reading discards a late result and the next visit stays fresh", async (t) => {
  const page = await setup(t, { pause: true });
  await page.getByLabel("Anxious", { exact: true }).check();
  await button(page, "Read my reflection").click();
  await exit(page);
  await button(page, "Fixture new visit").click();
  await page.evaluate(() => window.resumeReading());
  assert.equal(await button(page, "Read my reflection").isDisabled(), true);
  assert.equal(await page.getByRole("textbox").count(), 0);
  assert.deepEqual((await records(page)).saved, []);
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
