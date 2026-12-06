import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeD1 } from './fake-d1.mjs';
import { onRequest } from '../functions/api/abgleich.js';
import { gleicheAb, einschalten, codeAnbieten, codeEinloesen, gruppeLoeschen } from '../site/app/abgleich.js';
import { mische, naechsteNummer } from '../site/app/logik.js';
import * as k from '../site/app/krypto.js';

function server() {
  const env = { DB: fakeD1() };
  const roh = async (inhalt, art = 'application/json') => {
    const r = await onRequest({ env, request: new Request('https://x/api/abgleich', { method: 'POST', headers: { 'Content-Type': art }, body: JSON.stringify(inhalt) }) });
    return { status: r.status, inhalt: await r.json() };
  };
  const senden = async inhalt => {
    const r = await roh(inhalt);
    if (r.status !== 200) throw Object.assign(new Error(r.inhalt.fehler), { status: r.status });
    return r.inhalt;
  };
  return { env, roh, senden };
}

// Ein Test-Gerät: eigene Daten, eigener Abgleich-Stand
function geraet(s) {
  const g = { daten: {}, konfig: null, buchstabe: '' };
  g.speichere = e => { g.daten = mische(g.daten, { [e.id]: { ...e, geaendert: Math.max(Date.now(), (g.daten[e.id]?.geaendert ?? 0) + 1) } }); };
  g.gleicheAb = async () => {
    const erg = await gleicheAb({ konfig: g.konfig, daten: g.daten, senden: s.senden });
    g.konfig = erg.konfig;
    g.daten = mische(g.daten, erg.neu);
    return erg.neu;
  };
  return g;
}

async function zweiGeraete() {
  const s = server(), a = geraet(s), b = geraet(s);
  a.konfig = await einschalten({ senden: s.senden, buchstabe: a.buchstabe });
  const code = await codeAnbieten({ konfig: a.konfig, senden: s.senden });
  ({ konfig: b.konfig, buchstabe: b.buchstabe } = await codeEinloesen({ code, senden: s.senden }));
  return { s, a, b, code };
}

test('Verschlüsselung: hin und zurück, falscher Schlüssel und vertauschte Kennung scheitern', async () => {
  const g1 = k.neueGruppe(), g2 = k.neueGruppe();
  const s1 = await k.schluessel(g1.schluessel), s2 = await k.schluessel(g2.schluessel);
  const kenn = await k.kennung(s1, 'abc');
  assert.equal(kenn, await k.kennung(s1, 'abc'));
  assert.notEqual(kenn, await k.kennung(s2, 'abc'));
  const geheim = await k.verschluessele(s1, kenn, { id: 'abc', kunde: 'Müller' });
  assert.ok(!geheim.includes('Müller'));
  assert.deepEqual(await k.entschluessele(s1, kenn, geheim), { id: 'abc', kunde: 'Müller' });
  await assert.rejects(k.entschluessele(s2, kenn, geheim));
  await assert.rejects(k.entschluessele(s1, await k.kennung(s1, 'anders'), geheim));
});

test('Koppeln: zweites Gerät bekommt Buchstaben B, Code gilt nur einmal', async () => {
  const { s, a, b, code } = await zweiGeraete();
  assert.equal(b.buchstabe, 'B');
  assert.deepEqual([b.konfig.gruppe, b.konfig.schluessel], [a.konfig.gruppe, a.konfig.schluessel]);
  await assert.rejects(codeEinloesen({ code, senden: s.senden }), { status: 404 });
  const c = await codeEinloesen({ code: await codeAnbieten({ konfig: a.konfig, senden: s.senden }), senden: s.senden });
  assert.equal(c.buchstabe, 'C');
  await assert.rejects(codeEinloesen({ code: k.neuerCode(), senden: s.senden }), { status: 404 });
});

test('Koppeln: Gerät mit altem Buchstaben legt Gruppe an, weitere bekommen die folgenden', async () => {
  const s = server();
  const konfig = await einschalten({ senden: s.senden, buchstabe: 'D' });
  const b = await codeEinloesen({ code: await codeAnbieten({ konfig, senden: s.senden }), senden: s.senden });
  assert.equal(b.buchstabe, 'E');
});

test('Abgelaufener Code funktioniert nicht', async () => {
  const s = server(), a = geraet(s);
  a.konfig = await einschalten({ senden: s.senden });
  const code = await codeAnbieten({ konfig: a.konfig, senden: s.senden });
  s.env.DB.roh.exec('UPDATE kopplungen SET ablauf = 0');
  await assert.rejects(codeEinloesen({ code, senden: s.senden }), { status: 404 });
});

test('Abgleich zwischen zwei Geräten: neu, geändert, gelöscht, spätere Änderung gewinnt', async () => {
  const { a, b } = await zweiGeraete();
  a.speichere({ id: 'g1', typ: 'geraet', name: 'Zelt' });
  a.speichere({ id: 'einstellungen', typ: 'einstellungen', name: 'Vermieter' });
  await a.gleicheAb();
  const neu = await b.gleicheAb();
  assert.deepEqual(Object.keys(neu).sort(), ['einstellungen', 'g1']);
  assert.equal(b.daten.g1.name, 'Zelt');

  b.speichere({ ...b.daten.g1, name: 'Großes Zelt' });
  await b.gleicheAb();
  await a.gleicheAb();
  assert.equal(a.daten.g1.name, 'Großes Zelt');

  // Beide ändern offline, die spätere Änderung gewinnt auf beiden
  a.speichere({ ...a.daten.g1, name: 'von A' });
  await new Promise(r => setTimeout(r, 5));
  b.speichere({ ...b.daten.g1, name: 'von B' });
  await b.gleicheAb();
  await a.gleicheAb();
  await b.gleicheAb();
  assert.equal(a.daten.g1.name, 'von B');
  assert.equal(b.daten.g1.name, 'von B');

  a.speichere({ ...a.daten.g1, geloescht: true });
  await a.gleicheAb();
  await b.gleicheAb();
  assert.equal(b.daten.g1.geloescht, true);
});

test('Abgleich schickt nur Neues und holt nur Neues', async () => {
  const { a, b } = await zweiGeraete();
  a.speichere({ id: 'x', typ: 'geraet', name: 'X' });
  await a.gleicheAb();
  assert.deepEqual(await a.gleicheAb(), {});
  await b.gleicheAb();
  assert.deepEqual(await b.gleicheAb(), {});
  assert.equal(Object.keys(b.konfig.gesendet).length, 1);
});

test('Rechnungen: unveränderlich auf dem Server, Nummern beider Geräte kollidieren nie', async () => {
  const { s, a, b } = await zweiGeraete();
  const rechnung = (g, id) => ({ id, typ: 'rechnung', nummer: naechsteNummer(g.daten, '2026', g.buchstabe), brutto: 10, geaendert: Date.now() });
  a.daten.ra = rechnung(a, 'ra');
  b.daten.rb = rechnung(b, 'rb');
  await a.gleicheAb();
  await b.gleicheAb();
  await a.gleicheAb();
  assert.deepEqual([a.daten.ra.nummer, a.daten.rb.nummer], ['2026-001', '2026-B-001']);

  // Ein manipuliertes Gerät versucht eine fertige Rechnung zu überschreiben
  const boese = { ...a.daten.ra, brutto: 1, geaendert: Date.now() + 1e6 };
  await gleicheAb({ konfig: { ...a.konfig, gesendet: {} }, daten: { ra: boese }, senden: s.senden });
  const neu = geraet(s);
  neu.konfig = { ...a.konfig, seit: 0, gesendet: {} };
  await neu.gleicheAb();
  assert.equal(neu.daten.ra.brutto, 10);
});

test('Server sieht keine Klartexte und lässt ohne Zugang niemanden heran', async () => {
  const { s, a } = await zweiGeraete();
  a.speichere({ id: 'v1', typ: 'vermietung', kunde: 'Erika Mustermann', adresse: 'Musterweg 1' });
  await a.gleicheAb();
  const alles = JSON.stringify(s.env.DB.roh.prepare('SELECT * FROM eintraege').all()) + JSON.stringify(s.env.DB.roh.prepare('SELECT * FROM gruppen').all());
  assert.ok(!/Mustermann|Musterweg|vermietung|v1/.test(alles));
  assert.ok(!alles.includes(a.konfig.schluessel));

  const fremd = k.neueGruppe();
  const falsch = (await k.schluessel(fremd.schluessel)).zugang;
  assert.equal((await s.roh({ aktion: 'abgleich', gruppe: a.konfig.gruppe, zugang: falsch, seit: 0, eintraege: [] })).status, 403);
  assert.equal((await s.roh({ aktion: 'loeschen', gruppe: a.konfig.gruppe, zugang: falsch })).status, 403);
  assert.equal((await s.roh({ aktion: 'anbieten', gruppe: a.konfig.gruppe, zugang: falsch, ablage: 'x'.repeat(43), d: 'abc' })).status, 403);
});

test('Ungültige Anfragen werden abgelehnt', async () => {
  const { s, a } = await zweiGeraete();
  const z = (await k.schluessel(a.konfig.schluessel)).zugang;
  assert.equal((await s.roh({ aktion: 'abgleich' }, 'text/plain')).status, 415);
  assert.equal((await s.roh({ aktion: 'gibtsnicht' })).status, 400);
  assert.equal((await s.roh({ aktion: 'constructor' })).status, 400);
  assert.equal((await s.roh({ aktion: 'anlegen', gruppe: a.konfig.gruppe, zugang: z })).status, 409);
  assert.equal((await s.roh({ aktion: 'abgleich', gruppe: a.konfig.gruppe, zugang: z, eintraege: [{ k: 'kurz', g: 1, u: 0, d: 'x' }] })).status, 400);
  assert.equal((await s.roh({ aktion: 'abgleich', gruppe: a.konfig.gruppe, zugang: z, eintraege: [{ k: 'a'.repeat(32), g: 1, u: 2, d: 'x' }] })).status, 400);
  const get = await onRequest({ env: s.env, request: new Request('https://x/api/abgleich') });
  assert.equal(get.status, 405);
});

test('Speichergrenze je Gruppe', async () => {
  const { s, a } = await zweiGeraete();
  const z = (await k.schluessel(a.konfig.schluessel)).zugang;
  s.env.DB.roh.prepare('INSERT INTO eintraege VALUES (?, ?, 1, 0, ?, 1)').run(a.konfig.gruppe, 'b'.repeat(32), 'x'.repeat(20_000_000));
  const r = await s.roh({ aktion: 'abgleich', gruppe: a.konfig.gruppe, zugang: z, seit: 1, eintraege: [{ k: 'c'.repeat(32), g: 1, u: 0, d: 'abc' }] });
  assert.equal(r.status, 507);
});

test('Große Datenmengen gehen in mehreren Paketen', async () => {
  const { a, b } = await zweiGeraete();
  for (let i = 0; i < 40; i++) a.speichere({ id: `v${i}`, typ: 'vermietung', notiz: 'x'.repeat(20_000) });
  await a.gleicheAb();
  const neu = await b.gleicheAb();
  assert.equal(Object.keys(neu).length, 40);
});

test('Löschen entfernt alles beim Server', async () => {
  const { s, a } = await zweiGeraete();
  a.speichere({ id: 'x', typ: 'geraet' });
  await a.gleicheAb();
  await gruppeLoeschen({ konfig: a.konfig, senden: s.senden });
  for (const t of ['gruppen', 'eintraege', 'kopplungen']) assert.equal(s.env.DB.roh.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n, 0, t);
  await assert.rejects(a.gleicheAb(), { status: 403 });
});
