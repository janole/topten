/** What a believable run of a game looks like. The numbers are generous: they stop nonsense, not a good player. */
export interface Limits {
    /** Points a run may have on top of the rates below. */
    base: number;
    perSecond: number;
    perKill: number;
    /** Points a second that come from bonuses rather than kills. */
    bonusPerSecond: number;
    killsPerSecond: number;
}

/** How many characters a player's name may have. */
export interface NameLength {
    min: number;
    max: number;
}

/** The longest name any game may allow. */
export const longestName = 64;

/** The largest recording any game may allow, in bytes. D1 takes no more than 2 MB in a row. */
export const largestRecording = 1024 * 1024;

/** A game that keeps its scores here. */
export interface Game {
    /** The season being played, from 1. Raise it when old scores stop being comparable; older boards stay. */
    season: number;
    nameLength: NameLength;
    limits: Limits;
    /** The largest recording of a run it may send, in bytes; 0 for a game without recordings. */
    maxRecording: number;
}

// Starwake at its busiest scores about 120 points and 1.2 kills a second; clearing a stage takes
// two minutes and more, and adds up to 11,500 points with its boss.
const starwakeLimits: Limits = { base: 5000, perSecond: 300, perKill: 500, bonusPerSecond: 120, killsPerSecond: 5 };

// A minute of Starwake takes up to 7 KB compressed, so this holds about two and a half hours.
const starwakeRecording = largestRecording;

/** Every game by the id it sends. `test` is for the contract tests, which may run against a live service. */
export const games: Readonly<Record<string, Game>> = {
    starwake: { season: 1, nameLength: { min: 1, max: 9 }, limits: starwakeLimits, maxRecording: starwakeRecording },
    test: { season: 2, nameLength: { min: 1, max: longestName }, limits: starwakeLimits, maxRecording: starwakeRecording },
};

/** The game with this id, if there is one. */
export function findGame(id: string): Game | undefined
{
    return Object.hasOwn(games, id) ? games[id] : undefined;
}
