import { drizzle } from "drizzle-orm/node-postgres";
import { createApp } from "../server.ts";
import { Pool } from "pg";
let app: ReturnType<typeof createApp> | undefined;
let pool: Pool | undefined;
export default {
  async fetch(req: Request) {
    if (!process.env.DATABASE_URL)
      return new Response("Database not configured", { status: 503 });
    pool ??= new Pool({
      connectionString: process.env.DATABASE_URL,
      max: 3,
      connectionTimeoutMillis: 8000,
      idleTimeoutMillis: 10000,
    });
    if (!process.env.GITHUB_CLIENT_ID || !process.env.GITHUB_CLIENT_SECRET) {
      // Keep every protected route closed while OAuth setup is pending.
      if (new URL(req.url).pathname !== "/api/health")
        return new Response("Sign-in not configured", { status: 503 });
      try {
        await pool.query("SELECT 1");
        return Response.json(
          { ready: false, database: "connected", mode: "awaiting-oauth" },
          { status: 503, headers: { "Cache-Control": "no-store" } },
        );
      } catch {
        return new Response("Database unavailable", { status: 503 });
      }
    }
    app ??= createApp(drizzle(pool)).catch((error) => {
      app = undefined;
      throw error;
    });
    return (await app).fetch(req);
  },
};
