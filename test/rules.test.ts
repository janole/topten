import assert from "node:assert/strict";
import { test } from "node:test";

import type { Platform } from "../src/app.ts";
import { createApp } from "../src/app.ts";
import { findGame } from "../src/games.ts";
import { isAllowedName, isPlausible } from "../src/rules.ts";
import { openDatabase, SqliteStore } from "../src/sqlite-store.ts";
import { readRun, signRun } from "../src/token.ts";

// What needs a clock or a store of its own; the contract tests cover the rest over HTTP.

const secret = "a secret for the tests, long enough";
const hour = 60 * 60 * 1000;

function setUp(): { app: ReturnType<typeof createApp>; clock: { now: number }; platform: Platform }
{
    const clock = { now: Date.UTC(2026, 11, 24) };
    const platform = { store: new SqliteStore(openDatabase(":memory:")), secret, origins: [], now: () => clock.now };
    return { app: createApp(platform), clock, platform };
}

type App = ReturnType<typeof createApp>;
const post = (app: App, path: string, body: unknown): Promise<Response> => Promise.resolve(app.request(path, { method: "POST", body: JSON.stringify(body) }));

async function startRun(app: App): Promise<string>
{
    return (await (await post(app, "/v1/runs", { game: "test" })).json() as { token: string }).token;
}

async function play(app: App, clock: { now: number }, player: string, name: string, score: number): Promise<Response>
{
    const token = await startRun(app);
    clock.now += 200_000;
    return post(app, "/v1/scores", { token, player, name, score, kills: 100, seconds: 200 });
}

test("a token comes back as it was signed, and only with the right secret", async () =>
{
    const run = { id: "a", game: "test", season: 1, started: 5 };
    const token = await signRun(run, secret);
    assert.deepEqual(await readRun(token, secret), run);
    assert.equal(await readRun(token, secret + "!"), null);
    assert.equal(await readRun("not.a-token!", secret), null);
    assert.equal(await readRun("", secret), null);
});

test("a run can be sent after a long pause, but not the next day", async () =>
{
    const { app, clock } = setUp();
    const body = { player: crypto.randomUUID(), name: "AAA", score: 100, kills: 1, seconds: 10 };
    const [early, late] = [await startRun(app), await startRun(app)];
    clock.now += 23 * hour;
    assert.equal((await post(app, "/v1/scores", { ...body, token: early })).status, 201);
    clock.now += 2 * hour;
    const response = await post(app, "/v1/scores", { ...body, token: late });
    assert.equal(response.status, 403);
    assert.deepEqual(await response.json(), { error: "expired" });
});

test("the board keeps each player's best, ten at most, and ties go to the earlier one", async () =>
{
    const { app, clock } = setUp();
    const first = crypto.randomUUID();
    await play(app, clock, first, "ONE", 9000);
    await play(app, clock, first, "TWO", 4000);
    await play(app, clock, crypto.randomUUID(), "TIE", 9000);
    for (let i = 0; i < 12; i++) {await play(app, clock, crypto.randomUUID(), "MID", 5000 + i);}
    await play(app, clock, crypto.randomUUID(), "TOP", 9500);

    const last = crypto.randomUUID();
    const { you } = await (await play(app, clock, last, "LOW", 10)).json() as { you: { rank: number } };
    assert.equal(you.rank, 16);

    const board = await (await app.request("/v1/boards/test", { headers: { "Topten-Player": first } })).json() as { top: { name: string; rank: number }[]; you: unknown };
    assert.deepEqual(board.top.map(({ name }) => name), ["TOP", "ONE", "TIE", ...Array.from({ length: 7 }, () => "MID")]);
    assert.deepEqual(board.top.map(({ rank }) => rank), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    assert.deepEqual(board.you, board.top[1]);
});

test("a run measured in the real Starwake passes, and an impossible one doesn't", () =>
{
    const limits = findGame("starwake")?.limits;
    assert.ok(limits);
    const run = { name: "AAA", score: 2400, kills: 24, seconds: 20 };
    assert.ok(isPlausible(run, 20_000, limits));
    // A stage cleared without a scratch: 90 kills, the biggest boss and both bonuses.
    assert.ok(isPlausible({ ...run, score: 9000 + 8000 + 3500, kills: 91, seconds: 131 }, 131_000, limits));
    assert.ok(!isPlausible(run, 10_000, limits), "longer than the time since it started");
    assert.ok(!isPlausible({ ...run, score: 999_999 }, 20_000, limits), "too many points for the time");
    assert.ok(!isPlausible({ ...run, score: 9000, kills: 0 }, 20_000, limits), "too many points for the kills");
    assert.ok(!isPlausible({ ...run, kills: 5000 }, 20_000, limits), "too many kills for the time");
});

test("names are three plain characters and not on the blocklist", () =>
{
    for (const name of ["AAA", "OLE", "J0E", "007"]) {assert.ok(isAllowedName(name), name);}
    for (const name of ["", "AA", "AAAA", "aaa", "A A", "ÄÖÜ", "KKK", "N1G"]) {assert.ok(!isAllowedName(name), name);}
});
