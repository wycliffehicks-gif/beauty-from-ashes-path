// Run from the repo root: node --test scripts/p3b/check-private-text-ui.cjs.
// BFA_PLAYWRIGHT_MODULE and BFA_CHROMIUM_EXECUTABLE optionally select local installations.
// The origin, Auth, review and send are offline doubles. No app route imports this fixture.
const { after, afterEach, before, beforeEach, test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const esbuild = require("esbuild");
const playwright = process.env.BFA_PLAYWRIGHT_MODULE || "playwright";
const { chromium } = require(playwright);
const { expect } = require(path.join(playwright, "test"));

const pageUrl = "https://private-test.invalid/conversation-staging";
const message = "I found an old birthday card. I miss the person who signed it.";
const reply = "You miss the person who signed that card.";
const closed = "Private testing is closed.";
let browser, context, page, bundle, unexpected;

before(async () => {
  const root = process.cwd();
  const fixture = path.join(__dirname, "private-text-ui-fixture.mjs");
  const result = await esbuild.build({
    stdin: {
      contents: `
        import { createRoot } from 'react-dom/client';
        import { HostedStagingEntry } from '@/components/conversation-staging/HostedStagingEntry';
        createRoot(document.getElementById('app')).render(<HostedStagingEntry />);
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
      "@/integrations/supabase/client": fixture,
      "@/lib/ai/conversation/staging/private-preview-origin": fixture,
      "@/lib/ai/conversation/staging/private-preview.functions": fixture,
      "@/lib/ai/conversation/staging/private-typed-review.functions": fixture,
      "@/lib/ai/conversation/staging/staging.functions": fixture,
    },
  });
  bundle = result.outputFiles[0].text;
  browser = await chromium.launch({
    executablePath: process.env.BFA_CHROMIUM_EXECUTABLE,
    args: ["--disable-background-networking", "--host-resolver-rules=MAP * ~NOTFOUND"],
  });
});
after(async () => {
  await browser?.close();
});

beforeEach(async () => {
  unexpected = [];
  context = await browser.newContext({ serviceWorkers: "block" });
  await context.route("**/*", async (route) => {
    const req = route.request();
    if (req.method() === "GET" && req.url() === pageUrl)
      return route.fulfill({
        contentType: "text/html",
        body: '<main id="app"></main><script src="/fixture.js"></script>',
      });
    if (req.method() === "GET" && req.url() === new URL("/fixture.js", pageUrl).href)
      return route.fulfill({ contentType: "text/javascript", body: bundle });
    unexpected.push(req.method() + " " + req.url());
    return route.abort();
  });
  page = await context.newPage();
  page.on("pageerror", (error) => unexpected.push(error.message));
});
afterEach(async () => {
  await context?.close();
  assert.deepEqual(unexpected, []);
});

async function open(openGate) {
  await page.addInitScript((value) => {
    window.initialPrivateTestOpen = value;
  }, openGate);
  await page.goto(pageUrl);
}
async function sendReviewed() {
  await open(true);
  await page.getByRole("button", { name: "New conversation" }).click();
  await page.getByLabel("Fictional message", { exact: true }).fill(message);
  await page.getByRole("button", { name: "Prepare fictional message" }).click();
  const send = page.getByRole("button", { name: "Send reviewed message" });
  await expect(send).toBeVisible();
  await send.focus();
  await send.evaluate((button) => {
    button.click();
    button.click();
  });
  await page.waitForFunction(() => window.privateTextFixture.hasPending());
  await expect(page.getByLabel("Fictional message", { exact: true })).toBeFocused();
  const { reviews, operations } = await page.evaluate(() => ({
    reviews: window.privateTextFixture.reviews,
    operations: window.privateTextFixture.operations,
  }));
  assert.deepEqual(
    operations.map((op) => op.action),
    ["create", "private-append"],
  );
  assert.equal(reviews.length, 1);
  assert.equal(reviews[0].message, message);
  assert.equal(reviews[0].revision, 0);
  assert.equal(reviews[0].thread, "00000000-0000-4000-8000-000000000103");
  assert.match(reviews[0].requestId, /^[0-9a-f-]{36}$/);
  assert.deepEqual(operations[1], { ...reviews[0], action: "private-append" });
}
async function assertOneSend() {
  assert.deepEqual(
    await page.evaluate(() => window.privateTextFixture.operations.map((item) => item.action)),
    ["create", "private-append"],
  );
}
const turns = () => page.locator("ol li");

test("closed preview exposes no private conversation or operation", async () => {
  await open(false);
  await expect(page.getByText(closed, { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "New conversation" })).toHaveCount(0);
  assert.deepEqual(await page.evaluate(() => window.privateTextFixture.operations), []);
  assert.deepEqual(await page.evaluate(() => window.privateTextFixture.reviews), []);
});

test("one reviewed message renders both turns in the signed-in thread after a double click", async () => {
  await sendReviewed();
  await expect(turns()).toHaveCount(0);
  await page.evaluate((answer) => window.privateTextFixture.finish(answer), reply);
  await expect(turns().locator("p")).toHaveText([message, reply]);
  await expect(turns().locator("span")).toHaveText(["You", "Beauty from Ashes"]);
  await expect(page.getByLabel("Fictional message", { exact: true })).toHaveValue("");
  await expect(page.getByRole("button", { name: "Send reviewed message" })).toHaveCount(0);
  await assertOneSend();
});

test("the review identifies the recipient, keeps the draft editable and retires an old send", async () => {
  await open(true);
  await page.getByRole("button", { name: "New conversation" }).click();
  const draft = page.getByLabel("Fictional message", { exact: true });
  const prepare = page.getByRole("button", { name: "Prepare fictional message" });
  const send = page.getByRole("button", { name: "Send reviewed message" });
  await expect(draft).toHaveAccessibleDescription(/invented examples.*separate step.*OpenAI/);
  await expect(page.getByRole("link", { name: "Support & Safety" })).toHaveAttribute("href", "/support");
  await draft.fill(message);
  await prepare.click();
  await expect(page.getByRole("heading", { name: "Check your message before sending" })).toBeFocused();
  await expect(page.getByTestId("reviewed-text")).toHaveText(message);
  await expect(page.getByText(/Christian content is off.*OpenAI/)).toBeVisible();
  await page.getByRole("button", { name: "Keep editing" }).click();
  await expect(draft).toBeFocused();
  await expect(draft).toHaveValue(message);
  await expect(send).toHaveCount(0);
  await prepare.click();
  await expect(send).toBeVisible();
  await draft.fill(message + " A different draft.");
  await expect(send).toHaveCount(0);
  await expect(page.getByTestId("reviewed-text")).toHaveCount(0);
  const { operations, reviews } = await page.evaluate(() => window.privateTextFixture);
  assert.deepEqual(operations.map((op) => op.action), ["create"]);
  assert.equal(reviews.length, 2);
  assert.notEqual(reviews[0].requestId, reviews[1].requestId);
});

test("an ambiguous send retains the draft and gives no reply or automatic retry", async () => {
  await sendReviewed();
  await page.evaluate(() => window.privateTextFixture.finish(null));
  await expect(
    page.getByText(/Unsaved changes may not be recoverable. Nothing was retried/),
  ).toBeVisible();
  await expect(page.getByLabel("Fictional message", { exact: true })).toHaveValue(message);
  await expect(page.getByRole("button", { name: "Prepare fictional message" })).toBeDisabled();
  await expect(turns()).toHaveCount(0);
  await assertOneSend();
});

test("closing and reopening the preview discards a late reply from the earlier session view", async () => {
  await sendReviewed();
  await page.evaluate(() => window.privateTextFixture.setAvailable(false));
  await expect(page.getByText(closed, { exact: true })).toBeVisible();
  await page.evaluate((answer) => window.privateTextFixture.finish(answer), reply);
  await page.evaluate(() => window.privateTextFixture.setAvailable(true));
  await expect(page.getByRole("button", { name: "New conversation" })).toBeVisible();
  await expect(page.getByText(reply, { exact: true })).toHaveCount(0);
  await expect(page.getByLabel("Fictional message", { exact: true })).toHaveCount(0);
  await assertOneSend();
});
