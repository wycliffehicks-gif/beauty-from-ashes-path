// Isolated browser rehearsal. Every request is intercepted before navigation.
const { after, afterEach, before, beforeEach, test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const esbuild = require("esbuild");
const playwright = process.env.BFA_PLAYWRIGHT_MODULE || "playwright";
const { chromium } = require(playwright);

// Keep this isolated rehearsal runnable with either the full Playwright test
// package or the smaller browser-only runtime. Both assertions auto-retry.
function expect(locator) {
  return {
    async toBeVisible() {
      await locator.waitFor({ state: "visible", timeout: 5000 });
      assert.equal(await locator.isVisible(), true);
    },
    async toHaveCount(expected) {
      const deadline = Date.now() + 5000;
      let actual;
      do {
        actual = await locator.count();
        if (actual === expected) return;
        await new Promise((resolve) => setTimeout(resolve, 50));
      } while (Date.now() < deadline);
      assert.equal(actual, expected);
    },
  };
}

const preview = "https://preview--beauty-from-ashes-path.lovable.app";
const pagePath = "/saved-reflection-staging";
const reading = "Fictional sample: Riley paused for one quiet minute before an appointment.";
const closing = "Fictional sample: Riley chose to pause again tomorrow.";
let browser, bundle, context, page, unexpected;

before(async () => {
  const root = process.cwd();
  const fixture = path.join(__dirname, "hosted-saved-reflection-fixture.mjs");
  const build = await esbuild.build({
    stdin: {
      contents: `
        import { createRoot } from 'react-dom/client';
        import { PrivateSavedReflectionEntry } from '@/components/return-and-reflect/PrivateSavedReflectionEntry';
        createRoot(document.getElementById('app')).render(<PrivateSavedReflectionEntry />);
      `,
      loader: "jsx",
      resolveDir: root,
    },
    bundle: true,
    write: false,
    jsx: "automatic",
    format: "iife",
    define: { "process.env.NODE_ENV": '"production"', "import.meta.env": "{}" },
    alias: {
      "@": path.join(root, "src"),
      "@tanstack/react-start": fixture,
      "@tanstack/react-router": fixture,
      "@/integrations/supabase/client": fixture,
      "@/lib/return-and-reflect/private-saved-walkthrough.functions": fixture,
      "@/lib/ai/conversation/staging/private-typed-review.functions": fixture,
      "@/lib/ai/conversation/staging/staging.functions": fixture,
    },
  });
  bundle = build.outputFiles[0].text;
  browser = await chromium.launch({
    executablePath: process.env.BFA_CHROMIUM_EXECUTABLE,
    args: ["--disable-background-networking", "--host-resolver-rules=MAP * ~NOTFOUND"],
  });
});

beforeEach(async () => {
  unexpected = [];
  context = await browser.newContext({ serviceWorkers: "block" });
  page = await context.newPage();
  page.on("pageerror", (error) => unexpected.push(error.message));
});
afterEach(async () => {
  try {
    if (page && !page.isClosed()) {
      assert.deepEqual(await page.evaluate(() => window.savedWalkthroughFixture?.unexpected), []);
    }
    assert.deepEqual(unexpected, []);
  } finally {
    await context?.close();
  }
});
after(async () => {
  await browser?.close();
});

async function openRehearsal(origin = preview) {
  await context.route("**/*", async (route) => {
    const req = route.request();
    if (req.method() === "GET" && req.url() === origin + pagePath) {
      return route.fulfill({
        contentType: "text/html",
        body: '<link rel="icon" href="data:,"><main id="app"></main><script src="/fixture.js"></script>',
      });
    }
    if (req.method() === "GET" && req.url() === origin + "/fixture.js") {
      return route.fulfill({ contentType: "text/javascript", body: bundle });
    }
    unexpected.push(req.method() + " " + req.url());
    return route.abort();
  });
  await page.goto(origin + pagePath);
}

const button = (name) => page.getByRole("button", { name, exact: true });
const operations = () => page.evaluate(() => window.savedWalkthroughFixture.operations);
const authActions = () => page.evaluate(() => window.savedWalkthroughFixture.authActions);
async function requestEmail(owner) {
  await page.getByTestId("private-staging-email").fill(owner + "@example.invalid");
  await page.getByTestId("private-staging-submit").click();
  await expect(page.getByTestId("private-staging-check-link")).toBeVisible();
  assert.match(await page.locator("body").innerText(), /\bLog In\b/);
  assert.equal(await page.getByTestId("private-staging-code").isVisible(), false);
}
async function signIn(owner) {
  await requestEmail(owner);
  await page.getByTestId("private-staging-code-option").click();
  await page.getByTestId("private-staging-code").fill("123456");
  await page.getByTestId("private-staging-verify").click();
  await expect(button("Check saved sample")).toBeVisible();
}
async function saveSample() {
  await button("Check saved sample").click();
  const preview = page.getByRole("region", { name: "Fictional sample to save" });
  await expect(preview.getByText(reading, { exact: true })).toBeVisible();
  await expect(preview.getByText(closing, { exact: true })).toBeVisible();
  await button("Save fictional sample").click();
  await expect(
    page.getByText("Fictional sample saved. Sign out, then sign in again to check it.", {
      exact: true,
    }),
  ).toBeVisible();
}

test("off-preview origin presents no tester sign-in or saved-sample controls", async () => {
  await openRehearsal("https://unrelated.invalid");
  await expect(page.getByText("Private testing is closed.", { exact: true })).toBeVisible();
  await expect(page.getByTestId("private-staging-email")).toHaveCount(0);
  await expect(button("Check saved sample")).toHaveCount(0);
  assert.deepEqual(await operations(), []);
});

test("the email link opens the saved sample flow, including a delayed sign-in notification", async () => {
  await openRehearsal();
  await requestEmail("riley");
  await expect(button("Check saved sample")).toHaveCount(0);
  assert.deepEqual(await operations(), []);
  await page.evaluate(() => window.savedWalkthroughFixture.completeEmailLink(true));
  await expect(button("Check saved sample")).toBeVisible();
  assert.deepEqual(await authActions(), ["request"]);
  await saveSample();
  await page.getByTestId("private-staging-sign-out").click();

  await requestEmail("riley");
  const check = page.getByTestId("private-staging-check-link");
  await check.click();
  await expect(check).toBeVisible();
  await expect(button("Check saved sample")).toHaveCount(0);
  await expect(page.getByText(reading, { exact: true })).toHaveCount(0);
  assert.deepEqual(await operations(), ["list", "save"]);
  assert.deepEqual(await authActions(), ["request", "request"]);

  // The SDK now has a session but has not notified the original tab.
  await page.evaluate(() => window.savedWalkthroughFixture.completeEmailLink(false));
  await check.click();
  await expect(button("Check saved sample")).toBeVisible();
  await button("Check saved sample").click();
  await button("Reopen saved sample").click();
  await expect(page.getByText(reading, { exact: true })).toBeVisible();
  await expect(page.getByText(closing, { exact: true })).toBeVisible();
  assert.deepEqual(await operations(), ["list", "save", "list", "open"]);
  assert.deepEqual(await authActions(), ["request", "request"]);
});

test("owner can save, sign out, sign back in, reopen, keep, then delete the sample", async () => {
  await openRehearsal();
  await signIn("riley");
  assert.deepEqual(await authActions(), ["request", "code"]);
  assert.deepEqual(await operations(), []);
  await saveSample();
  await page.getByTestId("private-staging-sign-out").click();
  await expect(page.getByTestId("private-staging-email")).toBeVisible();
  await expect(button("Reopen saved sample")).toHaveCount(0);
  await expect(page.getByText(reading, { exact: true })).toHaveCount(0);

  await signIn("sam");
  await expect(page.getByText(reading, { exact: true })).toHaveCount(0);
  await button("Check saved sample").click();
  await expect(button("Save fictional sample")).toBeVisible();
  await expect(button("Reopen saved sample")).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Saved reflection", exact: true })).toHaveCount(0);
  await expect(button("Delete saved reflection")).toHaveCount(0);
  await page.getByTestId("private-staging-sign-out").click();

  await signIn("riley");
  await button("Check saved sample").click();
  await button("Reopen saved sample").click();
  await expect(page.getByText(reading, { exact: true })).toBeVisible();
  await expect(page.getByText(closing, { exact: true })).toBeVisible();
  await button("Delete saved reflection").click();
  await button("Keep reflection").click();
  await expect(page.getByText(reading, { exact: true })).toBeVisible();
  assert.deepEqual(await operations(), ["list", "save", "list", "list", "open"]);
  await button("Delete saved reflection").click();
  await button("Confirm deletion").click();
  await expect(
    page.getByText("The saved fictional sample was deleted.", { exact: true }),
  ).toBeVisible();
  await expect(page.getByText(reading, { exact: true })).toHaveCount(0);
  await expect(button("Save fictional sample")).toHaveCount(0);
  await page.getByTestId("private-staging-sign-out").click();
  await signIn("riley");
  await button("Check saved sample").click();
  await expect(button("Save fictional sample")).toHaveCount(0);
  await expect(
    page.getByText("The saved fictional sample was deleted.", { exact: true }),
  ).toBeVisible();
  assert.deepEqual(await operations(), ["list", "save", "list", "list", "open", "delete", "list"]);
});

test("an earlier owner's delayed read stays hidden after an auth-session change", async () => {
  await openRehearsal();
  await signIn("riley");
  await saveSample();
  await button("Check saved sample").click();
  await page.evaluate(() => window.savedWalkthroughFixture.deferNextOpen());
  await button("Reopen saved sample").click();
  await page.waitForFunction(() => window.savedWalkthroughFixture.hasPendingOpen());
  await page.evaluate(() => window.savedWalkthroughFixture.switchToOtherOwner());
  await expect(
    page.getByText("Check whether this tester has a saved sample.", { exact: true }),
  ).toBeVisible();
  await page.evaluate(() => window.savedWalkthroughFixture.resolveOpen());
  await expect(page.getByText(reading, { exact: true })).toHaveCount(0);
  await expect(page.getByText(closing, { exact: true })).toHaveCount(0);
  await button("Check saved sample").click();
  await expect(button("Save fictional sample")).toBeVisible();
  await expect(button("Delete saved reflection")).toHaveCount(0);
  assert.deepEqual(await operations(), ["list", "save", "list", "open", "list"]);
});

test("a restored browser page and an account switch both clear an open reflection", async () => {
  await openRehearsal();
  await signIn("riley");
  await saveSample();
  const opened = page.getByRole("region", { name: "Saved reflection", exact: true });
  await button("Check saved sample").click();
  await button("Reopen saved sample").click();
  await expect(opened.getByText(reading, { exact: true })).toBeVisible();
  // Inspect the DOM in the same task, before React can process a queued render
  // and before a restored page could clear the evidence on pageshow.
  const visibleAtFreeze = await page.evaluate(({ reading, closing }) => {
    window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
    return [reading, closing].filter((text) => document.body.textContent.includes(text));
  }, { reading, closing });
  assert.deepEqual(visibleAtFreeze, []);
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
  await expect(opened).toHaveCount(0);
  await button("Check saved sample").click();
  await button("Reopen saved sample").click();
  await expect(opened.getByText(reading, { exact: true })).toBeVisible();
  await page.evaluate(() => window.savedWalkthroughFixture.switchToOtherOwner());
  await expect(opened).toHaveCount(0);
  await expect(page.getByText(reading, { exact: true })).toHaveCount(0);
  await expect(button("Delete saved reflection")).toHaveCount(0);
  assert.deepEqual(await operations(), ["list", "save", "list", "open", "list", "open"]);
});

test("checks the saved sample after losing confirmation of a write", async () => {
  await openRehearsal();
  await signIn("riley");
  await button("Check saved sample").click();
  await page.evaluate(() => window.savedWalkthroughFixture.dropNextWriteResponse());
  await button("Save fictional sample").click();
  await expect(page.getByText("Saving could not be confirmed. Choose Check saved sample to see whether it was saved.")).toBeVisible();
  await expect(button("Save fictional sample")).toHaveCount(0);
  await button("Check saved sample").click();
  await button("Reopen saved sample").click();
  await expect(page.getByText(reading, { exact: true })).toBeVisible();
  await expect(page.getByText(closing, { exact: true })).toBeVisible();

  await button("Delete saved reflection").click();
  await page.evaluate(() => window.savedWalkthroughFixture.dropNextWriteResponse());
  await button("Confirm deletion").click();
  await expect(page.getByText("Deletion could not be confirmed. Choose Check saved sample to see whether it was deleted.")).toBeVisible();
  await expect(page.getByText(reading, { exact: true })).toHaveCount(0);
  await button("Check saved sample").click();
  await expect(page.getByText("The saved fictional sample was deleted.", { exact: true })).toBeVisible();
  assert.deepEqual(await operations(), ["list", "save", "list", "open", "delete", "list"]);
});
