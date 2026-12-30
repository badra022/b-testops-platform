import test from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../server.ts";
import { drizzle } from "drizzle-orm/pglite";
import { defaults, evaluate, latest, type Run } from "../src/health.ts";
const r: Run = {
  project: "a",
  id: "1",
  team: "a",
  portfolio: "p",
  trigger: "Manual",
  execution: "",
  report: "",
  environment: "Staging",
  completed: 1,
  passed: 38,
  failed: 2,
  skipped: 5,
  excluded: 5,
};
test("inclusive limits and pass denominator", () => {
  assert.deepEqual(evaluate(r, defaults, 86400001), { rate: 95, reasons: [] });
  assert.equal(
    evaluate({ ...r, skipped: 6, excluded: 6 }, defaults, 86400002).reasons
      .length,
    3,
  );
  assert.equal(
    evaluate({ ...r, passed: 0, failed: 0 }, defaults, 1).rate,
    null,
  );
});
test("latest completed per environment", () =>
  assert.deepEqual(
    latest(
      [
        { ...r, completed: null },
        r,
        { ...r, completed: 0 },
        { ...r, environment: "Production", completed: 5 },
      ],
      "Staging",
    ),
    [r],
  ));
test("server enforces access, environment isolation, shared settings and revocation", async (t) => {
  t.after(async () => {
    await db.$client.close();
  });
  const db = drizzle();
  const app = await createApp(db, true);
  async function user(name: string) {
    const { token } = await (
      await app.request("/api/demo/" + name, { method: "POST" })
    ).json();
    return (path: string, value?: unknown) =>
      app.request("/api/" + path, {
        method: value ? "PUT" : "GET",
        headers: { Authorization: "Bearer " + token },
        body: JSON.stringify(value),
      });
  }
  const viewer = await user("Viewer"),
    owner = await user("Owner"),
    admin = await user("Administrator");
  const path = "policy/Staging/Checkout%20API";
  assert.equal((await app.request("/api/dashboard/Staging")).status, 401);
  assert.equal((await viewer(path, defaults)).status, 403);
  assert.equal((await owner("policy/Staging/org", defaults)).status, 403);
  assert.equal(
    (await owner("policy/Staging/Storefront", defaults)).status,
    403,
  );
  assert.equal((await owner(path, { ...defaults, pass: 101 })).status, 400);
  assert.equal((await owner(path, { ...defaults, failed: 3 })).status, 200);
  assert.equal(
    (await (await viewer("dashboard/Staging")).json()).rules["Checkout API"]
      .failed,
    3,
  );
  assert.equal(
    (await (await viewer("dashboard/Production")).json()).rules["Checkout API"],
    undefined,
  );
  assert.equal(
    (await admin("owners/Checkout%20API", { uid: "Owner", grant: false }))
      .status,
    200,
  );
  assert.equal((await owner(path, defaults)).status, 403);
});
