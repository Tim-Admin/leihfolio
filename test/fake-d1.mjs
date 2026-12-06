// Nachbau der D1-Schnittstelle von Cloudflare mit SQLite aus Node, damit der Abgleich ohne Internet testbar ist
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';

export function fakeD1() {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'));
  const liest = sql => /^\s*SELECT|RETURNING/is.test(sql);
  const aus = (sql, werte) => {
    const s = db.prepare(sql);
    return liest(sql) ? { results: s.all(...werte), meta: {} } : { results: [], meta: { changes: Number(s.run(...werte).changes) } };
  };
  const anweisung = (sql, werte = []) => ({
    sql, werte,
    bind: (...w) => anweisung(sql, w),
    first: async () => db.prepare(sql).get(...werte) ?? null,
    all: async () => aus(sql, werte),
    run: async () => aus(sql, werte),
  });
  return {
    prepare: sql => anweisung(sql),
    async batch(liste) {
      db.exec('BEGIN');
      try {
        const ergebnis = liste.map(a => aus(a.sql, a.werte));
        db.exec('COMMIT');
        return ergebnis;
      } catch (f) {
        db.exec('ROLLBACK');
        throw f;
      }
    },
    roh: db,
  };
}
