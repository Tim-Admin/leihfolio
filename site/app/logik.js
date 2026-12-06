// Rechnen und Zusammenführen ohne Oberfläche, getestet in test/logik.test.mjs

export const FORMAT = 1; // Aufbau der gespeicherten Daten, für spätere Umstellungen

export const VERTRAG = `Mietgegenstand: Vermietet werden: {geraete}. Der Mieter prüft die Mietsache bei der Übergabe. Mängel, die dabei auffallen, werden auf diesem Vertrag notiert.

Mietpreis: Der Mietpreis von {preis} ist spätestens bei der Übergabe fällig.

Kaution: Die Kaution von {kaution} ist vor der Übergabe fällig. Der Mieter bekommt sie zurück, sobald die Mietsache vollständig und unbeschädigt zurück ist. Abgezogen werden nur Kosten, für die der Mieter nach diesem Vertrag aufkommen muss.

Umgang mit der Mietsache: Der Mieter behandelt die Mietsache sorgfältig und nutzt sie nur so, wie sie gedacht ist. Er verändert sie nicht und gibt sie nicht ohne Zustimmung des Vermieters an andere weiter. Schäden meldet er sofort.

Schäden und Verlust: Der Mieter haftet für Schäden und Verlust, die er oder Dritte, denen er die Mietsache überlässt, verschulden. Für normale Abnutzung haftet er nicht.

Rückgabe: Die Mietsache ist spätestens am {rueckgabe} zurückzugeben. Bei verspäteter Rückgabe kostet jeder angefangene weitere Tag {tagespreis}.

Genehmigungen: Um Genehmigungen, die für die Nutzung nötig sind, kümmert sich der Mieter.`;

// Frühere Mustertexte: wer sie nie geändert hat, bekommt automatisch den aktuellen
const ALTE_VERTRAEGE = [`Mietgegenstand: Vermietet werden: {geraete}. Der Mieter prüft die Geräte bei der Übergabe. Mängel, die dabei auffallen, werden auf diesem Vertrag notiert.

Mietpreis: Der Mietpreis von {preis} ist spätestens bei der Übergabe fällig.

Kaution: Die Kaution von {kaution} ist vor der Übergabe fällig. Der Mieter bekommt sie zurück, sobald die Geräte vollständig und unbeschädigt zurück sind. Abgezogen werden nur Kosten, für die der Mieter nach diesem Vertrag aufkommen muss.

Umgang mit den Geräten: Der Mieter behandelt die Geräte sorgfältig, schützt sie vor Nässe, öffnet sie nicht und verleiht sie nicht weiter. Schäden meldet er sofort.

Schäden und Verlust: Der Mieter haftet für Schäden und Verlust, die er oder Dritte, denen er die Geräte überlässt, verschulden. Für normale Abnutzung haftet er nicht.

Rückgabe: Die Geräte sind spätestens am {rueckgabe} zurückzugeben. Bei verspäteter Rückgabe kostet jeder angefangene weitere Tag {tagespreis}.

Genehmigungen: Um Genehmigungen, die für die Nutzung nötig sind, kümmert sich der Mieter.`];
export const vertragstext = t => ALTE_VERTRAEGE.includes(String(t ?? '').replace(/\r/g, '').trim()) ? VERTRAG : t;

export const STANDARD = {
  id: 'einstellungen', typ: 'einstellungen', name: '', adresse: '', steuernummer: '', bank: '',
  gewinn: 50, weitererTag: 50, kaution: 20, stundensatz: 20, mwstAn: false, mwstSatz: 19, vertrag: VERTRAG,
};
export const UNVERAENDERLICH = ['vertrag', 'rechnung'];

export const num = x => Number(x) || 0;
export const cent = x => Math.sign(x) * Math.round(Math.abs(x) * 100 + 1e-6) / 100 || 0;
export const tage = (von, bis) => Math.max(1, num((Date.parse(bis) - Date.parse(von)) / 864e5));
const naechsterTag = d => new Date(Date.parse(d) + 864e5).toISOString().slice(0, 10);

export function summe(posten, mwstSatz) {
  const netto = cent(posten.reduce((s, p) => s + num(p.betrag), 0));
  const mwst = cent(netto * mwstSatz / 100);
  return { netto, mwst, brutto: cent(netto + mwst) };
}

export function berechne(v, daten, e) {
  const mwstSatz = e.mwstAn ? num(e.mwstSatz) : 0;
  const geraete = v.geraete.map(id => daten[id]).filter(Boolean);
  const posten = geraete.map(g => {
    const jahre = num(g.jahre) || 1, proJahr = num(g.vermietungen) || 1;
    const kauf = num(g.kaufpreis) - (e.mwstAn ? num(g.mwst) : 0);
    const kosten = (kauf + num(g.wartung) * jahre) / (jahre * proJahr);
    return { text: g.name, betrag: cent(kosten * (1 + num(e.gewinn) / 100)) };
  });
  const proTag = cent(summe(posten, 0).netto * num(e.weitererTag) / 100);
  const n = tage(v.von, v.bis);
  if (n > 1) posten.push({ text: n === 2 ? '1 weiterer Tag' : `${n - 1} weitere Tage`, betrag: cent(proTag * (n - 1)) });

  for (const [id, menge] of Object.entries(v.arbeiten)) {
    const a = daten[id];
    if (a && num(menge)) posten.push({ text: a.einheit === 'km' ? `${a.name} (${menge} km)` : a.name, betrag: cent(num(a.preis) * num(menge)) });
  }
  for (const s of v.speziell) {
    if (num(s.stunden)) posten.push({ text: `${s.text || 'Spezielle Arbeit'} (${s.stunden} Std.)`, betrag: cent(num(s.stunden) * num(s.satz)) });
  }

  let preis = summe(posten, mwstSatz);
  const vorschlag = preis.brutto;
  if (v.wunschpreis !== '' && v.wunschpreis != null) {
    const brutto = cent(num(v.wunschpreis));
    const netto = cent(brutto / (1 + mwstSatz / 100));
    const unterschied = cent(netto - preis.netto);
    if (unterschied) posten.push({ text: unterschied < 0 ? 'Rabatt' : 'Preisanpassung', betrag: unterschied });
    preis = { netto, mwst: cent(brutto - netto), brutto };
  }
  return {
    posten, mwstSatz, ...preis, vorschlag, tage: n,
    tagespreis: cent(proTag * (1 + mwstSatz / 100)),
    kaution: cent(geraete.reduce((s, g) => s + num(g.kaufpreis), 0) * num(e.kaution) / 100),
  };
}

// Spätere Änderung gewinnt, Verträge und Rechnungen bleiben, wie sie zuerst ankamen.
// Verlässt sich auf die Uhren der Geräte; für eine Person mit mehreren Geräten genügt das.
export function mische(a, b) {
  const m = { ...a };
  for (const e of Object.values(b)) {
    const alt = m[e.id];
    if (!alt || (!UNVERAENDERLICH.includes(alt.typ) && e.geaendert > alt.geaendert)) m[e.id] = e;
  }
  return m;
}

export function konflikte(v, daten) {
  // Rückgabe und nächste Abholung am selben Tag sind erlaubt
  const ende = x => x.bis > x.von ? x.bis : naechsterTag(x.von);
  if (!v.von || !v.bis) return [];
  return Object.values(daten).filter(o => o.typ === 'vermietung' && !o.geloescht && o.id !== v.id
    && o.von < ende(v) && v.von < ende(o) && o.geraete.some(g => v.geraete.includes(g)));
}

// ---------- Rechnungen ohne Server ----------
// Jedes weitere gekoppelte Gerät hat einen eigenen Buchstaben, so kommt keine Nummer doppelt vor.
export function naechsteNummer(daten, jahr, buchstabe = '') {
  const kopf = `${jahr}-${buchstabe ? `${buchstabe}-` : ''}`;
  const muster = new RegExp(`^${kopf}(\\d+)$`);
  const hoechste = Math.max(0, ...Object.values(daten)
    .filter(e => e.typ === 'rechnung').map(e => num(muster.exec(e.nummer ?? '')?.[1])));
  return kopf + String(hoechste + 1).padStart(3, '0');
}

export function rechnung(r, daten, { buchstabe = '', heute, jetzt }) {
  if (daten[r.id]) return daten[r.id]; // schon fertig, z. B. zweimal getippt
  const alle = Object.values(daten).filter(e => e.typ === 'rechnung');
  if ('stornoVon' in r) {
    const alt = daten[r.stornoVon];
    if (!alt || alt.typ !== 'rechnung' || alt.stornoVon || alle.some(e => e.stornoVon === alt.id)) {
      throw new Error('Diese Rechnung kann nicht storniert werden.');
    }
    r = {
      ...alt, id: r.id, stornoVon: alt.id, stornoNummer: alt.nummer,
      posten: alt.posten.map(p => ({ ...p, betrag: cent(-p.betrag) })),
      netto: cent(-alt.netto), mwst: cent(-alt.mwst), brutto: cent(-alt.brutto),
    };
  } else if (!(typeof r.id === 'string' && r.posten?.length && ['netto', 'mwst', 'brutto'].every(k => typeof r[k] === 'number'))) {
    throw new Error('Die Rechnung ist unvollständig.');
  }
  return { ...r, typ: 'rechnung', geaendert: jetzt, datum: heute, nummer: naechsteNummer(daten, heute.slice(0, 4), buchstabe) };
}

export function doppelteNummern(daten) {
  const gesehen = new Set(), doppelt = new Set();
  for (const r of Object.values(daten)) {
    if (r.typ !== 'rechnung') continue;
    if (gesehen.has(r.nummer)) doppelt.add(r.nummer);
    gesehen.add(r.nummer);
  }
  return [...doppelt].sort();
}

// ---------- Vertragstext ----------
// Absätze durch Leerzeilen getrennt, „Überschrift: Text“, Platzhalter in {geschweiften Klammern}
export function regeln(vorlage, werte) {
  return String(vorlage || VERTRAG).split(/\r?\n\s*\r?\n/).map(b => b.trim()).filter(Boolean).map(b => {
    const text = b.replace(/\{(\w+)\}/g, (ganz, name) => werte[name] ?? ganz).replace(/\s*\r?\n\s*/g, ' ');
    const doppelpunkt = text.indexOf(':');
    return doppelpunkt > 0 && doppelpunkt <= 60 ? [text.slice(0, doppelpunkt).trim(), text.slice(doppelpunkt + 1).trim()] : ['', text];
  });
}

// ---------- Geld ----------
export function jahr(daten, j) {
  const zeilen = [];
  for (const e of Object.values(daten)) {
    if (e.geloescht) continue;
    const r = e.typ === 'zahlung' && daten[e.rechnung];
    if (r) zeilen.push({ datum: e.datum, art: 'Einnahme', kategorie: 'Rechnung', text: `${r.nummer} ${r.kunde}`, betrag: r.brutto, mwst: r.mwst, id: r.id });
    if (e.typ === 'buchung') zeilen.push({ datum: e.datum, art: e.art, kategorie: e.kategorie, text: e.text, betrag: num(e.betrag), mwst: num(e.mwst), id: e.id });
    if (e.typ === 'geraet') zeilen.push({ datum: e.kaufdatum, art: 'Anschaffung', kategorie: 'Gerät', text: e.name, betrag: num(e.kaufpreis), mwst: num(e.mwst), id: e.id });
  }
  const imJahr = zeilen.filter(z => z.datum?.startsWith(`${j}-`)).sort((a, b) => a.datum.localeCompare(b.datum));
  const gesamt = art => {
    const z = imJahr.filter(x => x.art === art);
    return { betrag: cent(z.reduce((s, x) => s + x.betrag, 0)), mwst: cent(z.reduce((s, x) => s + x.mwst, 0)) };
  };
  return { Einnahme: gesamt('Einnahme'), Ausgabe: gesamt('Ausgabe'), Anschaffung: gesamt('Anschaffung'), zeilen: imJahr };
}

export function csv(zeilen) {
  const zahl = x => x.toFixed(2).replace('.', ',');
  const felder = zeilen.map(z => [z.datum, z.art, z.kategorie, z.text, zahl(z.betrag), zahl(z.mwst)]);
  return '﻿' + [['Datum', 'Art', 'Kategorie', 'Text', 'Betrag', 'davon Mehrwertsteuer'], ...felder]
    .map(f => f.map(x => `"${String(x ?? '').replaceAll('"', '""')}"`).join(';')).join('\r\n');
}

// ---------- Kalender-Datei (iCalendar), klappt mit Google, Apple und Outlook ----------
function falte(zeile) { // höchstens 75 Byte je Zeile, Fortsetzung beginnt mit Leerzeichen
  const laenge = s => new TextEncoder().encode(s).length;
  const teile = [];
  let teil = '';
  for (const zeichen of zeile) {
    if (laenge(teil + zeichen) > (teile.length ? 74 : 75)) { teile.push(teil); teil = zeichen; } else teil += zeichen;
  }
  return [...teile, teil].join('\r\n ');
}

export function kalenderDatei(vermietungen, daten, jetzt = new Date()) {
  const text = s => String(s ?? '').replace(/[\\;,]/g, z => `\\${z}`).replace(/\r?\n/g, '\\n');
  const datum = d => d.replaceAll('-', '');
  const stempel = jetzt.toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const zeilen = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//LeihFolio//DE', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH'];
  for (const v of vermietungen) {
    const geraete = v.geraete.map(g => daten[g]?.name).filter(Boolean).join(', ');
    zeilen.push('BEGIN:VEVENT', `UID:${v.id}@leihfolio`, `DTSTAMP:${stempel}`,
      `DTSTART;VALUE=DATE:${datum(v.von)}`, `DTEND;VALUE=DATE:${datum(naechsterTag(v.bis > v.von ? v.bis : v.von))}`,
      `SUMMARY:${text(`Vermietung ${v.kunde}${geraete && `: ${geraete}`}`)}`);
    if (v.ort) zeilen.push(`LOCATION:${text(v.ort)}`);
    zeilen.push('END:VEVENT');
  }
  zeilen.push('END:VCALENDAR');
  return zeilen.map(falte).join('\r\n') + '\r\n';
}

// ---------- Sicherungsdatei ----------
export function sicherungLesen(text) {
  const s = JSON.parse(text);
  if (s?.app !== 'LeihFolio' || !Array.isArray(s.eintraege)) throw new Error('Das ist keine Sicherung von LeihFolio.');
  const gut = s.eintraege.filter(e => e && typeof e.id === 'string' && typeof e.typ === 'string' && typeof e.geaendert === 'number');
  if (gut.length !== s.eintraege.length) throw new Error('Die Sicherung ist beschädigt.');
  return Object.fromEntries(gut.map(e => [e.id, e]));
}
