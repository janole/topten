# Topten

A small, self-hosted high-score service for browser games: one container, one
SQLite file, no login for players and no secret key in the game's page. The same
code is meant to run on Cloudflare Workers with D1 as well.

"Topten" is a working name.

## How it works

1. When a run starts, the game asks for a **token**. It is signed and says when
   the run started; nothing is stored.
2. When the run ends, the game sends the token with the score and the player's
   name. Topten checks that the token is genuine and unused, and that the score is
   possible in that time.
3. The board shows each player's best run, ten at most.
4. A run on the board can have a **recording**, which the game sends after the
   score and anyone can fetch. To Topten it is only bytes with a version. It is
   deleted when its run drops off the board.

A player is a random UUID the game makes up and keeps in the browser. Treat it
like a password: whoever has it can post as that player. Topten never returns it.

This stops casual cheating. Someone who reads the code can still send a
believable score; remove it by hand (see [Admin](#admin)).

## API

| Request | Body or header | Answer |
| --- | --- | --- |
| `POST /v1/runs` | `{ game, season? }` | 201 `{ token }` |
| `POST /v1/scores` | `{ token, player, name, score, kills, seconds }` | 201 `{ you }`, or 200 for the same run sent again |
| `POST /v1/recordings?version=` | `Topten-Token: <token>`, and the recording as the body | 201 `{ recording }`, or 200 for the same recording sent again |
| `GET /v1/recordings/:id` | | the recording, as `application/octet-stream` |
| `GET /v1/boards/:game?season=` | `Topten-Player: <player>` (optional) | `{ game, season, top, you }` |
| `GET /health` | | `{ ok: true }` |

A standing (`you` and the entries of `top`) is
`{ rank, name, score, at, recording }`; `you` is the player's best run, or `null`.
Without a season the current one is used. A token lasts 24 hours.

A `recording` is `{ id, version }`, or `null` if the run has none. Send one only
when the run made the top 10; for any other run, or before the score was accepted,
the answer is `off_board`. The version is up to 16 of `a-z 0-9 . -`, and the game
decides what it means. A run has one recording, which can't be changed. Topten
stores the bytes as they are, so compress them in the game.

A name is made of A–Z and 0–9. Each game sets how long it may be, up to 64
characters. Slurs and obscenities are refused as `bad_name`.

Errors are `{ error }`: `bad_request` (400), `bad_token` and `expired` (403),
`unknown_game`, `unknown_season` and `unknown_recording` (404), `off_board` (409),
`taken` (409, the token was used for another run or recording), `too_large` (413),
`bad_name` and `implausible` (422).

## Games

`src/games.ts` lists the games with their current season, the shortest and longest
name they take (64 characters at most), the limits a run must stay within, and the
largest recording (1 MB at most, 0 for none). Raise the season when a change to the
game makes old scores unfair: the new board starts empty and the old one stays
readable. Deploy that before the game asks for the new season.

## Deployment

[docs/DEPLOY.md](docs/DEPLOY.md) covers running it behind Traefik, updates, backups
and restoring.

## Development

Needs Node 24 and pnpm.

```bash
pnpm install
cp .env.example .env   # then fill in TOPTEN_SECRET
pnpm run dev
pnpm run ok            # typecheck, lint and tests
```

`TOPTEN_URL=<address> pnpm run test` runs the contract tests against a running
service. They play a game called `test`, so real boards stay clean. The CORS test
needs `TOPTEN_TEST_ORIGIN` set to a page that service allows.

## Admin

```bash
node src/admin.ts list starwake
node src/admin.ts delete-run <run id>
node src/admin.ts delete-player <player id>
```

`TOPTEN_DB` names the database file; the default is `data/topten.sqlite`.

## License

Topten is licensed under the [Functional Source License, Version 1.1, ALv2
Future License](LICENSE) (FSL-1.1-ALv2). Each release becomes available under
Apache 2.0 two years after it is published.

Third-party software: [Hono](https://github.com/honojs/hono) and its
[Node server](https://github.com/honojs/node-server), MIT License.
