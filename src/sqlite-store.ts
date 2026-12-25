import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

import type { Recording, Score, Standing, Store } from "./store.ts";
import { isSameRun, queries } from "./store.ts";

const migrations = new URL("../migrations/", import.meta.url);

/** Opens the database file, creating it and bringing its tables up to date. */
export function openDatabase(path: string): DatabaseSync
{
    const db = new DatabaseSync(path);
    db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 5000;");
    migrate(db);
    return db;
}

// Applies the numbered migrations the database hasn't seen; `user_version` counts them.
function migrate(db: DatabaseSync): void
{
    const done = Number(db.prepare("PRAGMA user_version").get()?.["user_version"]);
    const files = readdirSync(migrations).filter(name => name.endsWith(".sql")).sort();
    for (const [index, name] of files.entries())
    {
        if (index < done) {continue;}
        db.exec(`BEGIN; ${readFileSync(new URL(name, migrations), "utf8")}; PRAGMA user_version = ${index + 1}; COMMIT;`);
    }
}

/** Keeps the scores in a SQLite database. */
export class SqliteStore implements Store
{
    readonly #db: DatabaseSync;

    constructor(db: DatabaseSync)
    {
        this.#db = db;
    }

    add(score: Score): Promise<"added" | "repeated" | "taken">
    {
        const { run, game, season, player, name, score: points, kills, seconds, at } = score;
        const { changes } = this.#db.prepare(queries.add).run(run, game, season, player, name, points, kills, seconds, at);
        if (changes > 0)
        {
            this.#db.prepare(queries.dropRecordings).run(game, season, game, season);
            return Promise.resolve("added");
        }
        const kept = this.#db.prepare(queries.byRun).get(run) as unknown as Score;
        return Promise.resolve(isSameRun(kept, score) ? "repeated" : "taken");
    }

    top(game: string, season: number, count: number): Promise<Standing[]>
    {
        return Promise.resolve(this.#db.prepare(queries.top).all(game, season, count) as unknown as Standing[]);
    }

    standing(game: string, season: number, player: string): Promise<Standing | null>
    {
        return Promise.resolve((this.#db.prepare(queries.standing).get(game, season, player) ?? null) as Standing | null);
    }

    keepRecording({ run, game, season, version, bytes }: Recording): Promise<"kept" | "repeated" | "taken" | "off_board">
    {
        const { changes } = this.#db.prepare(queries.keepRecording).run(game, season, version, bytes, run);
        if (changes > 0) {return Promise.resolve("kept");}
        const kept = this.#db.prepare(queries.isSameRecording).get(version, bytes, run);
        if (!kept) {return Promise.resolve("off_board");}
        return Promise.resolve(kept["same"] ? "repeated" : "taken");
    }

    recording(run: string): Promise<Uint8Array | null>
    {
        return Promise.resolve((this.#db.prepare(queries.recording).get(run)?.["bytes"] ?? null) as Uint8Array | null);
    }
}
