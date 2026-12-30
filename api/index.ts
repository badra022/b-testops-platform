import { drizzle } from "drizzle-orm/node-postgres";
import { createApp } from "../server.ts";
let app: ReturnType<typeof createApp> | undefined;
export default {
  async fetch(req: Request) {
    app ??= createApp(drizzle(process.env.DATABASE_URL!));
    return (await app).fetch(req);
  },
};
