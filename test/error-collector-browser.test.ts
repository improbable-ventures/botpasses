/**
 * The browser reporter on real pages. Chromium opens https://staging.botpasses.com, and every
 * request to it is answered by a loopback server, so the host check and the policy both apply.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { COLLECTOR_ORIGIN } from "../src/hosted/error-collector.ts";
import { STAGING_ORIGIN } from "../src/brand.ts";
import type { HostedKernel } from "../src/hosted/kernel.ts";
import { bootConsoleServer } from "./helpers/console-boot.ts";
import { getAsHost } from "./helpers/get-as-host.ts";
import { launchChromium, playwrightUnavailableReason, type PwPage } from "./helpers/playwright.ts";

const skip = playwrightUnavailableReason() ?? false;
const CANARY = "sk-canary-7f3a9b2c";

async function serveAsStaging(page: PwPage, base: string, sent: string[]): Promise<void> {
  await page.route(`${STAGING_ORIGIN}/**`, async (route) => {
    const path = route.request().url().slice(STAGING_ORIGIN.length);
    if (path.startsWith("/api/need-items/")) {
      const need = { kind: "item", status: "pending", client_name: "Agent", suggested_name: "example", host: "api.example.com" };
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(need) });
    }
    await route.fulfill(await getAsHost(base, path, new URL(STAGING_ORIGIN).host));
  });
  await page.route(`${COLLECTOR_ORIGIN}/**`, async (route) => {
    sent.push(route.request().postData() ?? "");
    await route.fulfill({ status: 204 });
  });
}

/** A real collect request: an unknown one gets a page with no script on it. */
async function pendingNeed(kernel: HostedKernel): Promise<string> {
  const { orgId } = await kernel.createOrg("acme", "user_owner");
  const { client } = await kernel.createModelClient({ orgId, name: "agent", environment: "staging" });
  const miss = await kernel.findItems({ orgId, clientId: client.id, environment: "staging", host: "api.example.com" });
  if (miss.status !== "need_item") throw new Error(`expected need_item, got ${miss.status}`);
  return miss.need_id;
}

test("an error on the collect page is reported without the secret in it", { skip }, async () => {
  const server = await bootConsoleServer({ deployPlane: "staging", publicUrl: STAGING_ORIGIN });
  const browser = await launchChromium();
  try {
    const page = await (await browser.newContext()).newPage();
    const sent: string[] = [];
    await serveAsStaging(page, server.base, sent);
    for (const path of [`/collect/${await pendingNeed(server.kernel)}`, "/sign-in", "/console"]) {
      sent.length = 0;
      await page.goto(`${STAGING_ORIGIN}${path}?token=${CANARY}`);
      if (path.startsWith("/collect/")) {
        await page.waitForSelector("#fulfill-value");
        await page.fill("#fulfill-value", CANARY);
      }
      await page.evaluate(`setTimeout(() => { throw new TypeError("[TEST] could not save ${CANARY}"); }, 0)`);
      for (let i = 0; i < 200 && sent.length === 0; i++) await page.waitForTimeout(50);
      assert.equal(sent.length, 1, `${path}: ${sent.length} reports`);
      const body = sent[0] ?? "";
      assert.ok(!body.includes(CANARY), body);
      const report = JSON.parse(body) as Record<string, unknown>;
      assert.equal(report.product, "botpasses");
      assert.equal(report.type, "TypeError");
      assert.equal(report.text, "off");
      assert.equal(report.test, true);
      assert.equal("message" in report || "stack" in report, false);
      assert.equal(report.path, path.startsWith("/collect") ? "/collect/*" : path);
    }
  } finally {
    await browser.close();
    await server.close();
  }
});

test("the same pages on another host report nothing", { skip }, async () => {
  const server = await bootConsoleServer();
  const browser = await launchChromium();
  try {
    const page = await (await browser.newContext()).newPage();
    const sent: string[] = [];
    await serveAsStaging(page, server.base, sent);
    await page.goto(`${server.base}/sign-in`);
    await page.evaluate(`setTimeout(() => { throw new Error("[TEST] x"); }, 0)`);
    await page.waitForTimeout(300);
    assert.deepEqual(sent, []);
  } finally {
    await browser.close();
    await server.close();
  }
});
