/** A run as the service handed it out: proof of when it started, and for which board. */
export interface Run {
    id: string;
    game: string;
    season: number;
    /** When it started, in milliseconds since 1970. */
    started: number;
}

const encoder = new TextEncoder();
const algorithm = { name: "HMAC", hash: "SHA-256" };

const toBase64Url = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
const fromBase64Url = (text: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), char => char.charCodeAt(0));

// Node and Workers name the key type differently, so it is left to be inferred.
const importKey = (secret: string) => crypto.subtle.importKey("raw", encoder.encode(secret), algorithm, false, ["sign", "verify"]);

/** Signs a run, so it can come back from the game unchanged without being stored here. */
export async function signRun(run: Run, secret: string): Promise<string>
{
    const payload = toBase64Url(encoder.encode(JSON.stringify(run)));
    const signature = await crypto.subtle.sign("HMAC", await importKey(secret), encoder.encode(payload));
    return `${payload}.${toBase64Url(new Uint8Array(signature))}`;
}

/** The run in a token, or null if we didn't sign it. */
export async function readRun(token: string, secret: string): Promise<Run | null>
{
    const [payload, signature, ...rest] = token.split(".");
    if (!payload || !signature || rest.length > 0) {return null;}
    try
    {
        const valid = await crypto.subtle.verify("HMAC", await importKey(secret), fromBase64Url(signature), encoder.encode(payload));
        return valid ? JSON.parse(new TextDecoder().decode(fromBase64Url(payload))) as Run : null;
    }
    catch
    {
        // Not base64.
        return null;
    }
}
