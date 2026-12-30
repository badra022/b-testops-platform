import test from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { drizzle } from "drizzle-orm/pglite";
import { sql } from "drizzle-orm";
import { configuration, pagesUrl } from "../auth.ts";
import { createApp } from "../server.ts";
import { defaults } from "../src/health.ts";
const env = {
  FRONTEND_URL: pagesUrl,
  GITHUB_CLIENT_ID: "client",
  GITHUB_CLIENT_SECRET: "mock",
};
const hash = (s: string) => createHash("sha256").update(s).digest("base64url");
test("Bootstrap only applies to this Pages deployment", () => {
  assert.equal(configuration(env).admin, "42746335");
  assert.throws(() =>
    configuration({ ...env, FRONTEND_URL: "https://example.org/" }),
  );
});
test("GitHub OAuth, shared policy updates, revocation and logout", async (t) => {
  const db = drizzle();
  t.after(async () => {
    await db.$client.close();
  });
  const original = process.env;
  process.env = { ...original, ...env };
  delete process.env.GITHUB_ADMIN_ID;
  t.after(() => {
    process.env = original;
  });
  let profile = { login: "viewer", id: 88 };
  let pkce = "";
  const github: typeof fetch = async (input, init) => {
    if (input === "https://github.com/login/oauth/access_token") {
      assert.equal(
        hash((init!.body as URLSearchParams).get("code_verifier")!),
        pkce,
      );
      return Response.json({ access_token: "mock-access" });
    }
    assert.equal(input, "https://api.github.com/user");
    assert.equal(
      new Headers(init?.headers).get("Authorization"),
      "Bearer mock-access",
    );
    return Response.json(profile);
  };
  let app = await createApp(db, false, github);
  assert.equal(
    (await app.request("/api/demo/Administrator", { method: "POST" })).status,
    401,
  );
  async function signin() {
    const verifier = randomBytes(32).toString("base64url");
    const start = await app.request("/api/login?challenge=" + hash(verifier));
    const params = new URL(start.headers.get("location")!).searchParams;
    pkce = params.get("code_challenge")!;
    const cookie = start.headers.get("set-cookie")!.split(";")[0];
    const cb = "/api/callback?code=test&state=" + params.get("state");
    assert.equal((await app.request(cb)).status, 400);
    const res = await app.request(cb, { headers: { cookie } });
    const location = res.headers.get("location")!;
    assert.ok(location.startsWith(pagesUrl + "#grant="));
    const grant = location.split("=")[1];
    const exchange = (v: string) =>
      app.request("/api/exchange", {
        method: "POST",
        body: JSON.stringify({ grant, verifier: v }),
        headers: {
          "Content-Type": "application/json",
          Origin: new URL(pagesUrl).origin,
        },
      });
    assert.equal((await exchange("a".repeat(43))).status, 401);
    const success = await exchange(verifier);
    assert.equal(
      success.headers.get("access-control-allow-origin"),
      new URL(pagesUrl).origin,
    );
    const { token } = await success.json();
    assert.ok(token);
    assert.equal((await exchange(verifier)).status, 401);
    return (path: string, body?: unknown) =>
      app.request("/api/" + path, {
        method: path === "logout" ? "POST" : body === undefined ? "GET" : "PUT",
        body: JSON.stringify(body),
        headers: { Authorization: "Bearer " + token },
      });
  }
  const viewer = await signin();
  profile = { login: "renamed-owner", id: 42746335 };
  const admin = await signin();
  const dash = "dashboard/Staging",
    project = "Checkout%20API",
    policy = "policy/Staging/" + project,
    owners = "owners/" + project;
  assert.equal((await (await viewer(dash)).json()).admin, false);
  assert.equal((await (await admin(dash)).json()).admin, true);
  assert.equal((await viewer(owners, { uid: "88", grant: true })).status, 403);
  assert.equal((await admin(policy, { ...defaults, failed: 3 })).status, 200);
  app = await createApp(db, false, github);
  assert.equal(
    (await (await viewer(dash)).json()).rules["Checkout API"].failed,
    3,
  );
  assert.equal((await admin(owners, { uid: "88", grant: true })).status, 200);
  assert.equal((await viewer(policy, null)).status, 200);
  assert.equal((await admin(owners, { uid: "88", grant: false })).status, 200);
  assert.equal((await viewer(policy, defaults)).status, 403);
  assert.equal((await admin("logout")).status, 204);
  assert.equal((await admin(dash)).status, 401);
  await db.execute(sql`update sessions set expires=now()-interval '1 minute'`);
  assert.equal((await viewer(dash)).status, 401);
});
