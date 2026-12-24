import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { backUp } from "../src/backup.ts";
import { openDatabase, SqliteStore } from "../src/sqlite-store.ts";

const score = { game: "test", season: 1, player: "p", name: "AAA", score: 100, kills: 1, seconds: 5, at: 1 };

test("backups are daily, limited in number, and can be restored", async t =>
{
    const folder = mkdtempSync(join(tmpdir(), "topten-"));
    t.after(() => { rmSync(folder, { recursive: true }); });
    const path = join(folder, "live.sqlite");
    const backups = mkdtempSync(join(folder, "backups-"));

    const live = openDatabase(path);
    const store = new SqliteStore(live);
    await store.add({ ...score, run: "a" });
    for (const day of [1, 2, 3, 3, 4]) {await backUp(live, backups, new Date(Date.UTC(2026, 0, day, 12)), 3);}
    assert.deepEqual(readdirSync(backups).sort(), ["topten-2026-01-02.sqlite", "topten-2026-01-03.sqlite", "topten-2026-01-04.sqlite"]);

    await store.add({ ...score, run: "b", player: "q", score: 200 });
    live.close();
    const output = execFileSync(process.execPath, ["src/admin.ts", "restore", join(backups, "topten-2026-01-04.sqlite")], { env: { ...process.env, TOPTEN_DB: path }, encoding: "utf8" });
    assert.match(output, /Restored 1 runs/);
    const restored = openDatabase(path);
    assert.deepEqual((await new SqliteStore(restored).top("test", 1, 10)).map(({ player }) => player), ["p"]);
    restored.close();
});
