/**
 * Esquema do arquivo de universo (.mcosmos, SQLite).
 * Migrações só crescem: nunca edite uma já publicada, acrescente outra.
 */
export const MIGRATIONS: { version: number; sql: string }[] = [
  {
    version: 1,
    sql: `
      CREATE TABLE universe (
        id              TEXT PRIMARY KEY,
        name            TEXT NOT NULL,
        seed            TEXT NOT NULL,
        engine_version  TEXT NOT NULL,
        kind            TEXT NOT NULL CHECK (kind IN ('canonical','laboratory')),
        created_at_real INTEGER NOT NULL,
        -- Última hora real em que o universo estava rodando (base da progressão offline).
        last_seen_real  INTEGER NOT NULL,
        -- Velocidade de ausência: ticks por segundo real com o programa fechado = absence_speed × 1.
        absence_speed   REAL NOT NULL DEFAULT 1
      );

      -- Diário: fonte da verdade histórica, só acrescenta.
      CREATE TABLE events (
        seq       INTEGER PRIMARY KEY,
        tick      INTEGER NOT NULL,
        type      TEXT NOT NULL,
        actor     TEXT NOT NULL,
        relevance REAL NOT NULL,
        summary   TEXT NOT NULL,
        data      TEXT NOT NULL,
        causes    TEXT NOT NULL
      );
      CREATE INDEX events_tick ON events (tick);
      CREATE INDEX events_relevance ON events (relevance, seq);

      CREATE TABLE snapshots (
        id             INTEGER PRIMARY KEY AUTOINCREMENT,
        tick           INTEGER NOT NULL,
        created_real   INTEGER NOT NULL,
        reason         TEXT NOT NULL,
        state          TEXT NOT NULL
      );
      CREATE INDEX snapshots_tick ON snapshots (tick);
    `
  }
]
