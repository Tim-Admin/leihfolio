// Verschlüsselung für den Abgleich. Alles passiert im Gerät, der Schlüssel verlässt es nie im Klartext.
const kodiere = new TextEncoder(), dekodiere = new TextDecoder();
const subtle = () => globalThis.crypto.subtle;

export function b64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}
export const ausB64 = s => Uint8Array.from(atob(s.replaceAll('-', '+').replaceAll('_', '/')), z => z.charCodeAt(0));
export const zufall = n => globalThis.crypto.getRandomValues(new Uint8Array(n));

// Aus dem einen geheimen Schlüssel werden drei getrennte abgeleitet: Daten, Kennungen, Zugang zum Abgleich
export async function schluessel(roh) {
  const basis = await subtle().importKey('raw', ausB64(roh), 'HKDF', false, ['deriveKey', 'deriveBits']);
  const art = info => ({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: kodiere.encode(`leihfolio-${info}`) });
  return {
    daten: await subtle().deriveKey(art('daten'), basis, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']),
    kennung: await subtle().deriveKey(art('kennung'), basis, { name: 'HMAC', hash: 'SHA-256', length: 256 }, false, ['sign']),
    zugang: b64(new Uint8Array(await subtle().deriveBits(art('zugang'), basis, 256))),
  };
}

// Die ID eines Eintrags wird unkenntlich, bleibt aber für dieselbe Gruppe immer gleich
export const kennung = async (s, id) => b64(new Uint8Array(await subtle().sign('HMAC', s.kennung, kodiere.encode(id)))).slice(0, 32);

async function verschluesseln(key, inhalt, zusatz) {
  const iv = zufall(12);
  const geheim = new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv, additionalData: kodiere.encode(zusatz) }, key, kodiere.encode(JSON.stringify(inhalt))));
  const alles = new Uint8Array(12 + geheim.length);
  alles.set(iv);
  alles.set(geheim, 12);
  return b64(alles);
}
async function entschluesseln(key, text, zusatz) {
  const b = ausB64(text);
  return JSON.parse(dekodiere.decode(await subtle().decrypt({ name: 'AES-GCM', iv: b.subarray(0, 12), additionalData: kodiere.encode(zusatz) }, key, b.subarray(12))));
}
// Die Kennung ist mit eingerechnet: Ein Eintrag lässt sich nicht unbemerkt unter eine andere Kennung schieben
export const verschluessele = (s, k, eintrag) => verschluesseln(s.daten, eintrag, k);
export const entschluessele = (s, k, text) => entschluesseln(s.daten, text, k);

export const neueGruppe = () => ({ gruppe: b64(zufall(16)), schluessel: b64(zufall(32)) });

// ---------- Koppeln mit Code ----------
// 8 Zeichen ohne leicht verwechselbare (0, O, 1, I), 40 Bit. Gilt 15 Minuten und nur einmal.
const ZEICHEN = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
export const neuerCode = () => [...zufall(8)].map(b => ZEICHEN[b & 31]).join('');
export const codeNormal = c => String(c).toUpperCase().replace(/[^0-9A-Z]/g, '').replaceAll('O', '0').replaceAll('I', '1');
export const codeGueltig = c => c.length === 8 && [...c].every(z => ZEICHEN.includes(z));
export const codeAnzeige = c => `${c.slice(0, 4)}-${c.slice(4)}`;

// Aus dem Code entstehen eine Ablage-Nummer (sieht der Server) und ein Schlüssel (sieht nur das Gerät).
// Die langsame Ableitung macht Durchprobieren aller Codes aussichtslos.
export async function codeSchluessel(code) {
  const basis = await subtle().importKey('raw', kodiere.encode(code), 'PBKDF2', false, ['deriveBits']);
  const bits = new Uint8Array(await subtle().deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: kodiere.encode('leihfolio-kopplung'), iterations: 300000 }, basis, 512));
  return {
    ablage: b64(bits.subarray(0, 32)),
    key: await subtle().importKey('raw', bits.subarray(32), 'AES-GCM', false, ['encrypt', 'decrypt']),
  };
}
export const verpacke = (cs, inhalt) => verschluesseln(cs.key, inhalt, 'kopplung');
export const auspacken = (cs, text) => entschluesseln(cs.key, text, 'kopplung');
