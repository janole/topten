import { openDatabase } from "./sqlite-store.ts";

// Looks at the scores and removes them by hand:
//   node src/admin.ts list <game> [season]
//   node src/admin.ts delete-run <run id>
//   node src/admin.ts delete-player <player id>

const [command, ...args] = process.argv.slice(2);
const db = openDatabase(process.env["TOPTEN_DB"] ?? "data/topten.sqlite");
const [subject] = args;

if (command === "list" && subject)
{
    const season = Number(args[1] ?? 1);
    const rows = db.prepare("SELECT name, score, kills, seconds, at, run, player FROM scores WHERE game = ? AND season = ? ORDER BY score DESC, at LIMIT 100").all(subject, season);
    for (const row of rows)
    {
        console.log([row["name"], String(row["score"]).padStart(7), `${String(row["kills"])} kills`, `${String(row["seconds"])} s`, new Date(Number(row["at"])).toISOString(), `run ${String(row["run"])}`, `player ${String(row["player"])}`].join("  "));
    }
    console.log(`${rows.length} runs`);
}
else if ((command === "delete-run" || command === "delete-player") && subject)
{
    const { changes } = db.prepare(`DELETE FROM scores WHERE ${command === "delete-run" ? "run" : "player"} = ?`).run(subject);
    console.log(`Deleted ${String(changes)} runs.`);
}
else
{
    console.error("Usage: admin.ts list <game> [season] | delete-run <run id> | delete-player <player id>");
    process.exitCode = 1;
}
db.close();
