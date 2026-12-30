import { serve } from "@hono/node-server";
import { drizzle } from "drizzle-orm/pglite";
import { createApp } from "./server.ts";
const app = await createApp(drizzle(".data"), true);
serve({ fetch: app.fetch, hostname: "127.0.0.1", port: 8790 });
