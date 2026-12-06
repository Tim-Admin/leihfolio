// Abgleich mehrerer Geräte über den verschlüsselten Speicher bei Cloudflare (functions/api/abgleich.js).
// Ohne Oberfläche, damit test/abgleich.test.mjs ihn mit zwei Test-Geräten durchspielen kann.
import { UNVERAENDERLICH, mische } from './logik.js';
import * as k from './krypto.js';

const PAKET = 400_000; // so viele Zeichen höchstens je Anfrage, die Grenze am Server ist 1 MB

const schluesselSpeicher = new Map();
const schluesselFuer = roh => schluesselSpeicher.get(roh) ?? schluesselSpeicher.set(roh, k.schluessel(roh)).get(roh);

// konfig: { gruppe, schluessel, seit, gesendet: { id: geaendert } }
// senden(inhalt) schickt an /api/abgleich und gibt die Antwort zurück oder wirft einen Fehler
export async function gleicheAb({ konfig, daten, senden }) {
  const s = await schluesselFuer(konfig.schluessel);
  const gesendet = { ...konfig.gesendet };
  let seit = konfig.seit ?? 0;

  const offen = Object.values(daten).filter(e => gesendet[e.id] !== e.geaendert);
  const pakete = [[]];
  let groesse = 0;
  for (const e of offen) {
    const kenn = await k.kennung(s, e.id);
    const eintrag = { k: kenn, g: e.geaendert, u: UNVERAENDERLICH.includes(e.typ) ? 1 : 0, d: await k.verschluessele(s, kenn, e) };
    if (groesse + eintrag.d.length > PAKET && pakete.at(-1).length) { pakete.push([]); groesse = 0; }
    pakete.at(-1).push([e, eintrag]);
    groesse += eintrag.d.length;
  }

  let neu = {};
  for (const paket of pakete) {
    const antwort = await senden({ aktion: 'abgleich', gruppe: konfig.gruppe, zugang: s.zugang, seit, eintraege: paket.map(([, x]) => x) });
    for (const [e] of paket) gesendet[e.id] = e.geaendert;
    for (const x of antwort.eintraege) {
      const e = await k.entschluessele(s, x.k, x.d);
      neu = mische(neu, { [e.id]: e });
    }
    seit = antwort.stand;
  }
  // Was ankam und hier nicht von etwas Neuerem überholt ist, muss nicht wieder hoch
  const zusammen = mische(daten, neu);
  for (const e of Object.values(neu)) if (zusammen[e.id] === e) gesendet[e.id] = e.geaendert;
  return { neu, konfig: { ...konfig, seit, gesendet } };
}

export async function einschalten({ senden, buchstabe }) {
  const g = k.neueGruppe();
  const s = await schluesselFuer(g.schluessel);
  await senden({ aktion: 'anlegen', gruppe: g.gruppe, zugang: s.zugang, buchstabe });
  return { ...g, seit: 0, gesendet: {} };
}

export async function codeAnbieten({ konfig, senden }) {
  const code = k.neuerCode();
  const cs = await k.codeSchluessel(code);
  const s = await schluesselFuer(konfig.schluessel);
  await senden({ aktion: 'anbieten', gruppe: konfig.gruppe, zugang: s.zugang, ablage: cs.ablage,
    d: await k.verpacke(cs, { gruppe: konfig.gruppe, schluessel: konfig.schluessel }) });
  return code;
}

// Gibt die Einstellungen für den Abgleich und den Buchstaben dieses Geräts zurück
export async function codeEinloesen({ code, senden }) {
  const cs = await k.codeSchluessel(code);
  const antwort = await senden({ aktion: 'koppeln', ablage: cs.ablage });
  const { gruppe, schluessel } = await k.auspacken(cs, antwort.d);
  return { konfig: { gruppe, schluessel, seit: 0, gesendet: {} }, buchstabe: antwort.buchstabe };
}

export async function gruppeLoeschen({ konfig, senden }) {
  const s = await schluesselFuer(konfig.schluessel);
  await senden({ aktion: 'loeschen', gruppe: konfig.gruppe, zugang: s.zugang });
}
