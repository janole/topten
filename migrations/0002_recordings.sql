-- The recording of a run, as the game sent it. Only runs on the board keep theirs, and it goes when the score goes.
CREATE TABLE recordings (
    run TEXT PRIMARY KEY REFERENCES scores (run) ON DELETE CASCADE,
    version TEXT NOT NULL,
    bytes BLOB NOT NULL
) STRICT;
