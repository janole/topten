import { serve } from "@hono/node-server";

import { createApp } from "./app.ts";
import { scheduleBackups } from "./backup.ts";
import { openDatabase, SqliteStore } from "./sqlite-store.ts";

const secret = process.env["TOPTEN_SECRET"] ?? "";
if (secret.length < 32) {throw new Error("Set TOPTEN_SECRET to at least 32 random characters.");}
const origins = (process.env["TOPTEN_ORIGINS"] ?? "").split(",").map(origin => origin.trim()).filter(Boolean);
const port = Number(process.env["PORT"] ?? 8080);

const db = openDatabase(process.env["TOPTEN_DB"] ?? "data/topten.sqlite");
const backups = process.env["TOPTEN_BACKUPS"];
if (backups) {scheduleBackups(db, backups);}
const app = createApp({ store: new SqliteStore(db), secret, origins });
const server = serve({ fetch: app.fetch, port }, info => { console.log(`topten listens on port ${info.port}`); });

for (const signal of ["SIGINT", "SIGTERM"] as const)
{
    process.once(signal, () =>
    {
        server.close(() =>
        {
            db.close();
            process.exit(0);
        });
    });
}
