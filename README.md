# LeihFolio

Kostenlose App für kleine Vermietungen: Mietpreis ausrechnen, Mietvertrag, Übergabe-Checkliste und Rechnung schreiben, Kalender und Einnahmen im Blick.

**Zur App:** https://leihfolio.mediastreamingserver.xyz

## So funktioniert es

- **Daten auf dem Gerät.** Alles liegt im Browser-Speicher (IndexedDB). Kein Konto, keine Cookies, kein Tracking.
- **Installierbar.** Eine Web-App (PWA): auf den Startbildschirm legen, läuft auch ohne Internet.
- **Abgleich, wenn gewünscht.** Mehrere Geräte bilden eine Gruppe. Jeder Eintrag wird auf dem Gerät mit AES-256-GCM verschlüsselt. Der Server (Cloudflare Pages Function mit D1) speichert nur unlesbare Daten und kennt den Schlüssel nicht. Ein neues Gerät kommt über einen 8-stelligen Code dazu, der 15 Minuten und nur einmal gilt.
- **Rechnungsnummern ohne Server.** Das erste Gerät nummeriert `2026-001`, `2026-002` … Jedes weitere Gerät bekommt beim Verbinden einen Buchstaben (`2026-B-001`). So entstehen auch offline keine doppelten Nummern.

## Aufbau

| Ordner / Datei | Inhalt |
|---|---|
| `site/` | Website (Startseite, Impressum, Datenschutz) |
| `site/app/` | Die App: `app.js` (Oberfläche), `logik.js` (Rechnen), `speicher.js` (IndexedDB), `krypto.js` (Verschlüsselung), `abgleich.js` (Abgleich) |
| `functions/api/abgleich.js` | Der verschlüsselte Speicher für den Abgleich |
| `schema.sql` | Tabellen der D1-Datenbank |
| `test/` | Tests (`npm test`), der Abgleich läuft dort gegen eine nachgebaute D1-Datenbank |

## Selbst starten

Voraussetzung: Node.js 22.5 oder neuer.

```
npm install
npm test
npm run datenbank-lokal
npm run dev
```

Dann http://localhost:8788 öffnen.

## Hinweise

Der mitgelieferte Vertragstext ist ein Muster ohne Gewähr und keine Rechtsberatung.

Der QR-Code wird mit [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) von Kazuhiko Arase erzeugt (MIT-Lizenz).

## Lizenz

MIT, siehe [LICENSE](LICENSE).
