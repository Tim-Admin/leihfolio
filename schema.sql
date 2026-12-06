-- D1-Datenbank für den Abgleich. Einrichten: npx wrangler d1 execute leihfolio --remote --file schema.sql
CREATE TABLE IF NOT EXISTS gruppen (
  id TEXT PRIMARY KEY,          -- zufällige Gruppen-Kennung
  zugang TEXT NOT NULL,         -- SHA-256 des aus dem Schlüssel abgeleiteten Zugangs
  erstellt INTEGER NOT NULL,
  benutzt INTEGER NOT NULL,     -- nach 12 Monaten ohne Benutzung wird die Gruppe gelöscht
  version INTEGER NOT NULL DEFAULT 0,
  naechster INTEGER NOT NULL DEFAULT 0  -- Buchstabe für das nächste gekoppelte Gerät
);
CREATE INDEX IF NOT EXISTS gruppen_benutzt ON gruppen (benutzt);

CREATE TABLE IF NOT EXISTS eintraege (
  gruppe TEXT NOT NULL,
  k TEXT NOT NULL,              -- unkenntlich gemachte ID
  g REAL NOT NULL,              -- Änderungszeit
  u INTEGER NOT NULL,           -- 1 = unveränderlich (Vertrag, Rechnung)
  d TEXT NOT NULL,              -- verschlüsselter Inhalt
  v INTEGER NOT NULL,           -- Version der Gruppe beim Schreiben
  PRIMARY KEY (gruppe, k)
);
CREATE INDEX IF NOT EXISTS eintraege_version ON eintraege (gruppe, v);

CREATE TABLE IF NOT EXISTS kopplungen (
  id TEXT PRIMARY KEY,          -- aus dem Code abgeleitete Ablage-Nummer
  gruppe TEXT NOT NULL,
  d TEXT NOT NULL,              -- mit dem Code verschlüsselter Gruppenschlüssel
  ablauf INTEGER NOT NULL
);
