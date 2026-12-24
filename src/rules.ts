import type { Limits } from "./games.ts";

/** What a game claims about a finished run. */
export interface Claim {
    name: string;
    score: number;
    kills: number;
    seconds: number;
}

/** How long after its start a run can still be sent, in milliseconds; it may have been paused for hours. */
export const runLifetime = 24 * 60 * 60 * 1000;
// The game's clock may run this far ahead of ours, in seconds.
const clockSlack = 5;
const namePattern = /^[A-Z0-9]{3}$/;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
// Digits that read as letters.
const lookalikes: Readonly<Record<string, string>> = { 0: "O", 1: "I", 3: "E", 4: "A", 5: "S" };
const blocked = new Set(["CUM", "FAG", "FUK", "FUC", "FCK", "JAP", "KKK", "NIG", "NGR", "NSD", "SEX", "SIK", "TIT", "WOP"]);

const isCount = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

/** Whether this is a player id: a lower-case UUID the game made up. */
export function isPlayerId(value: unknown): value is string
{
    return typeof value === "string" && uuidPattern.test(value);
}

/** Whether these initials may show on a public board. */
export function isAllowedName(name: string): boolean
{
    return namePattern.test(name) && !blocked.has(name.replaceAll(/\d/g, digit => lookalikes[digit] ?? digit));
}

/** The claim in a request's body, or null if a field is missing or of the wrong kind. */
export function readClaim(body: Record<string, unknown>): Claim | null
{
    const { name, score, kills, seconds } = body;
    if (typeof name !== "string" || !isCount(score) || !isCount(kills) || !isCount(seconds)) {return null;}
    return { name, score, kills, seconds };
}

/** Whether a run that started `elapsed` milliseconds ago can have gone as claimed. */
export function isPlausible({ score, kills, seconds }: Claim, elapsed: number, limits: Limits): boolean
{
    return seconds <= elapsed / 1000 + clockSlack
        && kills <= (seconds + clockSlack) * limits.killsPerSecond
        && score <= limits.base + seconds * limits.perSecond
        && score <= limits.base + kills * limits.perKill + seconds * limits.bonusPerSecond;
}
