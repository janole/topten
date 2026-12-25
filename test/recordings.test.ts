import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";

import { createApp } from "../src/app.ts";
import { backUp } from "../src/backup.ts";
import { games, largestRecording } from "../src/games.ts";
import { isVersion } from "../src/rules.ts";
import { openDatabase, SqliteStore } from "../src/sqlite-store.ts";
import type { Score } from "../src/store.ts";
import { signRun } from "../src/token.ts";

// Which recordings are kept and which go; the contract tests cover sending and fetching.

const board = { game: "test", season: 1 };
const bytes = new Uint8Array([1, 2, 3]);
const score = (run: string, points: number, changes: Partial<Score> = {}): Score => ({ ...board, run, player: `player of ${run}`, name: "AAA", score: points, kills: 1, seconds: 5, at: 1, ...changes });

function temporaryFolder(t: { after: (run: () => void) => void }): string
{
    const folder = mkdtempSync(join(tmpdir(), "topten-"));
    t.after(() => { rmSync(folder, { recursive: true }); });
    return folder;
}

async function addRecorded(store: SqliteStore, run: Score): Promise<void>
{
    await store.add(run);
    assert.equal(await store.keepRecording({ ...run, version: "2", bytes }), "kept");
}

test("only the top 10 keep a recording, on each board of its own", async () =>
{
    const store = new SqliteStore(openDatabase(":memory:"));
    await addRecorded(store, score("other season", 1, { season: 2 }));
    await addRecorded(store, score("other game", 1, { game: "starwake" }));
    for (let i = 1; i <= 10; i++) {await addRecorded(store, score(`run ${i}`, i * 100));}

    await store.add(score("too low", 50));
    assert.equal(await store.keepRecording({ ...board, run: "too low", version: "2", bytes }), "off_board");
    assert.ok(await store.recording("run 1"), "a run below the board pushes nobody off");

    await store.add(score("higher", 150));
    assert.equal(await store.recording("run 1"), null);
    assert.ok(await store.recording("run 2"));
    assert.ok(await store.recording("other season"));
    assert.ok(await store.recording("other game"));
});

test("a run on another board than claimed gets no recording", async () =>
{
    const store = new SqliteStore(openDatabase(":memory:"));
    await store.add(score("a", 100));
    assert.equal(await store.keepRecording({ ...board, season: 2, run: "a", version: "2", bytes }), "off_board");
});

test("a recording that doesn't say how long it is is refused", async () =>
{
    const secret = "a secret for the tests, long enough";
    const store = new SqliteStore(openDatabase(":memory:"));
    await store.add(score("a", 100));
    const app = createApp({ store, secret, origins: [] });
    const token = await signRun({ ...board, id: "a", started: 0 }, secret);
    const send = (headers: Record<string, string>): Promise<Response> => Promise.resolve(app.request("/v1/recordings?version=2", { method: "POST", headers: { "Topten-Token": token, ...headers }, body: bytes }));
    assert.equal((await send({})).status, 400);
    assert.equal(await store.recording("a"), null);
    assert.equal((await send({ "Content-Length": "3" })).status, 201);
});

test("deleting a run or a player by hand deletes the recordings", async t =>
{
    const path = join(temporaryFolder(t), "live.sqlite");
    const db = openDatabase(path);
    const store = new SqliteStore(db);
    for (const run of ["a", "b", "c"]) {await addRecorded(store, score(run, 100));}
    const admin = (...args: string[]): string => execFileSync(process.execPath, ["src/admin.ts", ...args], { env: { ...process.env, TOPTEN_DB: path }, encoding: "utf8" });
    assert.match(admin("list", "test"), /recording 2, 3 bytes\n3 runs, 3 with a recording/);
    admin("delete-run", "a");
    admin("delete-player", "player of b");
    assert.equal(await store.recording("a"), null);
    assert.equal(await store.recording("b"), null);
    assert.deepEqual(await store.recording("c"), bytes);
    db.close();
});

test("a backup includes the recordings", async t =>
{
    const folder = temporaryFolder(t);
    const db = openDatabase(join(folder, "live.sqlite"));
    await addRecorded(new SqliteStore(db), score("a", 100));
    await backUp(db, folder, new Date(Date.UTC(2026, 0, 1)));
    db.close();
    const kept = openDatabase(join(folder, "topten-2026-01-01.sqlite"));
    assert.deepEqual(await new SqliteStore(kept).recording("a"), bytes);
    kept.close();
});

test("a database from before recordings keeps its scores and takes recordings", async t =>
{
    const path = join(temporaryFolder(t), "old.sqlite");
    const old = new DatabaseSync(path);
    old.exec(readFileSync("migrations/0001_scores.sql", "utf8") + "PRAGMA user_version = 1;");
    const insert = old.prepare("INSERT INTO scores (run, game, season, player, name, score, kills, seconds, at) VALUES (?, 'test', 1, ?, 'OLD', ?, 1, 5, 1)");
    for (let i = 1; i <= 12; i++) {insert.run(`run ${i}`, `player ${i}`, i * 100);}
    old.close();

    const db = openDatabase(path);
    const store = new SqliteStore(db);
    const top = await store.top("test", 1, 20);
    assert.deepEqual(top.map(entry => entry.score), Array.from({ length: 12 }, (_, i) => 1200 - i * 100));
    assert.ok(top.every(({ version }) => version === null));
    assert.equal(await store.keepRecording({ ...board, run: "run 12", version: "2", bytes }), "kept");
    assert.equal((await store.standing("test", 1, "player 12"))?.version, "2");
    db.close();
});

test("versions are short and plain, and every game's limit fits a row", () =>
{
    for (const version of ["2", "1.4.0", "2-portrait"]) {assert.ok(isVersion(version), version);}
    for (const version of ["", "A", "a b", "<b>", "1".repeat(17), 2, undefined]) {assert.ok(!isVersion(version), String(version));}
    for (const { maxRecording } of Object.values(games)) {assert.ok(maxRecording >= 0 && maxRecording <= largestRecording);}
});
