// Run the production bundle against an in-memory PostgreSQL database.
// Only GitHub's authorization page, token service and profile are simulated.
import { chromium } from "playwright-core";
import { serve } from "@hono/node-server";
import { drizzle } from "drizzle-orm/pglite";
import assert from "node:assert/strict";
import { build, preview } from "vite";
import { createApp } from "../server.ts";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
const outDir = await mkdtemp(join(tmpdir(), "testops-ui-"));
const frontend = "http://127.0.0.1:4183/";
process.env.VITE_API_URL = "http://127.0.0.1:8793/api";
Object.assign(process.env, {
  FRONTEND_URL: "https://badra022.github.io/b-testops-platform/",
  GITHUB_CLIENT_ID: "test",
  GITHUB_CLIENT_SECRET: "test",
});
delete process.env.GITHUB_ADMIN_ID;
const db = drizzle();
let api, ui, browser;
try {
  const app = await createApp(db, false, async (url, options) => {
    if (url === "https://github.com/login/oauth/access_token")
      return Response.json({ access_token: options.body.get("code") });
    assert.equal(url, "https://api.github.com/user");
    const admin = options.headers.Authorization === "Bearer admin";
    return Response.json(
      admin ? { login: "badra022", id: 42746335 } : { login: "Viewer", id: 89 },
    );
  });
  // Translate the configured public origins to loopback for this test only.
  let profile;
  api = serve({
    port: 8793,
    hostname: "127.0.0.1",
    fetch: async (req) => {
      if (req.headers.get("origin") === frontend.slice(0, -1))
        req.headers.set("origin", new URL(process.env.FRONTEND_URL).origin);
      const res = await app.fetch(req);
      const headers = new Headers(res.headers);
      if (headers.has("access-control-allow-origin")) {
        assert.equal(
          headers.get("access-control-allow-origin"),
          "https://badra022.github.io",
        );
        headers.set("access-control-allow-origin", frontend.slice(0, -1));
      }
      if (headers.has("location"))
        headers.set(
          "location",
          headers.get("location").replace(process.env.FRONTEND_URL, frontend),
        );
      if (
        headers
          .get("location")
          ?.startsWith("https://github.com/login/oauth/authorize?")
      ) {
        const state = new URL(headers.get("location")).searchParams.get(
          "state",
        );
        headers.set(
          "location",
          process.env.VITE_API_URL +
            "/callback?code=" +
            profile +
            "&state=" +
            state,
        );
      }
      console.log(req.method, new URL(req.url).pathname, res.status);
      return new Response(res.body, { status: res.status, headers });
    },
  });
  await build({ build: { outDir }, logLevel: "error" });
  ui = await preview({
    build: { outDir },
    preview: { host: "127.0.0.1", port: 4183, strictPort: true },
  });
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  });
  async function open(role, width) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    page.setDefaultTimeout(14000);
    page.on("pageerror", console.error);
    profile = role;
    page.on("requestfailed", (r) =>
      console.log(new URL(r.url()).pathname, r.failure()),
    );
    await page.goto(frontend);
    await page.getByText("Sign in with GitHub").click();
    await page.getByText("Checkout API", { exact: true }).waitFor();
    assert.equal(page.url(), frontend);
    assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
    return page;
  }
  const admin = await open("admin", 1360),
    viewer = await open("viewer", 390);
  await admin.getByText("Administrator", { exact: true }).waitFor();
  assert.equal(await viewer.getByText("Thresholds").count(), 0);
  await admin
    .getByRole("button", { name: "Thresholds for Checkout API" })
    .click();
  await admin.getByLabel("Maximum failed").fill("3");
  await admin.getByText("Save thresholds").click();
  await viewer.locator(".good").getByText("Checkout API").waitFor();
  await viewer.reload();
  await viewer.locator(".good").getByText("Checkout API").waitFor();
  await admin.getByRole("button", { name: "Sign out" }).click();
  await admin.getByText("Sign in with GitHub").waitFor();
  console.log("Administrator, viewer, shared update, reload and logout passed");
} finally {
  await browser?.close();
  await ui?.close();
  api?.close();
  await db.$client.close();
  await rm(outDir, { recursive: true, force: true });
}
