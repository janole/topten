import { Hono } from "hono";

/** The HTTP API, the same on every platform. */
export function createApp(): Hono
{
    const app = new Hono();
    app.get("/health", c => c.json({ ok: true }));
    return app;
}
