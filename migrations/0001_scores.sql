-- One row per accepted run. A run id counts once, so a token can't be spent twice.
CREATE TABLE scores (
    run TEXT PRIMARY KEY,
    game TEXT NOT NULL,
    season INTEGER NOT NULL,
    player TEXT NOT NULL,
    name TEXT NOT NULL,
    score INTEGER NOT NULL,
    kills INTEGER NOT NULL,
    seconds INTEGER NOT NULL,
    -- When it was accepted, in milliseconds since 1970.
    at INTEGER NOT NULL
) STRICT;

CREATE INDEX scores_by_player ON scores (game, season, player, score DESC, at, run);
