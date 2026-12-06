// Daten im Gerät (IndexedDB). Einträge unter ihrer ID, dazu kleine Werte unter „meta“.
const NAME = 'leihfolio';
let offen;

function oeffne() {
  return offen ??= new Promise((ok, fehler) => {
    const r = indexedDB.open(NAME, 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore('eintraege', { keyPath: 'id' });
      r.result.createObjectStore('meta');
    };
    r.onsuccess = () => {
      // Ein anderes Fenster will alles löschen: loslassen, sonst bleibt es hängen
      r.result.onversionchange = () => { r.result.close(); offen = null; };
      ok(r.result);
    };
    r.onerror = () => fehler(r.error);
    r.onblocked = () => fehler(new Error('Der Speicher ist in einem anderen Fenster blockiert.'));
  });
}

async function vorgang(ablage, art, tat) {
  const db = await oeffne();
  return new Promise((ok, fehler) => {
    const t = db.transaction(ablage, art);
    const anfrage = tat(t.objectStore(ablage));
    t.oncomplete = () => ok(anfrage?.result);
    t.onerror = t.onabort = () => fehler(t.error ?? new Error('Speichern fehlgeschlagen.'));
  });
}

export const alle = async () => Object.fromEntries((await vorgang('eintraege', 'readonly', s => s.getAll())).map(e => [e.id, e]));
export const schreibe = eintraege => eintraege.length ? vorgang('eintraege', 'readwrite', s => { for (const e of eintraege) s.put(e); }) : null;
export const meta = name => vorgang('meta', 'readonly', s => s.get(name));
export const setzeMeta = (name, wert) => vorgang('meta', 'readwrite', s => wert === undefined ? s.delete(name) : s.put(wert, name));

export async function allesLoeschen() {
  (await oeffne()).close();
  offen = null;
  await new Promise((ok, fehler) => {
    const r = indexedDB.deleteDatabase(NAME);
    r.onsuccess = ok;
    r.onerror = () => fehler(r.error);
    r.onblocked = () => fehler(new Error('Bitte erst alle anderen Fenster von LeihFolio schließen.'));
  });
}
