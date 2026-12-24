import { existsSync, readdirSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { backup } from "node:sqlite";

const pattern = /^topten-\d{4}-\d{2}-\d{2}\.sqlite$/;
const hour = 60 * 60 * 1000;

/** Writes the day's backup into a folder unless it's there, and drops all but the newest `keep`. */
export async function backUp(db: DatabaseSync, folder: string, now = new Date(), keep = 14): Promise<void>
{
    const file = join(folder, `topten-${now.toISOString().slice(0, 10)}.sqlite`);
    if (existsSync(file)) {return;}
    // Written aside first, so a half-written file never passes for a backup.
    const unfinished = file + ".part";
    await backup(db, unfinished);
    renameSync(unfinished, file);
    for (const old of readdirSync(folder).filter(name => pattern.test(name)).sort().slice(0, -keep)) {rmSync(join(folder, old));}
}

/** Backs up now and then daily; it looks every hour, so a restart or a failure only delays a backup. */
export function scheduleBackups(db: DatabaseSync, folder: string): void
{
    const run = (): void => { backUp(db, folder).catch((error: unknown) => { console.error("Backup failed:", error); }); };
    run();
    setInterval(run, hour).unref();
}
