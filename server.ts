import { Hono } from "hono";
import { cors } from "hono/cors";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import { sign, verify } from "hono/jwt";
import { sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import data from "./src/runs.json" with { type: "json" };
import { defaults, type Rules } from "./src/health.ts";
const projects = new Set(data.map((r) => r.project));
const environments = new Set(data.map((r) => r.environment));
const limits = z.int().min(0).max(1000000);
const schema = z
  .object({
    pass: z.number().min(0).max(100),
    failed: limits,
    skipped: limits,
    excluded: limits,
    hours: limits.min(1),
  })
  .strict();
export async function createApp(
  db: { execute(q: SQL): Promise<{ rows: any[] }> },
  demo = false,
) {
  const {
    SESSION_SECRET,
    FRONTEND_URL,
    GITHUB_CLIENT_ID,
    GITHUB_CLIENT_SECRET,
    GITHUB_ADMIN_ID,
  } = process.env;
  if (
    !demo &&
    (!SESSION_SECRET ||
      SESSION_SECRET.length < 32 ||
      !FRONTEND_URL ||
      !GITHUB_CLIENT_ID ||
      !GITHUB_CLIENT_SECRET ||
      !GITHUB_ADMIN_ID)
  )
    throw Error("Missing production configuration");
  const secret = demo ? crypto.randomUUID() : SESSION_SECRET!;
  const query = async (q: SQL) => (await db.execute(q)).rows;
  await query(
    sql`create table if not exists policy(env text, project text, rules jsonb not null,primary key(env,project))`,
  );
  await query(
    sql`create table if not exists members(uid text primary key,login text not null)`,
  );
  await query(
    sql`create table if not exists owners(project text,uid text references members,primary key(project,uid))`,
  );
  await query(
    sql`create table if not exists mock_clock(id int primary key, started timestamptz default now())`,
  );
  await query(sql`insert into mock_clock(id) values(1) on conflict do nothing`);
  const users = ["Viewer", "Owner", "Administrator"];
  if (demo) {
    for (const name of users)
      await query(
        sql`insert into members values(${name},${name}) on conflict do nothing`,
      );
    await query(
      sql`insert into owners select 'Checkout API','Owner' where not exists(select 1 from members where uid='seed') on conflict do nothing`,
    );
    await query(
      sql`insert into members values('seed','seed') on conflict do nothing`,
    );
  }
  const app = new Hono<{
    Variables: { uid: string; admin: boolean };
  }>().basePath("/api");
  if (!demo) app.use("*", cors({ origin: new URL(FRONTEND_URL!).origin }));
  app.use("*", async (c, next) => {
    c.header("Cache-Control", "no-store");
    await next();
  });
  const token = (uid: string) =>
    sign(
      { sub: uid, exp: Math.floor(Date.now() / 1000) + 28800 },
      secret,
      "HS256",
    );
  if (demo)
    app.post("/demo/:user", async (c) =>
      users.includes(c.req.param("user"))
        ? c.json({ token: await token(c.req.param("user")) })
        : c.text("Invalid user", 400),
    );
  else {
    app.get("/login", (c) => {
      const state = crypto.randomUUID();
      setCookie(c, "state", state, {
        httpOnly: true,
        secure: true,
        sameSite: "Lax",
        maxAge: 600,
        path: "/api",
      });
      return c.redirect(
        "https://github.com/login/oauth/authorize?" +
          new URLSearchParams({ client_id: GITHUB_CLIENT_ID!, state }),
      );
    });
    app.get("/callback", async (c) => {
      const { state, code } = c.req.query();
      if (!state || !code || state !== getCookie(c, "state"))
        return c.text("Sign-in expired", 400);
      deleteCookie(c, "state", { path: "/api" });
      const auth = await fetch("https://github.com/login/oauth/access_token", {
        method: "POST",
        headers: { Accept: "application/json" },
        body: new URLSearchParams({
          client_id: GITHUB_CLIENT_ID!,
          client_secret: GITHUB_CLIENT_SECRET!,
          code,
        }),
      });
      const access = (await auth.json()).access_token;
      if (!access) return c.text("GitHub sign-in failed", 401);
      const res = await fetch("https://api.github.com/user", {
        headers: {
          Authorization: "Bearer " + access,
          "User-Agent": "b-testops",
        },
      });
      if (!res.ok) return c.text("GitHub sign-in failed", 401);
      const { id, login } = await res.json();
      await query(
        sql`insert into members values(${String(id)},${login}) on conflict(uid) do update set login=excluded.login`,
      );
      return c.redirect(FRONTEND_URL + "#session=" + (await token(String(id))));
    });
  }
  app.use("*", async (c, next) => {
    let uid;
    try {
      uid = (
        await verify(
          (c.req.header("Authorization") || "").replace(/^Bearer /, ""),
          secret,
          "HS256",
        )
      ).sub;
    } catch {}
    if (typeof uid !== "string") return c.text("Sign in again", 401);
    c.set("uid", uid);
    c.set("admin", uid === (demo ? "Administrator" : GITHUB_ADMIN_ID));
    await next();
  });
  const owns = (uid: string, project: string) =>
    sql`exists(select 1 from owners where uid=${uid} and project=${project})`;
  app.get("/dashboard/:env", async (c) => {
    const env = c.req.param("env"),
      uid = c.get("uid"),
      admin = c.get("admin");
    const [user] = await query(sql`select login from members where uid=${uid}`);
    const owners = await query(
      sql`select * from owners where ${admin} or uid=${uid}`,
    );
    const members = admin
      ? await query(sql`select * from members where uid!='seed' order by login`)
      : [];
    const policies = await query(sql`select * from policy where env=${env}`);
    const rules: Record<string, Rules> = Object.fromEntries(
      policies.map((p) => [p.project, p.rules]),
    );
    rules.org ??= defaults;
    const [clock] = await query(sql`select started from mock_clock where id=1`);
    return c.json({
      anchor: new Date(clock.started).getTime(),
      login: user.login,
      uid,
      admin,
      owners,
      members,
      rules,
    });
  });
  app.put("/policy/:env/:project", async (c) => {
    const { env, project } = c.req.param();
    if (!environments.has(env) || (!projects.has(project) && project !== "org"))
      return c.text("Unknown scope", 400);
    const result = schema
      .nullable()
      .safeParse(await c.req.json().catch(() => undefined));
    if (!result.success) return c.text("Check threshold values", 400);
    const allowed = sql`(${c.get("admin")} or ${owns(c.get("uid"), project)})`;
    if (!(await query(sql`select ${allowed} as ok`))[0].ok)
      return c.text("Permission denied", 403);
    if (result.data === null)
      await query(
        sql`delete from policy where env=${env} and project=${project} and ${allowed}`,
      );
    else
      await query(
        sql`insert into policy select ${env},${project},${JSON.stringify(result.data)}::jsonb where ${allowed} on conflict(env,project) do update set rules=excluded.rules`,
      );
    return c.json({ ok: true });
  });
  app.put("/owners/:project", async (c) => {
    if (!c.get("admin")) return c.text("Permission denied", 403);
    const project = c.req.param("project");
    const body = z
      .object({ uid: z.string(), grant: z.boolean() })
      .safeParse(await c.req.json().catch(() => null));
    if (!projects.has(project) || !body.success)
      return c.text("Invalid assignment", 400);
    const { uid, grant } = body.data;
    if (grant)
      await query(
        sql`insert into owners select ${project},uid from members where uid=${uid} on conflict do nothing`,
      );
    else
      await query(
        sql`delete from owners where project=${project} and uid=${uid}`,
      );
    return c.json({ ok: true });
  });
  return app;
}
