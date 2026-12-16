-- The environment stamp. The table only: the row is written by hand, once per
-- database (README, Run it locally), so a migration can never mark a database
-- as safe to wipe.
CREATE TABLE "Meta" (
    "key" TEXT NOT NULL PRIMARY KEY,
    "value" TEXT NOT NULL
);
