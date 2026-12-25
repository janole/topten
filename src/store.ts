/** How many places a board has. Only the runs on it keep their recording. */
export const boardSize = 10;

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
    run: string;
    rank: number;
    player: string;
    name: string;
    score: number;
    at: number;
    /** The version of the run's recording, or null without one. */
    version: string | null;
}

/** A run's recording: bytes only the game understands, and the version of the game that can play them. */
export interface Recording {
    run: string;
    game: string;
    season: number;
    version: string;
    bytes: Uint8Array;
}

/** Where the scores are kept. Asynchronous, because D1 is. */
export interface Store {
    /** Adds a run, and drops the recordings of runs it pushes off the board. "repeated" is the same run sent again, "taken" another run under a used id; neither adds anything. */
    add(score: Score): Promise<"added" | "repeated" | "taken">;
    /** The best run of each of the top players, best first; equal scores go to the earlier one. */
    top(game: string, season: number, count: number): Promise<Standing[]>;
    /** Where a player stands, or null without a score. */
    standing(game: string, season: number, player: string): Promise<Standing | null>;
    /** Keeps the recording of a run on the board. "repeated" is the same recording sent again, "taken" another one for the same run, "off_board" a run that isn't on the board; none of them keeps anything. */
    keepRecording(recording: Recording): Promise<"kept" | "repeated" | "taken" | "off_board">;
    /** The bytes of a run's recording, or null without one. */
    recording(run: string): Promise<Uint8Array | null>;
}

// Each player's best run on a board, ranked. Takes the game and the season.
const ranked = `WITH best AS (
    SELECT *, ROW_NUMBER() OVER (PARTITION BY player ORDER BY score DESC, at, run) AS nth
    FROM scores WHERE game = ? AND season = ?
), ranked AS (
    SELECT run, player, name, score, at, ROW_NUMBER() OVER (ORDER BY score DESC, at, run) AS rank
    FROM best WHERE nth = 1
)`;
const standings = `${ranked} SELECT rank, run, player, name, score, at, version FROM ranked LEFT JOIN recordings USING (run)`;

/** The queries, shared by every SQLite the service runs on. */
export const queries = {
    add: "INSERT INTO scores (run, game, season, player, name, score, kills, seconds, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (run) DO NOTHING",
    byRun: "SELECT * FROM scores WHERE run = ?",
    top: `${standings} ORDER BY rank LIMIT ?`,
    standing: `${standings} WHERE player = ?`,
    // Takes the board, the version, the bytes and the run.
    keepRecording: `${ranked} INSERT INTO recordings (run, version, bytes) SELECT run, ?, ? FROM ranked WHERE run = ? AND rank <= ${boardSize} ON CONFLICT (run) DO NOTHING`,
    isSameRecording: "SELECT version = ? AND bytes = ? AS same FROM recordings WHERE run = ?",
    // Takes the board twice.
    dropRecordings: `${ranked} DELETE FROM recordings WHERE run IN (SELECT run FROM scores WHERE game = ? AND season = ?) AND run NOT IN (SELECT run FROM ranked WHERE rank <= ${boardSize})`,
    recording: "SELECT bytes FROM recordings WHERE run = ?",
} as const;

/** Whether two requests describe the same run; the time they arrived doesn't matter. */
export function isSameRun(a: Score, b: Score): boolean
{
    return a.run === b.run && a.player === b.player && a.name === b.name && a.score === b.score && a.kills === b.kills && a.seconds === b.seconds;
}
