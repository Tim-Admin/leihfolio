import {
  FORMAT, STANDARD, VERTRAG, num, summe, berechne, mische, konflikte, jahr, csv,
  rechnung, doppelteNummern, regeln, kalenderDatei, sicherungLesen, vertragstext,
} from './logik.js';
import { alle, schreibe, meta, setzeMeta, allesLoeschen } from './speicher.js';
import { gleicheAb, einschalten, codeAnbieten, codeEinloesen, gruppeLoeschen } from './abgleich.js';
import { codeNormal, codeGueltig, codeAnzeige } from './krypto.js';

// Versionsnummer: bei jeder neuen Version hier, in package.json, im Fuß der Website und in CHANGELOG.md / versionen.html erhöhen
const VERSION = '0.3.2';

// ---------- Anzeige-Helfer ----------
// html`…` macht eingesetzte Texte unschädlich, nur html`…` selbst bleibt HTML
class Roh extends String {}
const sicher = x => x instanceof Roh ? x : x == null || x === false ? '' : String(x).replace(/[&<>"']/g, c => `&#${c.charCodeAt()};`);
const html = (t, ...w) => new Roh(String.raw({ raw: t }, ...w.map(x => [x].flat().map(sicher).join(''))));

const $ = s => document.querySelector(s);
const euro = x => num(x).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
const tag = d => d ? d.split('-').reverse().join('.') : '';
const zeit = ms => new Date(ms).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' });
const heute = () => new Date().toLocaleDateString('sv-SE');
const neueId = () => crypto.randomUUID();

let uhr;
function melde(text, gut = false) {
  $('#meldung').textContent = text;
  $('#meldung').className = gut ? 'gut' : '';
  clearTimeout(uhr);
  uhr = setTimeout(() => { $('#meldung').textContent = ''; }, 8000);
}
addEventListener('error', e => melde(`Das hat nicht geklappt: ${e.message}`));
addEventListener('unhandledrejection', e => melde(`Das hat nicht geklappt: ${e.reason?.message ?? e.reason}`));

// Hell oder dunkel gilt nur auf diesem Gerät und wird nicht abgeglichen
const farben = () => { document.documentElement.style.colorScheme = { Hell: 'light', Dunkel: 'dark' }[localStorage.getItem('farben')] ?? ''; };
farben();

// ---------- Daten (im Gerät, siehe speicher.js) ----------
let daten = {};
let konfig;        // Abgleich: { gruppe, schluessel, seit, gesendet } oder nichts
let buchstabe = ''; // für Rechnungsnummern, '' beim ersten Gerät, sonst B, C, …
let zuletzt;       // letzter gelungener Abgleich
let gesichert;     // letzte Sicherungsdatei
let angeboten;     // gerade angezeigter Code für ein neues Gerät
let getippt = false; // solange nichts getippt wurde, darf der Abgleich die Seite auffrischen
const liste = typ => Object.values(daten).filter(e => e.typ === typ && !e.geloescht);
const einst = () => { const e = { ...STANDARD, ...daten.einstellungen }; return { ...e, vertrag: vertragstext(e.vertrag) }; };

// Andere offene Fenster mit LeihFolio auf dem gleichen Gerät mitnehmen
const kanal = 'BroadcastChannel' in globalThis ? new BroadcastChannel('leihfolio') : null;

async function uebernehmen(neu) {
  const vorher = daten;
  daten = mische(daten, neu);
  const geaendert = Object.values(neu).filter(e => daten[e.id] === e && vorher[e.id] !== e);
  await schreibe(geaendert);
  if (geaendert.length) kanal?.postMessage('neu');
  return geaendert.length;
}

async function sichern(e) {
  const geaendert = Math.max(Date.now(), num(daten[e.id]?.geaendert) + 1);
  await uebernehmen({ [e.id]: { ...e, geaendert } });
  planeAbgleich();
}

// ---------- Abgleich mit den anderen Geräten ----------
async function senden(inhalt) {
  const r = await fetch('/api/abgleich', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(inhalt), signal: AbortSignal.timeout(20000),
  });
  const antwort = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(antwort.fehler || 'Der Abgleich-Dienst antwortet gerade nicht richtig.'), { status: r.status });
  return antwort;
}
const keineVerbindung = f => f.status ? f.message : 'Keine Verbindung zum Internet. Versuch es gleich nochmal.';

function stand(problem = '') {
  const s = $('#stand');
  s.className = problem ? 'offline' : '';
  if (!konfig) s.textContent = 'Nur auf diesem Gerät';
  else s.textContent = problem ? `${problem}, zuletzt ${zuletzt ? zeit(zuletzt) : 'noch nie'}` : `Abgeglichen: ${zuletzt ? zeit(zuletzt) : 'noch nie'}`;
}

let laeuft = null, nochmal = false, spaeter, versucht;
function abgleich() {
  if (laeuft) { nochmal = true; return laeuft; }
  laeuft = (async () => {
    do { nochmal = false; await einmalAbgleichen(); } while (nochmal);
  })().finally(() => { laeuft = null; });
  return laeuft;
}
function planeAbgleich() {
  clearTimeout(spaeter);
  spaeter = setTimeout(abgleich, 1500);
}

// Nur ein Fenster gleichzeitig, sonst schicken zwei Fenster dasselbe
const sperre = f => navigator.locks ? navigator.locks.request('leihfolio-abgleich', f) : f();

function einmalAbgleichen() {
  return sperre(async () => {
    konfig = await meta('abgleich');
    if (!konfig) return stand();
    versucht = Date.now();
    let problem = '';
    try {
      daten = mische(daten, await alle());
      const erg = await gleicheAb({ konfig, daten, senden });
      const neu = await uebernehmen(erg.neu);
      if ((await meta('abgleich'))?.gruppe === konfig.gruppe) await setzeMeta('abgleich', erg.konfig); // nicht wieder einschalten, falls inzwischen beendet
      konfig = await meta('abgleich');
      zuletzt = Date.now();
      await setzeMeta('zuletzt', zuletzt);
      if (neu && !getippt) zeige();
    } catch (f) {
      if (f.status === 403) {
        await setzeMeta('abgleich', undefined);
        konfig = undefined;
        kanal?.postMessage('abgleich');
        melde('Der Abgleich ist beendet, weil die gemeinsame Ablage gelöscht wurde. Deine Daten auf diesem Gerät bleiben.');
        if (!getippt) zeige();
      }
      problem = f.status ? 'Abgleich fehlgeschlagen' : 'Offline';
    }
    stand(problem);
  });
}

// ---------- Dateien zum Herunterladen ----------
function laden(inhalt, art, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([inhalt], { type: art }));
  a.download = name.replace(/[\\/:*?"<>|]+/g, ' ').trim();
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

function qrBild(text) {
  const q = globalThis.qrcode(0, 'M');
  q.addData(text);
  q.make();
  return new Roh(q.createSvgTag({ cellSize: 4, margin: 4, scalable: true }));
}

// ---------- Formular-Bausteine ----------
const feld = (text, name, wert, typ = 'text', attr = '') =>
  html`<label>${text}<input name="${name}" type="${typ}" value="${wert}" ${new Roh(attr)}></label>`;
const zahl = (text, name, wert, attr = '') => feld(text, name, wert, 'number', `min="0" step="any" inputmode="decimal" ${attr}`);
const mehrzeilig = (text, name, wert, attr = '') => html`<label>${text}<textarea name="${name}" rows="2" ${new Roh(attr)}>${wert}</textarea></label>`;
const auswahl = (text, name, wert, werte) =>
  html`<label>${text}<select name="${name}">${werte.map(w => html`<option ${w === wert && 'selected'}>${w}</option>`)}</select></label>`;
const formular = (e, inhalt) => html`<form data-id="${e.id}" data-typ="${e.typ}">${inhalt}
  <div class="knoepfe"><button>Speichern</button>
  ${daten[e.id] && e.typ !== 'einstellungen' && html`<button type="button" class="weg" data-tat="loeschen">Löschen</button>`}</div></form>`;
const sicherungLaden = (text = 'Sicherung laden') => html`<label class="knopf zweit">${text}<input type="file" accept=".json,application/json" data-laden hidden></label>`;

function werte(form) {
  const w = {};
  for (const f of form.elements) {
    if (f.name) w[f.name] = f.type === 'checkbox' ? f.checked : f.type === 'number' && f.value ? +f.value : f.value.trim();
  }
  return w;
}

const eintrag = (id, vorgabe) => daten[id] ?? { id: neueId(), ...vorgabe };
const zeilen = (eintraege, leer) => eintraege.length
  ? html`<ul class="liste">${eintraege.map(([ziel, titel, klein, rechts]) =>
    html`<li><a href="#/${ziel}"><span>${titel}<small>${klein}</small></span><span>${rechts}</span></a></li>`)}</ul>`
  : html`<p>${leer}</p>`;
const postenTabelle = r => html`<table>${r.posten.map(p => html`<tr><td>${p.text}</td><td>${euro(p.betrag)}</td></tr>`)}
  ${r.mwstSatz > 0 && html`<tr><td>Netto</td><td>${euro(r.netto)}</td></tr><tr><td>${r.mwstSatz} % Mehrwertsteuer</td><td>${euro(r.mwst)}</td></tr>`}
  <tr class="summe"><td>Gesamt</td><td>${euro(r.brutto)}</td></tr></table>`;

// ---------- Ansichten ----------
const neuste = (a, b) => b.geaendert - a.geaendert;
const vertragZeile = d => [`dokument/${d.id}`, `Vertrag ${d.kunde}`, `erstellt am ${tag(d.datum)}`, euro(d.brutto)];
const rechnungZeile = d => [`dokument/${d.id}`, `${d.nummer} ${d.kunde}`, zustand(d), euro(d.brutto)];

function zustand(r) {
  const bezahlt = daten[`zahlung-${r.id}`]?.datum;
  if (r.stornoVon) return `Storno zu ${r.stornoNummer}${bezahlt ? `, erstattet am ${tag(bezahlt)}` : ''}`;
  const storniert = liste('rechnung').some(s => s.stornoVon === r.id);
  return [storniert && 'storniert', bezahlt ? `bezahlt am ${tag(bezahlt)}` : !storniert && `offen seit ${tag(r.datum)}`].filter(Boolean).join(', ');
}

function sicherungsHinweis() {
  if (konfig || Object.keys(daten).length < 4 || Date.now() - num(gesichert) < 30 * 864e5) return '';
  return html`<div class="hinweis"><p>Deine Daten liegen nur auf diesem Gerät. ${gesichert
    ? `Die letzte Sicherung ist vom ${zeit(gesichert)}.` : 'Du hast noch keine Sicherung gespeichert.'}
    Geht das Gerät verloren, sind sie sonst weg.</p>
    <div class="knoepfe"><button class="zweit" data-tat="sicherung">Sicherung speichern</button><a class="knopf zweit" href="#/koppeln">Mit anderem Gerät abgleichen</a></div></div>`;
}

const ansichten = {
  willkommen() {
    return html`<h1>Willkommen bei LeihFolio</h1>
      <p>LeihFolio rechnet Mietpreise aus, schreibt Mietverträge und Rechnungen und behält den Überblick über deine Vermietungen und Einnahmen.</p>
      <p>Alles bleibt auf diesem Gerät. Ein Konto brauchst du nicht. Wenn du willst, gleichst du später mehrere Geräte verschlüsselt ab.</p>
      <div class="knoepfe"><a class="knopf" href="#/einstellungen">Neu anfangen</a>
        <a class="knopf zweit" href="#/koppeln">Mit anderem Gerät verbinden</a>${sicherungLaden()}</div>`;
  },

  vermietungen() {
    const alle = liste('vermietung').sort((a, b) => a.von.localeCompare(b.von));
    const zeile = v => [`vermietung/${v.id}`, v.kunde, `${tag(v.von)} bis ${tag(v.bis)}`, euro(berechne(v, daten, einst()).brutto)];
    const vorbei = alle.filter(v => v.bis < heute()).reverse();
    const vertraege = liste('vertrag').sort(neuste);
    return html`<h1>Vermietungen</h1>${sicherungsHinweis()}
      <div class="knoepfe"><a class="knopf" href="#/vermietung">Neue Vermietung</a></div>
      ${zeilen(alle.filter(v => v.bis >= heute()).map(zeile), liste('geraet').length
        ? 'Keine anstehenden Vermietungen.' : 'Trage zuerst unter „Geräte“ ein, was du vermietest. Dann rechnet die App den Mietpreis aus.')}
      ${vorbei.length > 0 && html`<h2>Vorbei</h2>${zeilen(vorbei.map(zeile))}`}
      ${vertraege.length > 0 && html`<h2>Verträge</h2>${zeilen(vertraege.map(vertragZeile))}`}`;
  },

  vermietung(id) {
    const v = eintrag(id, { typ: 'vermietung', geraete: [], arbeiten: {}, speziell: [], wunschpreis: '' });
    const dabei = (typ, hat) => Object.values(daten).filter(e => e.typ === typ && (!e.geloescht || hat(e.id)));
    const geraete = dabei('geraet', i => v.geraete.includes(i)), arbeiten = dabei('arbeit', i => v.arbeiten[i]);
    const dokumente = [...liste('vertrag').filter(d => d.vermietung === v.id).sort(neuste).map(vertragZeile),
      ...liste('rechnung').filter(d => d.vermietung === v.id).sort(neuste).map(rechnungZeile)];
    return html`<h1>${v.kunde || 'Neue Vermietung'}</h1>
    <form data-id="${v.id}" data-typ="vermietung">
      <fieldset><legend>Kunde</legend>
        <div class="paar">${feld('Name', 'kunde', v.kunde, 'text', 'required')}${feld('Telefon', 'telefon', v.telefon, 'tel')}</div>
        ${mehrzeilig('Adresse', 'adresse', v.adresse)}${feld('Einsatzort', 'ort', v.ort)}
      </fieldset>
      <fieldset><legend>Mietzeit</legend>
        <div class="paar">${feld('Abholung', 'von', v.von, 'date', 'required')}${feld('Rückgabe', 'bis', v.bis, 'date', 'required')}</div>
        <p class="warnung" role="status"></p>
      </fieldset>
      <fieldset><legend>Geräte</legend>
        ${geraete.length ? geraete.map(g => html`<label class="haken"><input type="checkbox" data-geraet="${g.id}" ${v.geraete.includes(g.id) && 'checked'}><span>${g.name}</span></label>`)
          : html`<p>Noch keine Geräte. <a href="#/geraet">Gerät eintragen</a></p>`}
      </fieldset>
      <fieldset><legend>Arbeiten</legend>
        ${arbeiten.map(a => a.einheit === 'km'
          ? html`<label class="haken"><span>${a.name}<small>${euro(a.preis)} pro km</small></span><input type="number" min="0" step="any" inputmode="decimal" data-arbeit="${a.id}" value="${v.arbeiten[a.id]}" aria-label="${a.name}, Kilometer"> km</label>`
          : html`<label class="haken"><input type="checkbox" data-arbeit="${a.id}" ${v.arbeiten[a.id] && 'checked'}><span>${a.name}<small>${euro(a.preis)}</small></span></label>`)}
        <div class="spezielle">${v.speziell.map(speziellZeile)}</div>
        <div><button type="button" class="zweit" data-tat="speziell">Spezielle Arbeit hinzufügen</button></div>
      </fieldset>
      <fieldset><legend>Preis</legend><div class="aufstellung"></div>
        ${zahl('Eigener Endpreis (leer lassen für den Vorschlag)', 'wunschpreis', v.wunschpreis)}
      </fieldset>
      <output class="display"></output>
      <div class="knoepfe"><button>Speichern</button>
        <button class="zweit" value="vertrag">Vertrag erstellen</button>
        <button class="zweit" value="rechnung">Rechnung erstellen</button>
        ${daten[v.id] && html`<a class="knopf zweit" href="#/checkliste/${v.id}">Übergabe-Checkliste</a>`}
        ${daten[v.id] && html`<button type="button" class="zweit" data-tat="ics" data-id="${v.id}">In den Kalender</button>`}
        ${daten[v.id] && html`<button type="button" class="weg" data-tat="loeschen">Löschen</button>`}</div>
    </form>
    ${dokumente.length > 0 && html`<h2>Verträge und Rechnungen</h2>${zeilen(dokumente)}`}`;
  },

  kalender(monat) {
    const [j, m] = (/^\d{4}-\d{2}$/.test(monat) ? monat : heute()).split('-').map(Number);
    const start = Date.UTC(j, m - 1, 1), leer = (new Date(start).getUTCDay() + 6) % 7;
    const nachbar = n => new Date(Date.UTC(j, m - 1 + n, 1)).toISOString().slice(0, 7);
    const anzahl = new Date(Date.UTC(j, m, 0)).getUTCDate();
    const zelle = i => {
      if (i < 0 || i >= anzahl) return html`<td></td>`;
      const d = new Date(start + i * 864e5).toISOString().slice(0, 10);
      return html`<td><span class="${d === heute() && 'heute'}">${i + 1}</span>${liste('vermietung').filter(v => v.von <= d && d <= v.bis)
        .map(v => html`<a href="#/vermietung/${v.id}" class="${konflikte(v, daten).length > 0 && 'doppelt'}" title="${v.kunde}">${v.kunde}</a>`)}</td>`;
    };
    const wochen = Array.from({ length: Math.ceil((leer + anzahl) / 7) }, (_, w) => w * 7 - leer);
    return html`<h1>${new Date(start).toLocaleDateString('de-DE', { month: 'long', year: 'numeric', timeZone: 'UTC' })}</h1>
      <div class="knoepfe"><a class="knopf zweit" href="#/kalender/${nachbar(-1)}">Voriger Monat</a><a class="knopf zweit" href="#/kalender/${nachbar(1)}">Nächster Monat</a></div>
      <table class="monat"><tr>${['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map(t => html`<th scope="col">${t}</th>`)}</tr>
      ${wochen.map(w => html`<tr>${[0, 1, 2, 3, 4, 5, 6].map(t => zelle(w + t))}</tr>`)}</table>
      <div class="knoepfe"><button class="zweit" data-tat="ics">Anstehende Termine in den Kalender</button></div>
      <small>Lädt eine Kalender-Datei, die Google, Apple und Outlook öffnen können. Spätere Änderungen musst du dort selbst nachtragen.</small>`;
  },

  geraete() {
    return html`<h1>Geräte</h1>
      ${zeilen(liste('geraet').map(g => [`geraet/${g.id}`, g.name, 'Miete für einen Tag, ohne Arbeit',
        euro(berechne({ geraete: [g.id], arbeiten: {}, speziell: [] }, daten, einst()).brutto)]), 'Trage hier deine Geräte ein.')}
      <div class="knoepfe"><a class="knopf" href="#/geraet">Gerät eintragen</a></div>
      <h2>Arbeiten</h2>
      ${zeilen(liste('arbeit').map(a => [`arbeit/${a.id}`, a.name, '', euro(a.preis) + (a.einheit === 'km' ? ' pro km' : '')]), 'Zum Beispiel Auf-/Abbau oder Lieferung.')}
      <div class="knoepfe"><a class="knopf" href="#/arbeit">Arbeit eintragen</a></div>`;
  },

  geraet(id) {
    const g = eintrag(id, { typ: 'geraet', jahre: 5, vermietungen: 10 });
    return html`<h1>${g.name || 'Neues Gerät'}</h1>${formular(g, html`
      ${feld('Name', 'name', g.name, 'text', 'required')}
      <div class="paar">${zahl('Kaufpreis in €', 'kaufpreis', g.kaufpreis, 'required')}${zahl('davon Mehrwertsteuer in €', 'mwst', g.mwst)}${feld('Gekauft am', 'kaufdatum', g.kaufdatum, 'date')}</div>
      <div class="paar">${zahl('Wartung pro Jahr in €', 'wartung', g.wartung)}${zahl('Nutzung in Jahren', 'jahre', g.jahre)}${zahl('Vermietungen pro Jahr', 'vermietungen', g.vermietungen)}</div>
      <small>Aus Kaufpreis, Wartung und Nutzung rechnet die App den Mietpreis. Mit Kaufdatum steht das Gerät auch als Anschaffung in der Jahresübersicht.</small>
      ${mehrzeilig('Zubehör (für die Übergabe-Checkliste, ein Teil pro Zeile oder mit Komma getrennt)', 'zubehoer', g.zubehoer)}`)}`;
  },

  arbeit(id) {
    const a = eintrag(id, { typ: 'arbeit', einheit: 'pauschal' });
    return html`<h1>${a.name || 'Neue Arbeit'}</h1>${formular(a, html`${feld('Name', 'name', a.name, 'text', 'required')}
      <div class="paar">${zahl('Preis in €', 'preis', a.preis, 'required')}${auswahl('Preis gilt', 'einheit', a.einheit, ['pauschal', 'km'])}</div>`)}`;
  },

  geld(j) {
    if (!/^\d{4}$/.test(j)) j = heute().slice(0, 4);
    const u = jahr(daten, j);
    const rechnungen = liste('rechnung').filter(r => r.datum.startsWith(j)).sort((a, b) => b.nummer.localeCompare(a.nummer));
    const steuer = x => einst().mwstAn && html`<small>davon ${euro(x.mwst)} Mehrwertsteuer</small>`;
    const doppelt = doppelteNummern(daten);
    return html`<h1>Geld ${j}</h1>
      ${doppelt.length > 0 && html`<p class="warnung">Die Rechnungsnummer ${doppelt.join(', ')} gibt es doppelt. Das passiert, wenn zwei Geräte schon vor dem Verbinden Rechnungen geschrieben haben. Storniere eine der beiden Rechnungen und erstelle sie neu.</p>`}
      <div class="knoepfe"><a class="knopf zweit" href="#/geld/${+j - 1}">${+j - 1}</a><a class="knopf zweit" href="#/geld/${+j + 1}">${+j + 1}</a></div>
      <table>
        <tr><td>Einnahmen${steuer(u.Einnahme)}</td><td>${euro(u.Einnahme.betrag)}</td></tr>
        <tr><td>Laufende Ausgaben${steuer(u.Ausgabe)}</td><td>${euro(-u.Ausgabe.betrag)}</td></tr>
        <tr class="summe"><td>Übrig</td><td>${euro(u.Einnahme.betrag - u.Ausgabe.betrag)}</td></tr>
        <tr><td>Anschaffungen${steuer(u.Anschaffung)}</td><td>${euro(-u.Anschaffung.betrag)}</td></tr>
      </table>
      <div class="knoepfe"><a class="knopf" href="#/buchung">Ausgabe oder Einnahme eintragen</a>
        <button class="zweit" data-tat="csv" data-jahr="${j}">Für die Steuer speichern</button></div>
      <h2>Rechnungen</h2>${zeilen(rechnungen.map(rechnungZeile), 'Rechnungen erstellst du aus einer Vermietung.')}
      <h2>Alle Buchungen</h2>${zeilen(u.zeilen.toReversed().map(z => [
        `${{ Rechnung: 'dokument', Gerät: 'geraet' }[z.kategorie] ?? 'buchung'}/${z.id}`, z.text || z.kategorie, `${tag(z.datum)}, ${z.kategorie}`,
        euro(z.art === 'Einnahme' ? z.betrag : -z.betrag)]), 'Noch nichts gebucht.')}`;
  },

  buchung(id) {
    const b = eintrag(id, { typ: 'buchung', datum: heute(), art: 'Ausgabe' });
    return html`<h1>${b.text || 'Neue Buchung'}</h1>${formular(b, html`
      <div class="paar">${auswahl('Art', 'art', b.art, ['Ausgabe', 'Einnahme'])}${auswahl('Wofür', 'kategorie', b.kategorie, ['Wartung', 'Reparatur', 'Fahrtkosten', 'Einbehaltene Kaution', 'Sonstiges'])}</div>
      ${feld('Beschreibung', 'text', b.text)}
      <div class="paar">${feld('Datum', 'datum', b.datum, 'date', 'required')}${zahl('Betrag in €', 'betrag', b.betrag, 'required')}${zahl('davon Mehrwertsteuer in €', 'mwst', b.mwst)}</div>`)}`;
  },

  rechnung(vid) {
    const v = daten[vid], q = quelle(vid), schon = gueltige(vid), jetzt = berechne(v, daten, einst());
    const anders = q.typ === 'vertrag' && (q.brutto !== jetzt.brutto || q.mwstSatz !== jetzt.mwstSatz || q.von !== v.von || q.bis !== v.bis);
    return html`<h1>Rechnung an ${v.kunde}</h1>
      ${schon.length > 0 && html`<p class="warnung">Für diese Vermietung gibt es schon Rechnung ${schon.map(r => r.nummer).join(', ')}.</p>`}
      ${anders && html`<p class="warnung">Seit dem Vertrag vom ${tag(q.datum)} hat sich etwas geändert. Die Rechnung nimmt den Vertragspreis (${euro(q.brutto)}), jetzt wären es ${euro(jetzt.brutto)}. Soll der neue Stand gelten, erstelle zuerst einen neuen Vertrag.</p>`}
      <form data-id="${neueId()}" data-typ="rechnung" data-vermietung="${vid}">
        ${feld('Name', 'kunde', v.kunde, 'text', 'required')}${mehrzeilig('Adresse', 'adresse', v.adresse, 'required')}
        <fieldset><legend>Posten${q.mwstSatz > 0 && ' (ohne Mehrwertsteuer)'}</legend><div class="spezielle">${q.posten.map(postenZeile)}</div>
        <div><button type="button" class="zweit" data-tat="posten">Posten hinzufügen</button></div></fieldset>
        <output class="display"></output>
        <div class="knoepfe"><button>Rechnung erstellen</button></div>
        <small>Eine fertige Rechnung lässt sich nicht mehr ändern, nur stornieren.</small>
      </form>`;
  },

  dokument(id) {
    const d = daten[id], istRechnung = d.typ === 'rechnung';
    const titel = istRechnung ? `${d.stornoVon ? 'Stornorechnung' : 'Rechnung'} ${d.nummer}` : 'Mietvertrag';
    document.title = `${titel} ${d.kunde}`; // wird beim PDF zum Dateinamen
    const zahlung = daten[`zahlung-${id}`];
    const stornierbar = istRechnung && !d.stornoVon && !zustand(d).startsWith('storniert');
    return html`<div class="knoepfe nicht-drucken"><button data-tat="drucken">Drucken oder als PDF speichern</button>
        ${stornierbar && html`<button class="weg" data-tat="storno" data-id="${id}">Stornieren</button>`}</div>
      ${istRechnung && html`<form class="nicht-drucken" data-id="zahlung-${id}" data-typ="zahlung"><input type="hidden" name="rechnung" value="${id}">
        <div class="paar">${feld(d.stornoVon ? 'Erstattet am' : 'Bezahlt am', 'datum', zahlung?.datum, 'date')}<button class="zweit">Datum speichern</button></div><p></p></form>`}
      <article class="dokument"><h1>${titel}</h1>
        ${d.stornoVon && html`<p>Storno zu Rechnung ${d.stornoNummer}</p>`}
        <div class="paar"><p class="adresse"><b>${istRechnung ? 'Von' : 'Vermieter'}</b>\n${d.vermieter.name}\n${d.vermieter.adresse}</p>
          <p class="adresse"><b>${istRechnung ? 'An' : 'Mieter'}</b>\n${d.kunde}\n${d.adresse}${d.telefon && `\n${d.telefon}`}</p></div>
        <p>${istRechnung ? html`Rechnungsdatum: ${tag(d.datum)}<br>Steuernummer: ${d.vermieter.steuernummer}<br>` : ''}Mietzeit: ${tag(d.von)} bis ${tag(d.bis)}${d.ort && html`<br>Einsatzort: ${d.ort}`}</p>
        ${postenTabelle(d)}
        ${istRechnung ? html`<p></p>${!d.mwstSatz && html`<p>Gemäß § 19 UStG wird keine Umsatzsteuer berechnet.</p>`}
            ${!d.stornoVon && d.vermieter.bank && html`<p class="adresse">Bankverbindung: ${d.vermieter.bank}</p>`}`
          : html`${d.regeln.map(([t, x]) => html`<section>${t && html`<h2>${t}</h2>`}<p>${x}</p></section>`)}
            <div class="unterschriften"><div>Ort, Datum, Vermieter</div><div>Ort, Datum, Mieter</div></div>`}
      </article>`;
  },

  // Zum Ausdrucken: bei Übergabe und Rückgabe von Hand abhaken und unterschreiben. Wird nicht gespeichert.
  checkliste(id) {
    const v = daten[id], e = einst(), r = berechne(v, daten, e);
    const geraete = v.geraete.map(g => daten[g]).filter(Boolean);
    document.title = `Übergabe-Checkliste ${v.kunde}`;
    const kasten = html`<span class="kasten"></span>`;
    const punkt = (text, linie) => html`<li>${kasten}<span>${text}${linie && html` <span class="schreib"></span>`}</span></li>`;
    return html`<div class="knoepfe nicht-drucken"><button data-tat="drucken">Drucken oder als PDF speichern</button>
        <a class="knopf zweit" href="#/vermietung/${id}">Zurück zur Vermietung</a></div>
      <p class="nicht-drucken"><small>Druck die Liste aus und hake bei Abholung und Rückgabe gemeinsam mit dem Mieter ab. Zubehör trägst du unter „Geräte“ ein.</small></p>
      <article class="dokument checkliste"><h1>Übergabe-Checkliste</h1>
        <div class="paar"><p class="adresse"><b>Vermieter</b>\n${e.name}\n${e.adresse}</p>
          <p class="adresse"><b>Mieter</b>\n${v.kunde}\n${v.adresse}${v.telefon && `\n${v.telefon}`}</p></div>
        <p>Mietzeit: ${tag(v.von)} bis ${tag(v.bis)}${v.ort && html`<br>Einsatzort: ${v.ort}`}</p>
        <table class="pruefliste"><tr><th>Gerät und Zubehör</th><th>Übergabe</th><th>Rückgabe</th></tr>
          ${geraete.map(g => html`<tr><td><b>${g.name}</b>${g.zubehoer && html`<small>${g.zubehoer.split(/\s*[,\n]\s*/).filter(Boolean).join(' · ')}</small>`}</td><td>${kasten}</td><td>${kasten}</td></tr>`)}
        </table>
        <div class="paar">
          <section><h2>Bei der Übergabe</h2><ul class="punkte">
            ${punkt('Alles vollständig, mit Zubehör')}${punkt('Zustand und Funktion gemeinsam geprüft')}
            ${punkt('Vorhandene Schäden unten notiert')}${punkt(`Kaution erhalten (${euro(r.kaution)})`)}</ul></section>
          <section><h2>Bei der Rückgabe</h2><ul class="punkte">
            ${punkt('Alles vollständig zurück')}${punkt('Zustand und Funktion geprüft')}
            ${punkt('Neue Schäden unten notiert')}${punkt('Kaution zurück, einbehalten:', true)}</ul></section>
        </div>
        <h2>Schäden und Bemerkungen</h2>
        <div class="zeilen"><span></span><span></span><span></span></div>
        <div class="unterschriften"><div>Übergabe: Ort, Datum, Vermieter</div><div>Übergabe: Ort, Datum, Mieter</div></div>
        <div class="unterschriften"><div>Rückgabe: Ort, Datum, Vermieter</div><div>Rückgabe: Ort, Datum, Mieter</div></div>
      </article>`;
  },

  einstellungen() {
    const e = einst(), neu = !daten.einstellungen;
    return html`<h1>${neu ? 'Los geht’s' : 'Einstellungen'}</h1>
      ${neu && html`<p>Trag deine Daten ein, sie stehen später auf Vertrag und Rechnung. Du kannst sie jederzeit ändern.</p>`}
      ${formular(e, html`
      <fieldset><legend>Deine Daten für Vertrag und Rechnung</legend>${feld('Name oder Firma', 'name', e.name)}${mehrzeilig('Adresse', 'adresse', e.adresse)}
        <div class="paar">${feld('Steuernummer oder USt-IdNr.', 'steuernummer', e.steuernummer)}${feld('Bankverbindung', 'bank', e.bank)}</div></fieldset>
      <fieldset><legend>Preise</legend>
        <div class="paar">${zahl('Gewinn auf Geräte in %', 'gewinn', e.gewinn)}${zahl('Jeder weitere Tag in %', 'weitererTag', e.weitererTag)}</div>
        <div class="paar">${zahl('Kaution in % vom Kaufpreis', 'kaution', e.kaution)}${zahl('Stundensatz in €', 'stundensatz', e.stundensatz)}</div></fieldset>
      <fieldset><legend>Mehrwertsteuer</legend>
        <label class="haken"><input type="checkbox" name="mwstAn" ${e.mwstAn && 'checked'}><span>Mehrwertsteuer berechnen<small>Aus lassen, wenn du Kleinunternehmer bist.</small></span></label>
        ${zahl('Satz in %', 'mwstSatz', e.mwstSatz)}</fieldset>
      <fieldset><legend>Vertragstext</legend>
        <label>Ein Absatz pro Regel, dazwischen eine Leerzeile. Was vor dem Doppelpunkt steht, wird Überschrift.
          <textarea name="vertrag" class="vorlage" rows="16">${e.vertrag}</textarea></label>
        <small>Platzhalter: {geraete} {preis} {kaution} {rueckgabe} {tagespreis}. Der mitgelieferte Text ist ein Muster ohne Gewähr und keine Rechtsberatung. Lass ihn bei Bedarf prüfen.</small>
        <div><button type="button" class="zweit" data-tat="vorlage">Mustertext wiederherstellen</button></div></fieldset>`)}
      ${!neu && html`
      <h2>Geräte verbinden</h2>
      <p>${konfig ? 'Der Abgleich ist eingeschaltet.' : 'Die Daten liegen nur auf diesem Gerät.'} <a href="#/koppeln">${konfig ? 'Abgleich verwalten' : 'Handy, Tablet und Computer abgleichen'}</a></p>
      <h2>Sicherung</h2>
      <p>${gesichert ? `Letzte Sicherung: ${zeit(gesichert)}.` : 'Noch keine Sicherung gespeichert.'} Die Datei enthält alle deine Daten unverschlüsselt. Bewahre sie sicher auf.</p>
      <div class="knoepfe"><button class="zweit" data-tat="sicherung">Sicherung speichern</button>${sicherungLaden()}</div>
      <h2>Aussehen</h2>${auswahl('Farben (gilt sofort und nur auf diesem Gerät)', 'farben', localStorage.getItem('farben') ?? 'Automatisch', ['Automatisch', 'Hell', 'Dunkel'])}
      <h2>Alle Daten löschen</h2>
      <p>Löscht alles, was LeihFolio auf diesem Gerät gespeichert hat.</p>
      <div class="knoepfe"><button class="weg" data-tat="allesWeg">Alle Daten auf diesem Gerät löschen</button></div>
      <p><small>LeihFolio ${VERSION} · <a href="/versionen">Versionsverlauf</a> · <a href="/">Über die App</a> · <a href="/impressum">Impressum</a> · <a href="/datenschutz">Datenschutz</a></small></p>`}`;
  },

  koppeln(code = '') {
    if (!konfig) {
      return html`<h1>Geräte verbinden</h1>
        <p>Mit dem Abgleich hast du auf Handy, Tablet und Computer dieselben Daten. Sie werden auf dem Gerät verschlüsselt, bevor sie ins Internet gehen. Der Schlüssel bleibt auf deinen Geräten, niemand sonst kann die Daten lesen.</p>
        <h2>Erstes Gerät</h2>
        <p>Schalte den Abgleich auf dem Gerät ein, auf dem deine Daten schon sind.</p>
        <div class="knoepfe"><button data-tat="einschalten">Abgleich einschalten</button></div>
        <h2>Weiteres Gerät</h2>
        <p>Lass dir auf dem ersten Gerät unter „Geräte verbinden“ einen Code anzeigen und tippe ihn hier ein.</p>
        <form data-typ="code"><label>Code<input name="code" value="${code}" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXXX" required></label>
          <div class="knoepfe"><button>Verbinden</button></div></form>`;
    }
    const beispiel = `${heute().slice(0, 4)}-${buchstabe ? `${buchstabe}-` : ''}001`;
    const link = `${location.origin}/app/#/koppeln/${angeboten?.code}`;
    return html`<h1>Geräte verbinden</h1>
      <p>Der Abgleich ist eingeschaltet. Rechnungen von diesem Gerät bekommen Nummern wie ${beispiel}, so kommt keine Nummer doppelt vor.</p>
      ${angeboten && angeboten.bis > Date.now()
        ? html`<div class="hinweis"><p>Code für das neue Gerät:</p><p class="code">${codeAnzeige(angeboten.code)}</p>
          <div class="qr" role="img" aria-label="QR-Code mit dem Link zum Verbinden">${qrBild(link)}</div>
          <p>Gilt bis ${new Date(angeboten.bis).toLocaleTimeString('de-DE', { timeStyle: 'short' })} Uhr und nur einmal. Auf dem neuen Gerät: LeihFolio öffnen, „Mit anderem Gerät verbinden“ wählen und den Code eintippen. Oder den QR-Code mit der Kamera scannen.</p>
          <small>iPhone und iPad: Liegt LeihFolio dort schon auf dem Home-Bildschirm, öffne die App von dort und tipp den Code ein. Der QR-Code öffnet nur Safari, und Safari hat einen eigenen Speicher.</small></div>`
        : html`<div class="knoepfe"><button data-tat="anbieten">Neues Gerät verbinden</button></div>`}
      <h2>Abgleich beenden</h2>
      <p>Die Daten auf diesem Gerät bleiben in beiden Fällen erhalten.</p>
      <div class="knoepfe"><button class="zweit" data-tat="beenden">Nur auf diesem Gerät beenden</button>
        <button class="weg" data-tat="ablageWeg">Gemeinsame Ablage löschen</button></div>
      <small>„Gemeinsame Ablage löschen“ entfernt die verschlüsselten Daten beim Abgleich-Dienst und beendet den Abgleich auf allen Geräten. Ungenutzte Ablagen werden nach 12 Monaten ohnehin gelöscht.</small>`;
  },
};

const speziellZeile = s => html`<div class="speziell"><label>Arbeit<input value="${s.text}"></label>
  <label>Std.<input type="number" min="0" step="any" inputmode="decimal" value="${s.stunden}"></label>
  <label>€/Std.<input type="number" min="0" step="any" inputmode="decimal" value="${s.satz}"></label></div>`;
const postenZeile = p => html`<div class="posten"><input aria-label="Text" value="${p.text}"><input aria-label="Betrag in €" type="number" step="0.01" value="${p.betrag}"></div>`;
const eingaben = (form, klasse) => [...form.querySelectorAll(klasse)].map(z => [...z.querySelectorAll('input')].map(i => i.value));

// Was im Vertrag vereinbart wurde, gilt auch für die Rechnung
const quelle = vid => liste('vertrag').filter(d => d.vermietung === vid).sort(neuste)[0] ?? berechne(daten[vid], daten, einst());

const gueltige = vid => liste('rechnung').filter(r => r.vermietung === vid && !r.stornoVon && !zustand(r).startsWith('storniert'));

function liesVermietung(form) {
  const v = { id: form.dataset.id, typ: 'vermietung', ...werte(form), arbeiten: {} };
  v.geraete = [...form.querySelectorAll('[data-geraet]:checked')].map(x => x.dataset.geraet);
  for (const x of form.querySelectorAll('[data-arbeit]')) {
    const menge = x.type === 'checkbox' ? +x.checked : num(x.value);
    if (menge) v.arbeiten[x.dataset.arbeit] = menge;
  }
  v.speziell = eingaben(form, '.speziell').map(([text, stunden, satz]) => ({ text, stunden: num(stunden), satz: num(satz) })).filter(s => s.text || s.stunden);
  return v;
}

function liesRechnung(form) {
  const q = quelle(form.dataset.vermietung);
  const posten = eingaben(form, '.posten').map(([text, betrag]) => ({ text, betrag: num(betrag) })).filter(p => p.text || p.betrag);
  const s = summe(posten, q.mwstSatz);
  // Unveränderte Posten: exakt der vereinbarte Endpreis, ohne Rundungs-Cent
  return { posten, mwstSatz: q.mwstSatz, ...(s.netto === q.netto ? { netto: q.netto, mwst: q.mwst, brutto: q.brutto } : s) };
}

function rechneMit(form) {
  if (form.dataset.typ === 'rechnung') form.querySelector('output').innerHTML = html`<span>Gesamt</span><strong>${euro(liesRechnung(form).brutto)}</strong>`;
  if (form.dataset.typ !== 'vermietung') return;
  const v = liesVermietung(form), r = berechne(v, daten, einst());
  form.bis.min = form.von.value;
  (form.querySelector('[data-geraet]') ?? form.kunde).setCustomValidity(v.geraete.length ? '' : 'Wähle mindestens ein Gerät aus.');
  form.querySelector('.warnung').textContent = konflikte(v, daten).map(o => `Schon vermietet an ${o.kunde}: ${tag(o.von)} bis ${tag(o.bis)}.`).join(' ');
  form.querySelector('.aufstellung').innerHTML = postenTabelle(r);
  form.wunschpreis.placeholder = euro(r.vorschlag);
  form.querySelector('output').innerHTML = html`<span>Kaution<br>${euro(r.kaution)}</span><strong>${euro(r.brutto)}</strong>`;
}

async function vertragErstellen(v) {
  const e = einst(), r = berechne(v, daten, e), id = neueId();
  const geraete = v.geraete.map(g => daten[g]?.name).filter(Boolean).join(', ');
  await sichern({
    id, typ: 'vertrag', vermietung: v.id, datum: heute(), vermieter: { name: e.name, adresse: e.adresse },
    kunde: v.kunde, adresse: v.adresse, telefon: v.telefon, ort: v.ort, von: v.von, bis: v.bis, ...r,
    regeln: regeln(e.vertrag, { geraete, preis: euro(r.brutto), kaution: euro(r.kaution), rueckgabe: tag(v.bis), tagespreis: euro(r.tagespreis) }),
  });
  location.replace(`#/dokument/${id}`);
}

// Rechnungen entstehen auf dem Gerät. Jedes gekoppelte Gerät hat einen eigenen Buchstaben in der Nummer.
async function rechnungErstellen(r) {
  if (konfig) await abgleich(); // neueste Rechnungen der anderen Geräte holen, wenn möglich
  if (!daten[r.id] && !r.stornoVon) {
    const schon = gueltige(r.vermietung).map(x => x.nummer).join(', ');
    if (!confirm(schon ? `Für diese Vermietung gibt es schon Rechnung ${schon}. Trotzdem noch eine erstellen?`
      : 'Rechnung jetzt fertigstellen? Danach lässt sie sich nur noch stornieren.')) return;
  }
  const fertig = rechnung(r, daten, { buchstabe, heute: heute(), jetzt: Date.now() });
  await uebernehmen({ [fertig.id]: fertig });
  planeAbgleich();
  location.replace(`#/dokument/${fertig.id}`);
}

async function codeVerwenden(form) {
  const code = codeNormal(form.code.value);
  if (!codeGueltig(code)) return melde('Der Code hat 8 Zeichen, zum Beispiel 7KQ2-M9XA. Prüf bitte die Eingabe.');
  const eigene = liste('rechnung');
  if (eigene.length && !confirm(`Auf diesem Gerät gibt es schon ${eigene.length === 1 ? 'eine Rechnung' : `${eigene.length} Rechnungen`}. `
    + 'Ihre Nummern können mit denen des anderen Geräts doppelt vorkommen.\n\nBesser: Schalte den Abgleich auf diesem Gerät ein und tippe den Code auf dem anderen Gerät ein.\n\nTrotzdem verbinden?')) return;
  let antwort;
  try {
    antwort = await codeEinloesen({ code, senden });
  } catch (f) {
    return melde(keineVerbindung(f));
  }
  // Einstellungen der Gruppe haben Vorrang vor dem, was hier vielleicht schon eingetragen war
  if (daten.einstellungen) {
    daten = { ...daten, einstellungen: { ...daten.einstellungen, geaendert: 1 } };
    await schreibe([daten.einstellungen]);
  }
  buchstabe = antwort.buchstabe ?? '';
  await setzeMeta('buchstabe', buchstabe);
  await setzeMeta('abgleich', antwort.konfig);
  konfig = antwort.konfig;
  kanal?.postMessage('abgleich');
  await abgleich();
  location.replace('#/vermietungen');
  setTimeout(() => melde('Verbunden. Die Daten der anderen Geräte sind da.', true));
}

// ---------- Bedienung ----------
function gehe(ziel) {
  if (location.hash === ziel) zeige(); else location.replace(ziel);
}

addEventListener('submit', async ev => {
  ev.preventDefault();
  const form = ev.target, { id, typ, vermietung } = form.dataset, e = einst();
  const fehlt = (felder, wofuer) => felder.some(f => !e[f]) && (melde(`Trage zuerst in den Einstellungen deine Daten für ${wofuer} ein.`), true);
  if (typ === 'code') return codeVerwenden(form);
  if (typ === 'vermietung') {
    const v = liesVermietung(form), weiter = ev.submitter?.value;
    await sichern(v);
    if (weiter === 'vertrag') return fehlt(['name', 'adresse'], 'den Vertrag') || vertragErstellen(v);
    if (weiter === 'rechnung') return location.replace(`#/rechnung/${id}`);
    return gehe('#/vermietungen');
  }
  if (typ === 'rechnung') {
    if (fehlt(['name', 'adresse', 'steuernummer'], 'die Rechnung')) return;
    const { von, bis, ort } = { ...daten[vermietung], ...quelle(vermietung) };
    const { name, adresse, steuernummer, bank } = e;
    return rechnungErstellen({ id, vermietung, von, bis, ort, vermieter: { name, adresse, steuernummer, bank }, ...werte(form), ...liesRechnung(form) });
  }
  await sichern({ ...(typ === 'einstellungen' ? daten.einstellungen : {}), id, typ, ...werte(form) });
  gehe({ geraet: '#/geraete', arbeit: '#/geraete', buchung: '#/geld', einstellungen: '#/vermietungen' }[typ] ?? location.hash);
});

const taten = {
  drucken: () => print(),
  speziell: k => neueZeile(k, speziellZeile({ satz: einst().stundensatz })),
  posten: k => neueZeile(k, postenZeile({})),
  async loeschen(k) {
    const { id, typ } = k.form.dataset;
    if (!confirm(typ === 'geraet' ? 'Gerät löschen? Es verschwindet auch aus der Jahresübersicht.' : 'Wirklich löschen?')) return;
    await sichern({ ...daten[id], geloescht: true });
    gehe({ vermietung: '#/vermietungen', buchung: '#/geld' }[typ] ?? '#/geraete');
  },
  storno: k => confirm('Rechnung stornieren? Das lässt sich nicht zurücknehmen.') && rechnungErstellen({ id: `storno-${k.dataset.id}`, stornoVon: k.dataset.id }),
  csv: k => laden(csv(jahr(daten, k.dataset.jahr).zeilen), 'text/csv', `LeihFolio-${k.dataset.jahr}.csv`),
  ics(k) {
    const v = k.dataset.id ? [daten[k.dataset.id]] : liste('vermietung').filter(x => x.bis >= heute());
    if (!v.length) return melde('Es gibt keine anstehenden Vermietungen.');
    laden(kalenderDatei(v, daten), 'text/calendar', k.dataset.id ? `Vermietung ${v[0].kunde}.ics` : 'LeihFolio-Termine.ics');
  },
  vorlage(k) {
    k.form.vertrag.value = VERTRAG;
    getippt = true;
  },
  async sicherung() {
    laden(JSON.stringify({ app: 'LeihFolio', format: FORMAT, erstellt: new Date().toISOString(), eintraege: Object.values(daten) }),
      'application/json', `LeihFolio-Sicherung-${heute()}.json`);
    gesichert = Date.now();
    await setzeMeta('gesichert', gesichert);
    if (!getippt) zeige();
  },
  async einschalten() {
    try {
      konfig = await einschalten({ senden, buchstabe });
    } catch (f) {
      return melde(keineVerbindung(f));
    }
    await setzeMeta('abgleich', konfig);
    kanal?.postMessage('abgleich');
    await abgleich();
    melde('Abgleich eingeschaltet. Jetzt kannst du weitere Geräte verbinden.', true);
    zeige();
  },
  async anbieten() {
    try {
      angeboten = { code: await codeAnbieten({ konfig, senden }), bis: Date.now() + 15 * 60e3 };
    } catch (f) {
      return melde(keineVerbindung(f));
    }
    zeige();
  },
  async beenden() {
    if (!confirm('Abgleich auf diesem Gerät beenden? Die Daten bleiben hier gespeichert, Änderungen kommen aber nicht mehr bei den anderen Geräten an.')) return;
    await abmelden();
  },
  async ablageWeg() {
    if (!confirm('Gemeinsame Ablage löschen? Der Abgleich endet dann auf allen Geräten. Was auf den Geräten gespeichert ist, bleibt.')) return;
    try {
      await gruppeLoeschen({ konfig, senden });
    } catch (f) {
      if (f.status !== 403) return melde(keineVerbindung(f));
    }
    await abmelden();
  },
  async allesWeg() {
    if (!confirm('Wirklich alle Daten auf diesem Gerät löschen? Das lässt sich nicht rückgängig machen. Speichere vorher eine Sicherung, wenn du sie noch brauchst.')) return;
    kanal?.postMessage('geloescht');
    await allesLoeschen();
    localStorage.removeItem('farben');
    location.replace('#/');
    location.reload();
  },
};

async function abmelden() {
  await setzeMeta('abgleich', undefined);
  konfig = undefined;
  angeboten = undefined;
  kanal?.postMessage('abgleich');
  stand();
  zeige();
}

function neueZeile(knopf, inhalt) {
  const ziel = knopf.closest('fieldset').querySelector('.spezielle');
  getippt = true;
  ziel.insertAdjacentHTML('beforeend', inhalt);
  ziel.lastElementChild.querySelector('input').focus();
}
addEventListener('click', ev => {
  const k = ev.target.closest('[data-tat]');
  if (k) taten[k.dataset.tat](k);
});
addEventListener('input', ev => { getippt = true; if (ev.target.form) rechneMit(ev.target.form); });

addEventListener('change', async ev => {
  if (ev.target.name === 'farben') {
    localStorage.setItem('farben', ev.target.value);
    farben();
  }
  if (ev.target.matches('[data-laden]')) {
    const datei = ev.target.files[0];
    ev.target.value = '';
    if (!datei) return;
    let neu;
    try {
      neu = sicherungLesen(await datei.text());
    } catch (f) {
      return melde(f instanceof SyntaxError ? 'Das ist keine Sicherung von LeihFolio.' : f.message);
    }
    const anzahl = await uebernehmen(neu);
    planeAbgleich();
    melde(anzahl ? `Sicherung geladen: ${anzahl} Einträge übernommen.` : 'Die Sicherung enthält nichts Neueres als dieses Gerät.', true);
    gehe('#/vermietungen');
  }
});

function zeige() {
  getippt = false;
  const [name, ...rest] = location.hash.slice(2).split('/');
  const id = rest.join('/');
  let ansicht = ansichten[name] && name !== 'willkommen' ? name : 'vermietungen';
  if (!daten.einstellungen && !['einstellungen', 'koppeln'].includes(ansicht)) ansicht = 'willkommen';
  const bereich = { vermietung: 'vermietungen', rechnung: 'vermietungen', dokument: 'vermietungen', checkliste: 'vermietungen', geraet: 'geraete', arbeit: 'geraete', buchung: 'geld', koppeln: 'einstellungen' }[ansicht] ?? ansicht;
  document.title = 'LeihFolio';
  $('main').innerHTML = ['dokument', 'rechnung', 'checkliste'].includes(ansicht) && !daten[id]
    ? html`<p>Diesen Eintrag gibt es auf diesem Gerät nicht.</p>` : ansichten[ansicht](id || undefined);
  for (const a of document.querySelectorAll('nav a')) a.ariaCurrent = a.hash === `#/${bereich}` ? 'page' : null;
  const form = $('main form');
  if (form) rechneMit(form);
}

addEventListener('hashchange', () => {
  $('#meldung').textContent = '';
  zeige();
  scrollTo(0, 0);
  if (konfig && Date.now() - num(versucht) > 15_000) abgleich();
});
addEventListener('focus', abgleich);
addEventListener('online', abgleich);
document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && abgleich());
setInterval(() => document.visibilityState === 'visible' && abgleich(), 120_000);

kanal?.addEventListener('message', async ({ data }) => {
  if (data === 'geloescht') return setTimeout(() => location.reload(), 500);
  if (data === 'abgleich') {
    konfig = await meta('abgleich');
    buchstabe = await meta('buchstabe') ?? '';
    stand();
  }
  daten = mische(daten, await alle());
  if (!getippt) zeige();
});

async function start() {
  try {
    daten = await alle();
    konfig = await meta('abgleich');
    buchstabe = await meta('buchstabe') ?? '';
    zuletzt = await meta('zuletzt');
    gesichert = await meta('gesichert');
  } catch {
    $('main').innerHTML = html`<h1>Speichern nicht möglich</h1><p>Dieser Browser lässt LeihFolio nichts speichern. Das passiert oft in einem privaten Fenster. Öffne LeihFolio bitte in einem normalen Fenster.</p>`;
    return;
  }
  stand();
  zeige();
  abgleich();
  navigator.serviceWorker?.register('sw.js');
  navigator.storage?.persist?.();
}
start();
