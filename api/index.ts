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
    app ??= createApp(drizzle(pool)).catch((error) => {
      app = undefined;
      throw error;
    });
    return (await app).fetch(req);
  },
};
