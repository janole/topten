import { serve } from "@hono/node-server";

import { createApp } from "./app.ts";

const port = Number(process.env["PORT"] ?? 8080);
const server = serve({ fetch: createApp().fetch, port }, info => { console.log(`topten listens on port ${info.port}`); });

for (const signal of ["SIGINT", "SIGTERM"] as const)
{
    process.once(signal, () => { server.close(() => { process.exit(0); }); });
}
