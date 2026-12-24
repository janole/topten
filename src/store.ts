/** An accepted run. */
export interface Score {
    run: string;
    game: string;
    season: number;
    player: string;
    name: string;
    score: number;
    kills: number;
    seconds: number;
    /** When it was accepted, in milliseconds since 1970. */
    at: number;
}

/** A player's best run and where it stands. */
export interface Standing {
    rank: number;
    player: string;
    name: string;
    score: number;
    at: number;
}

/** Where the scores are kept. Asynchronous, because D1 is. */
export interface Store {
    /** Adds a run. "repeated" is the same run sent again, "taken" another run under a used id; neither adds anything. */
    add(score: Score): Promise<"added" | "repeated" | "taken">;
    /** The best run of each of the top players, best first; equal scores go to the earlier one. */
    top(game: string, season: number, count: number): Promise<Standing[]>;
    /** Where a player stands, or null without a score. */
    standing(game: string, season: number, player: string): Promise<Standing | null>;
}

// Each player's best run on a board, ranked. Takes the game and the season.
const ranked = `WITH best AS (
    SELECT *, ROW_NUMBER() OVER (PARTITION BY player ORDER BY score DESC, at, run) AS nth
    FROM scores WHERE game = ? AND season = ?
), ranked AS (
    SELECT player, name, score, at, ROW_NUMBER() OVER (ORDER BY score DESC, at, run) AS rank
    FROM best WHERE nth = 1
)`;

/** The queries, shared by every SQLite the service runs on. */
export const queries = {
    add: "INSERT INTO scores (run, game, season, player, name, score, kills, seconds, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (run) DO NOTHING",
    byRun: "SELECT * FROM scores WHERE run = ?",
    top: `${ranked} SELECT rank, player, name, score, at FROM ranked ORDER BY rank LIMIT ?`,
    standing: `${ranked} SELECT rank, player, name, score, at FROM ranked WHERE player = ?`,
} as const;

/** Whether two requests describe the same run; the time they arrived doesn't matter. */
export function isSameRun(a: Score, b: Score): boolean
{
    return a.run === b.run && a.player === b.player && a.name === b.name && a.score === b.score && a.kills === b.kills && a.seconds === b.seconds;
}
