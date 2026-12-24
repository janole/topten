import type { ChildProcess } from "node:child_process";
import { spawn } from "node:child_process";
import { once } from "node:events";

/** A running service to test: its address, and how to stop it if the tests started it. */
export interface Service {
    url: string;
    stop: () => Promise<void>;
}

const port = 3957;

/** The service at TOPTEN_URL if set, so any deployment can be tested; else one started here from the sources. */
export async function startService(env: Record<string, string> = {}): Promise<Service>
{
    const given = process.env["TOPTEN_URL"];
    if (given) {return { url: given.replace(/\/$/, ""), stop: () => Promise.resolve() };}
    const child = spawn(process.execPath, ["src/server.ts"], { env: { ...process.env, PORT: String(port), TOPTEN_DB: ":memory:", TOPTEN_SECRET: "only for the tests, but long enough", ...env }, stdio: ["ignore", "ignore", "inherit"] });
    const url = `http://127.0.0.1:${port}`;
    await untilHealthy(url, child);
    return { url, stop: async () => { child.kill("SIGTERM"); await once(child, "exit"); } };
}

async function untilHealthy(url: string, child: ChildProcess): Promise<void>
{
    for (let tries = 0; tries < 100; tries++)
    {
        if (child.exitCode !== null) {throw new Error(`The service exited with code ${child.exitCode}.`);}
        const ok = await fetch(url + "/health").then(response => response.ok, () => false);
        if (ok) {return;}
        await new Promise(resolve => setTimeout(resolve, 50));
    }
    child.kill();
    throw new Error("The service didn't become healthy.");
}
