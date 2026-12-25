import { backup, DatabaseSync } from "node:sqlite";

import { openDatabase } from "./sqlite-store.ts";

// Looks at the scores and removes them by hand:
//   node src/admin.ts list <game> [season]
//   node src/admin.ts delete-run <run id>
//   node src/admin.ts delete-player <player id>
//   node src/admin.ts restore <backup file>     (stop the service first)

const [command, ...args] = process.argv.slice(2);
const path = process.env["TOPTEN_DB"] ?? "data/topten.sqlite";
const db = openDatabase(path);
const [subject] = args;

if (command === "list" && subject)
{
    const season = Number(args[1] ?? 1);
    const rows = db.prepare("SELECT name, score, kills, seconds, at, run, player, version, length(bytes) AS size FROM scores LEFT JOIN recordings USING (run) WHERE game = ? AND season = ? ORDER BY score DESC, at LIMIT 100").all(subject, season);
    for (const row of rows)
    {
        console.log([row["name"], String(row["score"]).padStart(7), `${String(row["kills"])} kills`, `${String(row["seconds"])} s`, new Date(Number(row["at"])).toISOString(), `run ${String(row["run"])}`, `player ${String(row["player"])}`, ...(row["version"] === null ? [] : [`recording ${String(row["version"])}, ${String(row["size"])} bytes`])].join("  "));
    }
    console.log(`${rows.length} runs, ${rows.filter(row => row["version"] !== null).length} with a recording`);
}
else if ((command === "delete-run" || command === "delete-player") && subject)
{
    const { changes } = db.prepare(`DELETE FROM scores WHERE ${command === "delete-run" ? "run" : "player"} = ?`).run(subject);
    console.log(`Deleted ${String(changes)} runs.`);
}
else if (command === "restore" && subject)
{
    const source = new DatabaseSync(subject, { readOnly: true });
    const count = Number(source.prepare("SELECT COUNT(*) AS count FROM scores").get()?.["count"]);
    await backup(source, path);
    source.close();
    console.log(`Restored ${count} runs from ${subject}.`);
}
else
{
    console.error("Usage: admin.ts list <game> [season] | delete-run <run id> | delete-player <player id> | restore <backup file>");
    process.exitCode = 1;
}
db.close();
