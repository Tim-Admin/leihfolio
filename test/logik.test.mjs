import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STANDARD, VERTRAG, berechne, tage, mische, konflikte, jahr, csv,
  naechsteNummer, rechnung, doppelteNummern, regeln, kalenderDatei, sicherungLesen, vertragstext,
} from '../site/app/logik.js';

const daten = {
  g1: { id: 'g1', typ: 'geraet', name: 'Musikanlage', kaufpreis: 1200, wartung: 60, jahre: 5, vermietungen: 10, kaufdatum: '2026-03-01' },
  g2: { id: 'g2', typ: 'geraet', name: 'Lichtanlage', kaufpreis: 600, wartung: 40, jahre: 5, vermietungen: 10, kaufdatum: '2025-03-01' },
  a1: { id: 'a1', typ: 'arbeit', name: 'Auf-/Abbau', preis: 50, einheit: 'pauschal' },
  a2: { id: 'a2', typ: 'arbeit', name: 'Lieferung', preis: 0.5, einheit: 'km' },
};
const party = {
  id: 'v1', typ: 'vermietung', von: '2026-12-05', bis: '2026-12-06', geraete: ['g1', 'g2'],
  arbeiten: { a1: 1, a2: 20 }, speziell: [{ text: 'Lichtshow', stunden: 2, satz: 20 }], wunschpreis: '',
};
const rechne = (v = {}, e = {}) => berechne({ ...party, ...v }, daten, { ...STANDARD, ...e });
const postensumme = r => Math.round(r.posten.reduce((s, p) => s + p.betrag, 0) * 100) / 100;

// ---------- übernommen aus Tims Version ----------
test('Prüfbeispiel: 169 € und 360 € Kaution', () => {
  const r = rechne();
  assert.deepEqual([r.brutto, r.kaution, r.mwst], [169, 360, 0]);
});

test('weitere Tage kosten die Hälfte des Gerätepreises, Arbeiten zählen einmal', () => {
  assert.equal(rechne({ bis: '2026-12-08' }).brutto, 169 + 2 * 34.5);
});

test('Samstag bis Sonntag ist ein Tag, gleicher Tag auch, Zeitumstellung stört nicht', () => {
  assert.equal(tage('2026-12-05', '2026-12-06'), 1);
  assert.equal(tage('2026-12-05', '2026-12-05'), 1);
  assert.equal(tage('2026-03-28', '2026-03-30'), 2);
});

test('Mehrwertsteuer kommt auf den Preis, nicht auf die Kaution', () => {
  const r = rechne({}, { mwstAn: true });
  assert.deepEqual([r.netto, r.mwst, r.brutto, r.kaution], [169, 32.11, 201.11, 360]);
});

test('Wunschpreis ist der Endpreis und die Posten gehen auf', () => {
  const ohne = rechne({ wunschpreis: 150 });
  assert.equal(ohne.brutto, 150);
  assert.equal(postensumme(ohne), 150);
  const mit = rechne({ wunschpreis: 150 }, { mwstAn: true });
  assert.equal(mit.brutto, 150);
  assert.equal(postensumme(mit), mit.netto);
});

test('Zusammenführen: spätere Änderung gewinnt, Verträge und Rechnungen bleiben', () => {
  const a = { x: { id: 'x', typ: 'geraet', geaendert: 2, name: 'neu' }, v: { id: 'v', typ: 'vertrag', geaendert: 1, brutto: 100 } };
  const b = { x: { id: 'x', typ: 'geraet', geaendert: 1, name: 'alt' }, v: { id: 'v', typ: 'vertrag', geaendert: 9, brutto: 1 } };
  assert.equal(mische(a, b).x.name, 'neu');
  assert.equal(mische(b, a).x.name, 'neu');
  assert.equal(mische(a, b).v.brutto, 100);
});

test('Doppelbuchung nur bei gleichem Gerät und überschneidendem Zeitraum', () => {
  const andere = (von, bis, geraete = ['g1']) => ({ o: { id: 'o', typ: 'vermietung', von, bis, geraete }, v1: party });
  assert.equal(konflikte(party, andere('2026-12-06', '2026-12-07')).length, 0);
  assert.equal(konflikte(party, andere('2026-12-05', '2026-12-05')).length, 1);
  assert.equal(konflikte(party, andere('2026-12-05', '2026-12-06', ['g9'])).length, 0);
});

test('Jahresübersicht zählt nach Zahlungstag, CSV für Excel', () => {
  const d = {
    ...daten,
    r1: { id: 'r1', typ: 'rechnung', nummer: '2025-001', kunde: 'K', brutto: 169, mwst: 0, datum: '2025-12-30' },
    z1: { id: 'z1', typ: 'zahlung', rechnung: 'r1', datum: '2026-01-02' },
  };
  assert.deepEqual([jahr(d, 2026).Einnahme.betrag, jahr(d, 2026).Anschaffung.betrag], [169, 1200]);
  const t = csv([{ datum: '2026-05-01', art: 'Ausgabe', kategorie: 'Benzin', text: 'a "b"; c', betrag: 40.5, mwst: 0 }]);
  assert.equal(t.split('\r\n')[1], '"2026-05-01";"Ausgabe";"Benzin";"a ""b""; c";"40,50";"0,00"');
});

// ---------- neu in der öffentlichen Version ----------
const fertig = (nummer, extra = {}) => ({ id: nummer, typ: 'rechnung', nummer, ...extra });

test('Rechnungsnummern: erstes Gerät ohne Buchstaben, weitere mit eigenem Zähler', () => {
  const d = { a: fertig('2026-001'), b: fertig('2026-002'), c: fertig('2026-B-001'), alt: fertig('2025-007') };
  assert.equal(naechsteNummer(d, '2026'), '2026-003');
  assert.equal(naechsteNummer(d, '2026', 'B'), '2026-B-002');
  assert.equal(naechsteNummer(d, '2026', 'C'), '2026-C-001');
  assert.equal(naechsteNummer(d, '2027'), '2027-001');
  assert.equal(naechsteNummer({ x: fertig('2026-999') }, '2026'), '2026-1000');
});

test('Rechnung fertigstellen, zweimal getippt ergibt dieselbe Rechnung', () => {
  const r = { id: 'neu', posten: [{ text: 'Miete', betrag: 169 }], netto: 169, mwst: 0, brutto: 169, kunde: 'K' };
  const f = rechnung(r, {}, { heute: '2026-12-06', jetzt: 5 });
  assert.deepEqual([f.nummer, f.typ, f.datum, f.geaendert], ['2026-001', 'rechnung', '2026-12-06', 5]);
  assert.equal(rechnung(r, { neu: f }, { heute: '2026-12-07', jetzt: 9 }), f);
  assert.throws(() => rechnung({ id: 'x', posten: [] }, {}, { heute: '2026-12-06', jetzt: 1 }));
});

test('Storno: Beträge negativ, eigene Nummer, nur einmal möglich', () => {
  const r = rechnung({ id: 'r', posten: [{ text: 'Miete', betrag: 169 }], netto: 169, mwst: 0, brutto: 169, kunde: 'K' }, {}, { heute: '2026-12-06', jetzt: 1 });
  const s = rechnung({ id: 's', stornoVon: 'r' }, { r }, { heute: '2026-12-06', jetzt: 2, buchstabe: 'B' });
  assert.deepEqual([s.brutto, s.mwst, s.posten[0].betrag, s.stornoNummer, s.nummer, s.kunde], [-169, 0, -169, '2026-001', '2026-B-001', 'K']);
  assert.ok(!Object.is(s.mwst, -0));
  assert.throws(() => rechnung({ id: 's2', stornoVon: 'r' }, { r, s }, { heute: '2026-12-06', jetzt: 3 }));
  assert.throws(() => rechnung({ id: 's3', stornoVon: 's' }, { r, s }, { heute: '2026-12-06', jetzt: 3 }));
});

test('doppelte Rechnungsnummern werden erkannt', () => {
  assert.deepEqual(doppelteNummern({ a: fertig('2026-001'), b: { ...fertig('2026-001'), id: 'b' }, c: fertig('2026-002') }), ['2026-001']);
});

test('Vertragstext: Platzhalter, Überschriften, Absätze', () => {
  const r = regeln(VERTRAG, { geraete: 'Zelt', preis: '10,00 €', kaution: '5,00 €', rueckgabe: '07.12.2026', tagespreis: '3,00 €' });
  assert.equal(r[0][0], 'Mietgegenstand');
  assert.match(r[0][1], /^Vermietet werden: Zelt\./);
  assert.ok(r.every(([, text]) => !text.includes('{')));
  assert.deepEqual(regeln('Ohne Überschrift ein Satz.\n\nA: {fehlt}', {}), [['', 'Ohne Überschrift ein Satz.'], ['A', '{fehlt}']]);
  assert.equal(regeln('', {}).length, regeln(VERTRAG, {}).length);
});

test('alter unveränderter Mustertext wird durch den aktuellen ersetzt, eigener Text bleibt', () => {
  const alt = VERTRAG.replace('prüft die Mietsache', 'prüft die Geräte').replace('sobald die Mietsache vollständig und unbeschädigt zurück ist', 'sobald die Geräte vollständig und unbeschädigt zurück sind')
    .replace(/Umgang mit der Mietsache:.*/, 'Umgang mit den Geräten: Der Mieter behandelt die Geräte sorgfältig, schützt sie vor Nässe, öffnet sie nicht und verleiht sie nicht weiter. Schäden meldet er sofort.')
    .replace('denen er die Mietsache überlässt', 'denen er die Geräte überlässt').replace('Die Mietsache ist spätestens', 'Die Geräte sind spätestens');
  assert.equal(vertragstext(alt.replace(/\n/g, '\r\n')), VERTRAG);
  assert.equal(vertragstext('Mein eigener Vertrag'), 'Mein eigener Vertrag');
  assert.equal(vertragstext(VERTRAG), VERTRAG);
  assert.ok(!/öffnet|Kabel|Gäste|GEMA/.test(VERTRAG));
});

test('Kalender-Datei: ganztägig, Ende am Tag nach der Rückgabe, Sonderzeichen geschützt', () => {
  const v = { ...party, kunde: 'Müller, Hans; GmbH', ort: 'Halle\nHinten' };
  const t = kalenderDatei([v], daten, new Date('2026-12-06T10:00:00Z'));
  assert.match(t, /^BEGIN:VCALENDAR\r\n/);
  assert.match(t, /DTSTART;VALUE=DATE:20261205\r\n/);
  assert.match(t, /DTEND;VALUE=DATE:20261207\r\n/);
  assert.match(t, /SUMMARY:Vermietung Müller\\, Hans\\; GmbH: Musikanlage\\, Lichtanlage/);
  assert.match(t, /LOCATION:Halle\\nHinten/);
  assert.match(t, /DTSTAMP:20261206T100000Z/);
  assert.ok(t.split('\r\n').every(z => new TextEncoder().encode(z).length <= 75));
  const lang = kalenderDatei([{ ...v, kunde: 'Ä'.repeat(100) }], daten);
  assert.ok(lang.split('\r\n').every(z => new TextEncoder().encode(z).length <= 75));
  assert.match(lang, /\r\n Ä/);
});

test('Sicherung: nur echte LeihFolio-Dateien, beschädigte abgelehnt', () => {
  const gut = JSON.stringify({ app: 'LeihFolio', format: 1, eintraege: [{ id: 'a', typ: 'geraet', geaendert: 1 }] });
  assert.deepEqual(Object.keys(sicherungLesen(gut)), ['a']);
  assert.throws(() => sicherungLesen('{"eintraege":[]}'), /keine Sicherung/);
  assert.throws(() => sicherungLesen(JSON.stringify({ app: 'LeihFolio', eintraege: [{ id: 1 }] })), /beschädigt/);
});
