import type { Context } from "hono";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { except } from "hono/combine";
import { cors } from "hono/cors";

import { findGame } from "./games.ts";
import { isAllowedName, isPlausible, isPlayerId, isVersion, readClaim, runLifetime } from "./rules.ts";
import type { Standing, Store } from "./store.ts";
import { boardSize } from "./store.ts";
import { readRun, signRun } from "./token.ts";

/** What the API needs from the platform it runs on. */
export interface Platform {
    store: Store;
    /** Signs the run tokens. Changing it voids the runs being played. */
    secret: string;
    /** The pages whose scripts may call the API. */
    origins: readonly string[];
    now?: () => number;
}

const maxBody = 2048;
/** Names the player on a board request. A header, so the id stays out of access logs. */
const playerHeader = "Topten-Player";
/** Carries the run's token beside a recording, whose body is only the recording. */
const tokenHeader = "Topten-Token";
/** How long a browser may keep a recording, in seconds. It never changes, but it may be deleted. */
const recordingMaxAge = 86_400;

type Failure = "bad_request" | "bad_name" | "bad_token" | "expired" | "implausible" | "off_board" | "taken" | "too_large" | "unknown_game" | "unknown_recording" | "unknown_season";
const statuses = { bad_request: 400, bad_name: 422, bad_token: 403, expired: 403, implausible: 422, off_board: 409, taken: 409, too_large: 413, unknown_game: 404, unknown_recording: 404, unknown_season: 404 } as const;

const fail = (c: Context, error: Failure): Response => c.json({ error }, statuses[error]);

async function readBody(c: Context): Promise<Record<string, unknown> | null>
{
    const body: unknown = await c.req.json().catch(() => null);
    return typeof body === "object" && body !== null && !Array.isArray(body) ? body as Record<string, unknown> : null;
}

// The season asked for if the game has reached it, the current one if none was named.
function pickSeason(asked: unknown, current: number): number | null
{
    if (asked === undefined) {return current;}
    return typeof asked === "number" && Number.isInteger(asked) && asked >= 1 && asked <= current ? asked : null;
}

// Player ids never leave the service: whoever knows one can post as that player.
const publicStanding = ({ rank, name, score, at, run, version }: Standing): object => ({ rank, name, score, at, recording: version === null ? null : { id: run, version } });

/** The HTTP API, the same on every platform. */
export function createApp({ store, secret, origins, now = Date.now }: Platform): Hono
{
    const app = new Hono();
    app.get("/health", async c =>
    {
        await store.top("test", 1, 1);
        return c.json({ ok: true });
    });

    app.use("/v1/*", cors({ origin: [...origins], allowMethods: ["GET", "POST"], allowHeaders: ["Content-Type", playerHeader, tokenHeader], maxAge: 86_400 }));
    app.use("/v1/*", except("/v1/recordings", bodyLimit({ maxSize: maxBody, onError: c => fail(c, "too_large") })));

    app.post("/v1/runs", async c =>
    {
        const body = await readBody(c);
        if (typeof body?.["game"] !== "string") {return fail(c, "bad_request");}
        const game = findGame(body["game"]);
        if (!game) {return fail(c, "unknown_game");}
        const season = pickSeason(body["season"], game.season);
        if (season === null) {return fail(c, "unknown_season");}
        const token = await signRun({ id: crypto.randomUUID(), game: body["game"], season, started: now() }, secret);
        return c.json({ token }, 201);
    });

    app.post("/v1/scores", async c =>
    {
        const body = await readBody(c);
        const claim = body && readClaim(body);
        if (!claim || typeof body["token"] !== "string" || !isPlayerId(body["player"])) {return fail(c, "bad_request");}
        const run = await readRun(body["token"], secret);
        const game = run && findGame(run.game);
        if (!game) {return fail(c, "bad_token");}
        const elapsed = now() - run.started;
        if (elapsed > runLifetime) {return fail(c, "expired");}
        if (!isAllowedName(claim.name, game.nameLength)) {return fail(c, "bad_name");}
        if (!isPlausible(claim, elapsed, game.limits)) {return fail(c, "implausible");}

        const player = body["player"];
        // A repeat is a retry after a lost answer, so it gets the same one.
        const added = await store.add({ ...claim, run: run.id, game: run.game, season: run.season, player, at: now() });
        if (added === "taken") {return fail(c, "taken");}
        const you = await store.standing(run.game, run.season, player);
        return c.json({ you: you && publicStanding(you) }, added === "added" ? 201 : 200);
    });

    app.post("/v1/recordings", async c =>
    {
        // The token is checked before the body is read. It may be older than a day: an accepted score is proof enough.
        const version = c.req.query("version");
        if (!isVersion(version)) {return fail(c, "bad_request");}
        const run = await readRun(c.req.header(tokenHeader) ?? "", secret);
        const game = run && findGame(run.game);
        if (!game) {return fail(c, "bad_token");}

        // Browsers send the length of a body they hold whole, and no more than that can arrive.
        const length = Number(c.req.header("Content-Length") ?? 0);
        if (length > game.maxRecording) {return fail(c, "too_large");}
        const bytes = length > 0 ? await c.req.arrayBuffer().catch(() => null) : null;
        if (!bytes) {return fail(c, "bad_request");}
        const kept = await store.keepRecording({ run: run.id, game: run.game, season: run.season, version, bytes: new Uint8Array(bytes) });
        if (kept === "taken" || kept === "off_board") {return fail(c, kept);}
        return c.json({ recording: { id: run.id, version } }, kept === "kept" ? 201 : 200);
    });

    app.get("/v1/recordings/:id", async c =>
    {
        const bytes = await store.recording(c.req.param("id"));
        if (!bytes) {return fail(c, "unknown_recording");}
        return c.body(new Uint8Array(bytes), 200, { "Content-Type": "application/octet-stream", "Cache-Control": `private, max-age=${recordingMaxAge}, immutable`, "X-Content-Type-Options": "nosniff" });
    });

    app.get("/v1/boards/:game", async c =>
    {
        const id = c.req.param("game");
        const game = findGame(id);
        if (!game) {return fail(c, "unknown_game");}
        const asked = c.req.query("season");
        const season = pickSeason(asked === undefined ? undefined : Number(asked), game.season);
        if (season === null) {return fail(c, "unknown_season");}
        const player = c.req.header(playerHeader);
        if (player !== undefined && !isPlayerId(player)) {return fail(c, "bad_request");}

        const top = await store.top(id, season, boardSize);
        const you = player === undefined ? null : await store.standing(id, season, player);
        c.header("Cache-Control", "no-store");
        return c.json({ game: id, season, top: top.map(publicStanding), you: you && publicStanding(you) });
    });

    app.notFound(c => c.json({ error: "not_found" }, 404));
    app.onError((error, c) =>
    {
        console.error(error);
        return c.json({ error: "internal" }, 500);
    });
    return app;
}
