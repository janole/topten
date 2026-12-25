import assert from "node:assert/strict";
import { after, before, test } from "node:test";

import type { Service } from "./service.ts";
import { startService } from "./service.ts";

// Everything a game relies on, over HTTP, so it can run against any deployment. It plays the game
// `test` with fresh player ids and assumes nothing about scores that are already there.

const origin = process.env["TOPTEN_TEST_ORIGIN"] ?? "https://game.example";

interface Standing { rank: number; name: string; score: number; at: number; recording: { id: string; version: string } | null }
interface Board { game: string; season: number; top: Standing[]; you: Standing | null }

let service: Service;
before(async () => { service = await startService({ TOPTEN_ORIGINS: origin }); });
after(async () => { await service.stop(); });

// A deployed service sits behind a rate limit; wait for it rather than fail.
async function patiently(path: string, init: RequestInit = {}): Promise<Response>
{
    for (;;)
    {
        const response = await fetch(service.url + path, init);
        if (response.status !== 429) {return response;}
        await response.body?.cancel();
        await new Promise(resolve => setTimeout(resolve, 1000));
    }
}

const post = (path: string, body: unknown): Promise<Response> => patiently(path, { method: "POST", headers: { "Content-Type": "application/json", "Origin": origin }, body: JSON.stringify(body) });

async function startRun(options: object = {}): Promise<string>
{
    const response = await post("/v1/runs", { game: "test", ...options });
    assert.equal(response.status, 201);
    return (await response.json() as { token: string }).token;
}

async function board(player?: string, season = 2): Promise<Board>
{
    const response = await patiently(`/v1/boards/test?season=${season}`, { headers: player ? { "Topten-Player": player } : {} });
    assert.equal(response.status, 200);
    return await response.json() as Board;
}

async function assertFails(response: Response, status: number, error: string): Promise<void>
{
    assert.deepEqual(await response.json(), { error });
    assert.equal(response.status, status);
}

const claim = (token: string, changes: object = {}): object => ({ token, player: crypto.randomUUID(), name: "AAA", score: 300, kills: 3, seconds: 2, ...changes });

test("health answers ok", async () =>
{
    const response = await patiently("/health");
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true });
});

test("a finished run gets a place on the board", async () =>
{
    const player = crypto.randomUUID();
    assert.equal((await board(player)).you, null);
    const response = await post("/v1/scores", claim(await startRun(), { player, name: "OLE" }));
    assert.equal(response.status, 201);
    const { you } = await response.json() as { you: Standing };
    assert.equal(you.name, "OLE");
    assert.equal(you.score, 300);
    const after = await board(player);
    assert.equal(after.you?.score, 300);
    assert.ok(after.top.length >= 1 && after.top.length <= 10);
    assert.ok(!JSON.stringify(after).includes(player), "the board must not give player ids away");
});

test("a worse run leaves the best one standing", async () =>
{
    const player = crypto.randomUUID();
    await post("/v1/scores", claim(await startRun(), { player, score: 500 }));
    const response = await post("/v1/scores", claim(await startRun(), { player, score: 200 }));
    assert.equal(response.status, 201);
    assert.equal((await response.json() as { you: Standing }).you.score, 500);
});

test("seasons have boards of their own", async () =>
{
    const player = crypto.randomUUID();
    await post("/v1/scores", claim(await startRun({ season: 1 }), { player }));
    assert.equal((await board(player, 1)).you?.score, 300);
    assert.equal((await board(player, 2)).you, null);
});

test("a token counts once; the same run sent again gets the same answer", async () =>
{
    const run = claim(await startRun());
    const first = await post("/v1/scores", run);
    const again = await post("/v1/scores", run);
    assert.equal(again.status, 200);
    assert.deepEqual(await again.json(), await first.json());
    await assertFails(await post("/v1/scores", { ...run, score: 400 }), 409, "taken");
    await assertFails(await post("/v1/scores", { ...run, player: crypto.randomUUID() }), 409, "taken");
});

test("a changed or made-up token is refused", async () =>
{
    const token = await startRun();
    const [payload = "", signature = ""] = token.split(".");
    const forged = btoa(atob(payload).replace("\"season\":2", "\"season\":1")).replaceAll("=", "");
    assert.notEqual(forged, payload);
    for (const bad of [`${forged}.${signature}`, `${payload}.${signature.slice(0, -4)}AAAA`, payload, "nonsense", ""])
    {
        await assertFails(await post("/v1/scores", claim(bad)), 403, "bad_token");
    }
});

test("an impossible run is refused", async () =>
{
    const token = await startRun();
    for (const changes of [{ seconds: 3600 }, { score: 1_000_000 }, { kills: 10_000 }])
    {
        await assertFails(await post("/v1/scores", claim(token, changes)), 422, "implausible");
    }
});

test("the shortest and the longest name come back whole", async () =>
{
    for (const name of ["A", "TOPTEN42".repeat(8)])
    {
        const response = await post("/v1/scores", claim(await startRun(), { name }));
        assert.equal(response.status, 201);
        assert.equal((await response.json() as { you: Standing }).you.name, name);
    }
});

test("names that can't go on a public board are refused", async () =>
{
    const token = await startRun();
    for (const name of ["", "A".repeat(65), "abc", "<b>", "KKK", "XXFUCKXX"]) {await assertFails(await post("/v1/scores", claim(token, { name })), 422, "bad_name");}
});

test("each game has its own longest name", async () =>
{
    // An impossible score, so that nothing reaches the game's real board.
    const run = claim(await startRun({ game: "starwake" }), { score: 1_000_000 });
    await assertFails(await post("/v1/scores", { ...run, name: "A".repeat(9) }), 422, "implausible");
    await assertFails(await post("/v1/scores", { ...run, name: "A".repeat(10) }), 422, "bad_name");
});

// The recording limit of the game `test` and of Starwake.
const maxRecording = 1024 * 1024;

const postRecording = (token: string, body: Uint8Array<ArrayBuffer>, version = "2"): Promise<Response> => patiently(`/v1/recordings?version=${version}`, { method: "POST", headers: { "Content-Type": "application/octet-stream", "Origin": origin, "Topten-Token": token }, body });

// Random, so nothing on the way can make it smaller.
function makeRecording(size: number): Uint8Array<ArrayBuffer>
{
    const bytes = new Uint8Array(size);
    for (let at = 0; at < size; at += 65_536) {crypto.getRandomValues(bytes.subarray(at, at + 65_536));}
    return bytes;
}

// A run that just makes the board, whatever is there already.
async function playOntoBoard(player: string): Promise<{ token: string; score: number }>
{
    const { top } = await board();
    const score = Math.max(300, top.length < 10 ? 0 : (top.at(-1)?.score ?? 0) + 1);
    const token = await startRun();
    assert.equal((await post("/v1/scores", claim(token, { player, score, kills: 10 }))).status, 201);
    return { token, score };
}

test("a run on the board can have a recording, which everyone can fetch", async () =>
{
    const player = crypto.randomUUID();
    const { token } = await playOntoBoard(player);
    assert.equal((await board(player)).you?.recording, null);

    const bytes = makeRecording(5000);
    const sent = await postRecording(token, bytes, "2-portrait");
    assert.equal(sent.status, 201);
    const { recording } = await sent.json() as { recording: { id: string; version: string } };
    assert.equal(recording.version, "2-portrait");

    const after = await board(player);
    assert.deepEqual(after.you?.recording, recording);
    assert.deepEqual(after.top.find(({ rank }) => rank === after.you?.rank)?.recording, recording);
    assert.ok(!JSON.stringify(after).includes(player), "the board must not give player ids away");

    const fetched = await patiently(`/v1/recordings/${recording.id}`, { headers: { Origin: origin } });
    assert.equal(fetched.status, 200);
    assert.equal(fetched.headers.get("Content-Type"), "application/octet-stream");
    assert.equal(fetched.headers.get("Access-Control-Allow-Origin"), origin);
    assert.deepEqual(new Uint8Array(await fetched.arrayBuffer()), bytes);

    // Sent again after a lost answer it's fine; another one for the same run isn't.
    assert.equal((await postRecording(token, bytes, "2-portrait")).status, 200);
    await assertFails(await postRecording(token, bytes, "3"), 409, "taken");
    await assertFails(await postRecording(token, makeRecording(5000), "2-portrait"), 409, "taken");
});

test("the largest recording fits, and it goes when its run drops off the board", async () =>
{
    const player = crypto.randomUUID();
    const { token, score } = await playOntoBoard(player);
    const bytes = makeRecording(maxRecording);
    const sent = await postRecording(token, bytes);
    assert.equal(sent.status, 201);
    const { recording: { id } } = await sent.json() as { recording: { id: string } };
    const fetched = await patiently(`/v1/recordings/${id}`);
    assert.ok(Buffer.from(await fetched.arrayBuffer()).equals(bytes));

    // The board shows a player's best run only, so a better one pushes this one off.
    await post("/v1/scores", claim(await startRun(), { player, score: score + 1, kills: 10 }));
    assert.equal((await board(player)).you?.recording, null);
    await assertFails(await patiently(`/v1/recordings/${id}`), 404, "unknown_recording");
    await assertFails(await postRecording(token, bytes), 409, "off_board");
});

test("a recording that is too large is refused", async () =>
{
    const tooLarge = makeRecording(maxRecording + 1);
    await assertFails(await postRecording(await startRun(), tooLarge), 413, "too_large");
    // Starwake takes as much. No score was sent, so nothing reaches its real board.
    const starwake = await startRun({ game: "starwake" });
    await assertFails(await postRecording(starwake, tooLarge), 413, "too_large");
    await assertFails(await postRecording(starwake, tooLarge.subarray(1)), 409, "off_board");
});

test("a recording needs the token of an accepted run", async () =>
{
    const token = await startRun();
    const bytes = makeRecording(10);
    await assertFails(await postRecording(token, bytes), 409, "off_board");
    for (const bad of [token.slice(0, -4) + "AAAA", "nonsense", ""]) {await assertFails(await postRecording(bad, bytes), 403, "bad_token");}
    await assertFails(await postRecording(token, bytes, ""), 400, "bad_request");
    await assertFails(await postRecording(token, bytes, "A%20B"), 400, "bad_request");
    await assertFails(await postRecording(token, new Uint8Array()), 400, "bad_request");
    await assertFails(await patiently(`/v1/recordings/${crypto.randomUUID()}`), 404, "unknown_recording");
});

test("requests that make no sense are refused", async () =>
{
    const token = await startRun();
    for (const changes of [{ score: -1 }, { score: 1.5 }, { score: "300" }, { kills: null }, { player: "me" }, { token: 5 }])
    {
        await assertFails(await post("/v1/scores", claim(token, changes)), 400, "bad_request");
    }
    await assertFails(await post("/v1/scores", []), 400, "bad_request");
    await assertFails(await patiently("/v1/runs", { method: "POST", body: "{" }), 400, "bad_request");
    await assertFails(await post("/v1/runs", { game: "nope" }), 404, "unknown_game");
    await assertFails(await post("/v1/runs", { game: "constructor" }), 404, "unknown_game");
    await assertFails(await post("/v1/runs", { game: "test", season: 3 }), 404, "unknown_season");
    await assertFails(await patiently("/v1/boards/nope"), 404, "unknown_game");
    await assertFails(await patiently("/v1/boards/test?season=x"), 404, "unknown_season");
    await assertFails(await post("/v1/scores", { pad: "x".repeat(5000) }), 413, "too_large");
});

test("only the game's own pages may call it from a browser", async () =>
{
    const preflight = (from: string): Promise<Response> => patiently("/v1/scores", { method: "OPTIONS", headers: { "Origin": from, "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "content-type,topten-player,topten-token" } });
    const own = await preflight(origin);
    assert.equal(own.headers.get("Access-Control-Allow-Origin"), origin);
    assert.match(own.headers.get("Access-Control-Allow-Headers") ?? "", /topten-player.*topten-token/i);
    assert.equal((await preflight("https://elsewhere.example")).headers.get("Access-Control-Allow-Origin"), null);
});
