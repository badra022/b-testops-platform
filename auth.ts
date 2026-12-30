import { createHash, randomBytes } from "node:crypto";
import { Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { cors } from "hono/cors";
import { sql, type SQL } from "drizzle-orm";
import { z } from "zod";

export const pagesUrl = "https://badra022.github.io/b-testops-platform/";
export function configuration(env: NodeJS.ProcessEnv) {
  const frontend = env.FRONTEND_URL;
  const client = env.GITHUB_CLIENT_ID;
  const secret = env.GITHUB_CLIENT_SECRET;
  // Only bootstrap the repository owner on the agreed Pages deployment.
  const admin =
    env.GITHUB_ADMIN_ID ?? (frontend === pagesUrl ? "42746335" : undefined);
  if (!frontend || !client || !secret || !admin || !/^[1-9]\d*$/.test(admin))
    throw Error("Missing OAuth or admin configuration");
  const url = new URL(frontend);
  if (
    url.protocol !== "https:" ||
    url.hash ||
    url.search ||
    url.username ||
    url.password
  )
    throw Error("Invalid frontend URL");
  return { frontend, client, secret, admin };
}
const random = () => randomBytes(32).toString("base64url");
const digest = (value: string) =>
  createHash("sha256").update(value).digest("base64url");
const key = z.string().regex(/^[\w-]{43}$/);
type Context = { Variables: { uid: string; admin: boolean } };
export async function authApp(
  query: (q: SQL) => Promise<any[]>,
  config: ReturnType<typeof configuration> | null,
  github = fetch,
) {
  const app = new Hono<Context>().basePath("/api");
  if (config)
    app.use(
      "*",
      cors({
        origin: new URL(config.frontend).origin,
        allowHeaders: ["Authorization", "Content-Type"],
        allowMethods: ["GET", "POST", "PUT", "OPTIONS"],
      }),
    );
  app.use("*", async (c, next) => {
    c.header("Cache-Control", "no-store");
    c.header("Referrer-Policy", "no-referrer");
    await next();
  });
  await query(
    sql`create table if not exists sessions (digest text primary key,uid text references members not null,expires timestamptz not null,challenge text)`,
  );
  const issue = async (uid: string, challenge: string | null = null) => {
    const token = random();
    await query(sql`delete from sessions where expires<=now()`);
    await query(
      sql`insert into sessions values(${digest(token)},${uid},now()+${challenge ? "90 seconds" : "8 hours"}::interval,${challenge})`,
    );
    return token;
  };
  app.get("/health", (c) =>
    c.json({ ready: true, mode: config ? "github" : "local" }),
  );
  if (!config) {
    app.post("/demo/:user", async (c) => {
      const user = c.req.param("user");
      return ["Viewer", "Owner", "Administrator"].includes(user)
        ? c.json({ token: await issue(user) })
        : c.text("Invalid user", 400);
    });
  } else {
    app.get("/login", (c) => {
      const challenge = key.safeParse(c.req.query("challenge"));
      if (!challenge.success)
        return c.text("Start sign-in from the dashboard", 400);
      const state = random(),
        verifier = random();
      setCookie(
        c,
        "__Host-signin",
        [state, verifier, challenge.data].join("."),
        {
          httpOnly: true,
          secure: true,
          sameSite: "Lax",
          maxAge: 600,
          path: "/",
        },
      );
      return c.redirect(
        "https://github.com/login/oauth/authorize?" +
          new URLSearchParams({
            client_id: config.client,
            state,
            code_challenge: digest(verifier),
            code_challenge_method: "S256",
          }),
      );
    });
    app.get("/callback", async (c) => {
      const { state, code } = c.req.query();
      const [expected, verifier, challenge] = (
        getCookie(c, "__Host-signin") ?? ""
      ).split(".");
      if (
        !state ||
        state !== expected ||
        !key.safeParse(verifier).success ||
        !key.safeParse(challenge).success
      )
        return c.text("Sign-in expired. Start again from the dashboard.", 400);
      deleteCookie(c, "__Host-signin", { path: "/", secure: true });
      const failed = () => c.redirect(config.frontend + "#signin=failed");
      if (!code) return failed();
      try {
        const auth = await github(
          "https://github.com/login/oauth/access_token",
          {
            method: "POST",
            headers: { Accept: "application/json" },
            body: new URLSearchParams({
              client_id: config.client,
              client_secret: config.secret,
              code,
              code_verifier: verifier,
            }),
            signal: AbortSignal.timeout(10000),
          },
        );
        if (!auth.ok) return failed();
        const access = (await auth.json()).access_token;
        if (!access) return failed();
        const res = await github("https://api.github.com/user", {
          headers: {
            Authorization: "Bearer " + access,
            "User-Agent": "b-testops",
          },
          signal: AbortSignal.timeout(10000),
        });
        if (!res.ok) return failed();
        const { id, login } = z
          .object({ id: z.int().positive(), login: z.string().min(1) })
          .parse(await res.json());
        await query(
          sql`insert into members values(${String(id)},${login}) on conflict(uid) do update set login=excluded.login`,
        );
        return c.redirect(
          config.frontend + "#grant=" + (await issue(String(id), challenge)),
        );
      } catch {
        return failed();
      }
    });
    // Only the tab that started this flow has the verifier. The URL never carries a session.
    app.post("/exchange", async (c) => {
      const body = z
        .object({ grant: key, verifier: key })
        .safeParse(await c.req.json().catch(() => null));
      if (!body.success) return c.text("Invalid sign-in", 400);
      const { grant, verifier } = body.data;
      const [row] = await query(
        sql`delete from sessions where digest=${digest(grant)} and challenge=${digest(verifier)} and expires>now() returning uid`,
      );
      if (!row) return c.text("Sign-in expired", 401);
      return c.json({ token: await issue(row.uid) });
    });
  }
  app.use("*", async (c, next) => {
    const token = c.req
      .header("Authorization")
      ?.match(/^Bearer ([\w-]{43})$/)?.[1];
    if (!token) return c.text("Sign in again", 401);
    const [session] = await query(
      sql`select uid from sessions where digest=${digest(token)} and challenge is null and expires>now()`,
    );
    if (!session) return c.text("Sign in again", 401);
    c.set("uid", session.uid);
    c.set("admin", session.uid === (config?.admin ?? "Administrator"));
    await next();
  });
  app.post("/logout", async (c) => {
    await query(
      sql`delete from sessions where digest=${digest(c.req.header("Authorization")!.slice(7))}`,
    );
    return c.body(null, 204);
  });
  return app;
}
