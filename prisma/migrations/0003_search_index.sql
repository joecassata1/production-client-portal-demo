-- Instant search. Hand-written: Prisma doesn't model
-- virtual tables or triggers, so this table isn't in schema.prisma.
--
-- One FTS5 table indexes events, the day's itinerary, playlist songs,
-- messages, and vendors. Triggers keep it in sync on every write, whatever
-- code path made the write (services, planning actions, the demo reset).
--
-- Each index row's rowid is derived from its source row's rowid, offset by
-- kind, so an update or delete removes exactly its own entries by key
-- instead of scanning the index:
--   event 1e12 + rowid · itinerary 2e12 + rowid · song 3e12 + rowid ·
--   message 4e12 + rowid · vendor 5e12 + rowid*8 + slot (0..4, one per vendor role)
--
-- Event labels mirror DEFAULT_EVENT_ANNOUNCEMENTS in
-- app/portal/(app)/planning/_constants.ts; test/services/search.test.ts fails
-- if they drift apart.

CREATE VIRTUAL TABLE "SearchIndex" USING fts5(
    "kind" UNINDEXED,
    "refId" UNINDEXED,
    "projectId" UNINDEXED,
    "title",
    "body",
    tokenize = 'unicode61 remove_diacritics 2',
    prefix = '2 3 4'
);

-- ---------- events (EventAnnouncement) ----------

CREATE TRIGGER "SearchIndex_event_insert" AFTER INSERT ON "EventAnnouncement" BEGIN
    INSERT INTO "SearchIndex" (rowid, "kind", "refId", "projectId", "title", "body")
    VALUES (
        1000000000000 + NEW.rowid, 'event', NEW."id", NEW."projectId",
        COALESCE(NULLIF(TRIM(NEW."customTitle"), ''), CASE NEW."eventKey"
            WHEN 'FIRST_DANCE' THEN 'Bride and Groom First Dance'
            WHEN 'MOTHER_SON' THEN 'Mother/Son First Dance'
            WHEN 'FATHER_DAUGHTER' THEN 'Father/Daughter First Dance'
            WHEN 'CAKE' THEN 'Cake Cutting'
            WHEN 'BOUQUET' THEN 'Bouquet Toss'
            WHEN 'GARTER' THEN 'Garter Toss'
            ELSE 'Event' END),
        COALESCE(NEW."peopleInvolved", '') || ' ' || COALESCE(NEW."songName", '') || ' ' ||
        COALESCE(NEW."songArtist", '') || ' ' || COALESCE(NEW."notes", '')
    );
END;

CREATE TRIGGER "SearchIndex_event_update" AFTER UPDATE ON "EventAnnouncement" BEGIN
    DELETE FROM "SearchIndex" WHERE rowid = 1000000000000 + OLD.rowid;
    INSERT INTO "SearchIndex" (rowid, "kind", "refId", "projectId", "title", "body")
    VALUES (
        1000000000000 + NEW.rowid, 'event', NEW."id", NEW."projectId",
        COALESCE(NULLIF(TRIM(NEW."customTitle"), ''), CASE NEW."eventKey"
            WHEN 'FIRST_DANCE' THEN 'Bride and Groom First Dance'
            WHEN 'MOTHER_SON' THEN 'Mother/Son First Dance'
            WHEN 'FATHER_DAUGHTER' THEN 'Father/Daughter First Dance'
            WHEN 'CAKE' THEN 'Cake Cutting'
            WHEN 'BOUQUET' THEN 'Bouquet Toss'
            WHEN 'GARTER' THEN 'Garter Toss'
            ELSE 'Event' END),
        COALESCE(NEW."peopleInvolved", '') || ' ' || COALESCE(NEW."songName", '') || ' ' ||
        COALESCE(NEW."songArtist", '') || ' ' || COALESCE(NEW."notes", '')
    );
END;

CREATE TRIGGER "SearchIndex_event_delete" AFTER DELETE ON "EventAnnouncement" BEGIN
    DELETE FROM "SearchIndex" WHERE rowid = 1000000000000 + OLD.rowid;
END;

-- ---------- the day's itinerary (ItineraryItem, only slots with an event) ----------

CREATE TRIGGER "SearchIndex_itinerary_insert" AFTER INSERT ON "ItineraryItem" BEGIN
    INSERT INTO "SearchIndex" (rowid, "kind", "refId", "projectId", "title", "body")
    SELECT 2000000000000 + NEW.rowid, 'itinerary', NEW."id", NEW."projectId", NEW."event",
           NEW."time" || ' ' || COALESCE(NEW."notes", '')
    WHERE TRIM(COALESCE(NEW."event", '')) <> '';
END;

CREATE TRIGGER "SearchIndex_itinerary_update" AFTER UPDATE ON "ItineraryItem" BEGIN
    DELETE FROM "SearchIndex" WHERE rowid = 2000000000000 + OLD.rowid;
    INSERT INTO "SearchIndex" (rowid, "kind", "refId", "projectId", "title", "body")
    SELECT 2000000000000 + NEW.rowid, 'itinerary', NEW."id", NEW."projectId", NEW."event",
           NEW."time" || ' ' || COALESCE(NEW."notes", '')
    WHERE TRIM(COALESCE(NEW."event", '')) <> '';
END;

CREATE TRIGGER "SearchIndex_itinerary_delete" AFTER DELETE ON "ItineraryItem" BEGIN
    DELETE FROM "SearchIndex" WHERE rowid = 2000000000000 + OLD.rowid;
END;

-- ---------- playlist songs (PlaylistSong) ----------

CREATE TRIGGER "SearchIndex_song_insert" AFTER INSERT ON "PlaylistSong" BEGIN
    INSERT INTO "SearchIndex" (rowid, "kind", "refId", "projectId", "title", "body")
    VALUES (
        3000000000000 + NEW.rowid, 'song', NEW."id", NEW."projectId", NEW."songName",
        COALESCE(NEW."songArtist", '') || ' ' || CASE NEW."listType"
            WHEN 'COCKTAIL_DINNER' THEN 'Cocktail / Dinner Playlist'
            WHEN 'RECEPTION_PLAYLIST' THEN 'Reception Playlist'
            WHEN 'DO_NOT_PLAY' THEN 'Do NOT Play'
            ELSE '' END || ' ' || COALESCE(NEW."notes", '')
    );
END;

CREATE TRIGGER "SearchIndex_song_update" AFTER UPDATE ON "PlaylistSong" BEGIN
    DELETE FROM "SearchIndex" WHERE rowid = 3000000000000 + OLD.rowid;
    INSERT INTO "SearchIndex" (rowid, "kind", "refId", "projectId", "title", "body")
    VALUES (
        3000000000000 + NEW.rowid, 'song', NEW."id", NEW."projectId", NEW."songName",
        COALESCE(NEW."songArtist", '') || ' ' || CASE NEW."listType"
            WHEN 'COCKTAIL_DINNER' THEN 'Cocktail / Dinner Playlist'
            WHEN 'RECEPTION_PLAYLIST' THEN 'Reception Playlist'
            WHEN 'DO_NOT_PLAY' THEN 'Do NOT Play'
            ELSE '' END || ' ' || COALESCE(NEW."notes", '')
    );
END;

CREATE TRIGGER "SearchIndex_song_delete" AFTER DELETE ON "PlaylistSong" BEGIN
    DELETE FROM "SearchIndex" WHERE rowid = 3000000000000 + OLD.rowid;
END;

-- ---------- messages (Message; never edited, so no update trigger) ----------

CREATE TRIGGER "SearchIndex_message_insert" AFTER INSERT ON "Message" BEGIN
    INSERT INTO "SearchIndex" (rowid, "kind", "refId", "projectId", "title", "body")
    VALUES (4000000000000 + NEW.rowid, 'message', NEW."id", NEW."projectId", '', NEW."body");
END;

CREATE TRIGGER "SearchIndex_message_delete" AFTER DELETE ON "Message" BEGIN
    DELETE FROM "SearchIndex" WHERE rowid = 4000000000000 + OLD.rowid;
END;

-- ---------- vendors (fields on WeddingDetails; one index row per role that's filled in) ----------

CREATE TRIGGER "SearchIndex_vendor_insert" AFTER INSERT ON "WeddingDetails" BEGIN
    INSERT INTO "SearchIndex" (rowid, "kind", "refId", "projectId", "title", "body")
    SELECT 5000000000000 + NEW.rowid * 8 + slot, 'vendor', NEW."id", NEW."projectId", role, name || ' ' || contact
    FROM (
        SELECT 0 AS slot, 'Photographer' AS role, NEW."photographerName" AS name, COALESCE(NEW."photographerEmail", '') AS contact
        UNION ALL SELECT 1, 'Videographer', NEW."videographerName", COALESCE(NEW."videographerEmail", '')
        UNION ALL SELECT 2, 'Venue manager', NEW."venueManagerName", COALESCE(NEW."venueManagerPhone", '') || ' ' || COALESCE(NEW."venueManagerEmail", '')
        UNION ALL SELECT 3, 'Reception venue', NEW."receptionVenueName", COALESCE(NEW."receptionVenueAddress", '')
        UNION ALL SELECT 4, 'Ceremony venue', NEW."ceremonyVenueName", COALESCE(NEW."ceremonyVenueAddress", '')
    )
    WHERE TRIM(COALESCE(name, '')) <> '';
END;

CREATE TRIGGER "SearchIndex_vendor_update" AFTER UPDATE ON "WeddingDetails" BEGIN
    DELETE FROM "SearchIndex" WHERE rowid BETWEEN 5000000000000 + OLD.rowid * 8 AND 5000000000000 + OLD.rowid * 8 + 7;
    INSERT INTO "SearchIndex" (rowid, "kind", "refId", "projectId", "title", "body")
    SELECT 5000000000000 + NEW.rowid * 8 + slot, 'vendor', NEW."id", NEW."projectId", role, name || ' ' || contact
    FROM (
        SELECT 0 AS slot, 'Photographer' AS role, NEW."photographerName" AS name, COALESCE(NEW."photographerEmail", '') AS contact
        UNION ALL SELECT 1, 'Videographer', NEW."videographerName", COALESCE(NEW."videographerEmail", '')
        UNION ALL SELECT 2, 'Venue manager', NEW."venueManagerName", COALESCE(NEW."venueManagerPhone", '') || ' ' || COALESCE(NEW."venueManagerEmail", '')
        UNION ALL SELECT 3, 'Reception venue', NEW."receptionVenueName", COALESCE(NEW."receptionVenueAddress", '')
        UNION ALL SELECT 4, 'Ceremony venue', NEW."ceremonyVenueName", COALESCE(NEW."ceremonyVenueAddress", '')
    )
    WHERE TRIM(COALESCE(name, '')) <> '';
END;

CREATE TRIGGER "SearchIndex_vendor_delete" AFTER DELETE ON "WeddingDetails" BEGIN
    DELETE FROM "SearchIndex" WHERE rowid BETWEEN 5000000000000 + OLD.rowid * 8 AND 5000000000000 + OLD.rowid * 8 + 7;
END;

-- ---------- backfill what already exists ----------

INSERT INTO "SearchIndex" (rowid, "kind", "refId", "projectId", "title", "body")
SELECT 1000000000000 + rowid, 'event', "id", "projectId",
    COALESCE(NULLIF(TRIM("customTitle"), ''), CASE "eventKey"
        WHEN 'FIRST_DANCE' THEN 'Bride and Groom First Dance'
        WHEN 'MOTHER_SON' THEN 'Mother/Son First Dance'
        WHEN 'FATHER_DAUGHTER' THEN 'Father/Daughter First Dance'
        WHEN 'CAKE' THEN 'Cake Cutting'
        WHEN 'BOUQUET' THEN 'Bouquet Toss'
        WHEN 'GARTER' THEN 'Garter Toss'
        ELSE 'Event' END),
    COALESCE("peopleInvolved", '') || ' ' || COALESCE("songName", '') || ' ' || COALESCE("songArtist", '') || ' ' || COALESCE("notes", '')
FROM "EventAnnouncement";

INSERT INTO "SearchIndex" (rowid, "kind", "refId", "projectId", "title", "body")
SELECT 2000000000000 + rowid, 'itinerary', "id", "projectId", "event", "time" || ' ' || COALESCE("notes", '')
FROM "ItineraryItem" WHERE TRIM(COALESCE("event", '')) <> '';

INSERT INTO "SearchIndex" (rowid, "kind", "refId", "projectId", "title", "body")
SELECT 3000000000000 + rowid, 'song', "id", "projectId", "songName",
    COALESCE("songArtist", '') || ' ' || CASE "listType"
        WHEN 'COCKTAIL_DINNER' THEN 'Cocktail / Dinner Playlist'
        WHEN 'RECEPTION_PLAYLIST' THEN 'Reception Playlist'
        WHEN 'DO_NOT_PLAY' THEN 'Do NOT Play'
        ELSE '' END || ' ' || COALESCE("notes", '')
FROM "PlaylistSong";

INSERT INTO "SearchIndex" (rowid, "kind", "refId", "projectId", "title", "body")
SELECT 4000000000000 + rowid, 'message', "id", "projectId", '', "body" FROM "Message";

INSERT INTO "SearchIndex" (rowid, "kind", "refId", "projectId", "title", "body")
SELECT 5000000000000 + v.rid * 8 + v.slot, 'vendor', v.id, v.projectId, v.role, v.name || ' ' || v.contact
FROM (
    SELECT rowid AS rid, "id" AS id, "projectId" AS projectId, 0 AS slot, 'Photographer' AS role, "photographerName" AS name, COALESCE("photographerEmail", '') AS contact FROM "WeddingDetails"
    UNION ALL SELECT rowid, "id", "projectId", 1, 'Videographer', "videographerName", COALESCE("videographerEmail", '') FROM "WeddingDetails"
    UNION ALL SELECT rowid, "id", "projectId", 2, 'Venue manager', "venueManagerName", COALESCE("venueManagerPhone", '') || ' ' || COALESCE("venueManagerEmail", '') FROM "WeddingDetails"
    UNION ALL SELECT rowid, "id", "projectId", 3, 'Reception venue', "receptionVenueName", COALESCE("receptionVenueAddress", '') FROM "WeddingDetails"
    UNION ALL SELECT rowid, "id", "projectId", 4, 'Ceremony venue', "ceremonyVenueName", COALESCE("ceremonyVenueAddress", '') FROM "WeddingDetails"
) AS v
WHERE TRIM(COALESCE(v.name, '')) <> '';
