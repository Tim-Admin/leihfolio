// Verschlüsselter Speicher für den Abgleich (Cloudflare Pages Function mit D1-Datenbank „DB“).
// Der Server sieht nur unlesbare Daten: Gruppe, unkenntliche Kennung, Änderungszeit, ob unveränderlich.

const GRENZE = {
  anfrage: 1_000_000, // Zeichen je Anfrage
  eintrag: 300_000, // Zeichen je Eintrag
  gruppe: 20_000_000, // Zeichen je Gruppe
  gruppen: 20_000, // Gruppen insgesamt
  leerlauf: 365 * 864e5, // danach wird eine unbenutzte Gruppe gelöscht
  kopplung: 15 * 60e3, // so lange gilt ein Code
};
// Erstes Gerät ohne Buchstaben, jedes weitere bekommt den nächsten. Höchstens 20 Geräte je Gruppe.
export const BUCHSTABEN = 'BCDEFGHJKLMNPQRSTUVW';

const antwort = (status, inhalt) => new Response(JSON.stringify(inhalt), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
});
const fehler = (status, text) => antwort(status, { fehler: text });

const b64 = n => new RegExp(`^[A-Za-z0-9_-]{${n}}$`);
const IST = { gruppe: b64(22), zugang: b64(43), ablage: b64(43), kennung: b64(32), daten: /^[A-Za-z0-9_-]+$/ };

async function hash(text) {
  const b = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  return [...b].map(x => x.toString(16).padStart(2, '0')).join('');
}

async function aufraeumen(db, jetzt) {
  const alt = jetzt - GRENZE.leerlauf;
  await db.batch([
    db.prepare('DELETE FROM eintraege WHERE gruppe IN (SELECT id FROM gruppen WHERE benutzt < ? LIMIT 100)').bind(alt),
    db.prepare('DELETE FROM kopplungen WHERE gruppe IN (SELECT id FROM gruppen WHERE benutzt < ? LIMIT 100)').bind(alt),
    db.prepare('DELETE FROM gruppen WHERE id IN (SELECT id FROM gruppen WHERE benutzt < ? LIMIT 100)').bind(alt),
    db.prepare('DELETE FROM kopplungen WHERE ablauf < ?').bind(jetzt),
  ]);
}

// Gibt die Gruppe zurück, wenn der Zugang stimmt
async function pruefe(db, a) {
  if (!IST.gruppe.test(a.gruppe ?? '') || !IST.zugang.test(a.zugang ?? '')) return null;
  const g = await db.prepare('SELECT id, zugang, version, benutzt FROM gruppen WHERE id = ?').bind(a.gruppe).first();
  return g && g.zugang === await hash(a.zugang) ? g : null;
}

const aktionen = {
  async anlegen(db, a, jetzt) {
    if (!IST.gruppe.test(a.gruppe ?? '') || !IST.zugang.test(a.zugang ?? '')) return fehler(400, 'Ungültige Anfrage.');
    await aufraeumen(db, jetzt);
    const { anzahl } = await db.prepare('SELECT COUNT(*) AS anzahl FROM gruppen').first();
    if (anzahl >= GRENZE.gruppen) return fehler(503, 'Der Abgleich ist gerade voll. Bitte später nochmal versuchen.');
    // Hatte dieses Gerät schon einen Buchstaben, bekommen weitere Geräte die folgenden
    const naechster = a.buchstabe ? BUCHSTABEN.indexOf(a.buchstabe) + 1 : 0;
    const r = await db.prepare('INSERT INTO gruppen (id, zugang, erstellt, benutzt, version, naechster) VALUES (?, ?, ?, ?, 0, ?) ON CONFLICT (id) DO NOTHING')
      .bind(a.gruppe, await hash(a.zugang), jetzt, jetzt, naechster).run();
    return r.meta.changes ? antwort(200, { ok: true }) : fehler(409, 'Diese Gruppe gibt es schon.');
  },

  async anbieten(db, a, jetzt) {
    if (!await pruefe(db, a)) return fehler(403, 'Kein Zugang zu dieser Gruppe.');
    if (!IST.ablage.test(a.ablage ?? '') || !IST.daten.test(a.d ?? '') || a.d.length > 1000) return fehler(400, 'Ungültige Anfrage.');
    await db.prepare('INSERT OR REPLACE INTO kopplungen (id, gruppe, d, ablauf) VALUES (?, ?, ?, ?)')
      .bind(a.ablage, a.gruppe, a.d, jetzt + GRENZE.kopplung).run();
    return antwort(200, { ok: true });
  },

  async koppeln(db, a, jetzt) {
    if (!IST.ablage.test(a.ablage ?? '')) return fehler(400, 'Ungültige Anfrage.');
    // Löschen und Lesen in einem Schritt: Ein Code funktioniert nur einmal
    const k = await db.prepare('DELETE FROM kopplungen WHERE id = ? AND ablauf >= ? RETURNING gruppe, d').bind(a.ablage, jetzt).first();
    if (!k) return fehler(404, 'Der Code stimmt nicht oder ist abgelaufen. Lass dir auf dem anderen Gerät einen neuen anzeigen.');
    const g = await db.prepare(`UPDATE gruppen SET naechster = naechster + 1, benutzt = ? WHERE id = ? AND naechster < ${BUCHSTABEN.length} RETURNING naechster`)
      .bind(jetzt, k.gruppe).first();
    if (!g) return fehler(409, `Es sind schon ${BUCHSTABEN.length} Geräte gekoppelt.`);
    return antwort(200, { d: k.d, buchstabe: BUCHSTABEN[g.naechster - 1] });
  },

  async abgleich(db, a, jetzt) {
    const g = await pruefe(db, a);
    if (!g) return fehler(403, 'Kein Zugang zu dieser Gruppe. Vielleicht wurde der Abgleich auf einem anderen Gerät gelöscht.');
    const seit = Number.isSafeInteger(a.seit) && a.seit >= 0 ? a.seit : 0;
    const eintraege = Array.isArray(a.eintraege) ? a.eintraege : [];
    const gut = e => e && IST.kennung.test(e.k ?? '') && typeof e.g === 'number' && Number.isFinite(e.g) && (e.u === 0 || e.u === 1)
      && typeof e.d === 'string' && IST.daten.test(e.d) && e.d.length <= GRENZE.eintrag;
    if (!eintraege.every(gut)) return fehler(400, 'Ungültige Anfrage.');

    let stand = g.version;
    if (eintraege.length) {
      const neu = eintraege.reduce((s, e) => s + e.d.length, 0);
      const { belegt } = await db.prepare('SELECT COALESCE(SUM(LENGTH(d)), 0) AS belegt FROM eintraege WHERE gruppe = ?').bind(g.id).first();
      if (belegt + neu > GRENZE.gruppe) return fehler(507, 'Der Speicher für den Abgleich ist voll (20 MB).');
      // Alles in einem Rutsch: neue Versionsnummer, dann nur Neueres übernehmen, Unveränderliches nie überschreiben
      const version = '(SELECT version FROM gruppen WHERE id = ?1)';
      const ergebnis = await db.batch([
        db.prepare('UPDATE gruppen SET version = version + 1, benutzt = ?2 WHERE id = ?1').bind(g.id, jetzt),
        ...eintraege.map(e => db.prepare(`INSERT INTO eintraege (gruppe, k, g, u, d, v) VALUES (?1, ?2, ?3, ?4, ?5, ${version})
          ON CONFLICT (gruppe, k) DO UPDATE SET g = excluded.g, u = excluded.u, d = excluded.d, v = excluded.v
          WHERE eintraege.u = 0 AND excluded.g > eintraege.g`).bind(g.id, e.k, e.g, e.u, e.d)),
        db.prepare('SELECT version FROM gruppen WHERE id = ?1').bind(g.id),
      ]);
      stand = ergebnis.at(-1).results[0].version;
    } else if (jetzt - g.benutzt > 864e5) {
      await db.prepare('UPDATE gruppen SET benutzt = ? WHERE id = ?').bind(jetzt, g.id).run();
    }
    // Was dieses Gerät gerade selbst geschickt hat (Version = stand), braucht es nicht zurück
    const { results } = await db.prepare(`SELECT k, d FROM eintraege WHERE gruppe = ? AND v > ? AND v ${eintraege.length ? '<' : '<='} ?`)
      .bind(g.id, seit, stand).all();
    return antwort(200, { eintraege: results, stand });
  },

  async loeschen(db, a) {
    const g = await pruefe(db, a);
    if (!g) return fehler(403, 'Kein Zugang zu dieser Gruppe.');
    await db.batch([
      db.prepare('DELETE FROM eintraege WHERE gruppe = ?').bind(g.id),
      db.prepare('DELETE FROM kopplungen WHERE gruppe = ?').bind(g.id),
      db.prepare('DELETE FROM gruppen WHERE id = ?').bind(g.id),
    ]);
    return antwort(200, { ok: true });
  },
};

export async function onRequest({ request, env }) {
  if (request.method !== 'POST') return fehler(405, 'Nur POST.');
  if (!(request.headers.get('Content-Type') ?? '').startsWith('application/json')) return fehler(415, 'Nur JSON.');
  const text = await request.text();
  if (text.length > GRENZE.anfrage) return fehler(413, 'Zu viel auf einmal.');
  let a;
  try { a = JSON.parse(text); } catch { return fehler(400, 'Ungültige Anfrage.'); }
  const tat = Object.hasOwn(aktionen, a?.aktion) && aktionen[a.aktion];
  if (!tat) return fehler(400, 'Unbekannte Aktion.');
  try {
    return await tat(env.DB, a, Date.now());
  } catch (f) {
    console.error(f);
    return fehler(500, 'Beim Abgleich ging etwas schief. Bitte später nochmal versuchen.');
  }
}
