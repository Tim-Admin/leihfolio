# Hinweise für die Arbeit an LeihFolio

## Name und Versionsverlauf
Der Name „LeihFolio“ wird seit dem 2026-12-06 genutzt. Der Verlauf dient als Nachweis dafür, deshalb:
- Den Namen überall gleich schreiben: „LeihFolio“ (großes L und F, ein Wort).
- Git-Verlauf, Tags und Releases nie löschen oder umschreiben (kein `push --force`, kein `rebase` auf `main`).
- Kein ™ oder ® verwenden, solange keine Marke eingetragen ist.

## Neue Version veröffentlichen
1. Versionsnummer erhöhen in `package.json`, `site/app/app.js` (`VERSION`) und im Fuß von `site/*.html`.
2. Eintrag mit Datum oben in `CHANGELOG.md` und `site/versionen.html`.
3. `npm test`, dann `node node_modules/wrangler/bin/wrangler.js pages deploy --branch main`.
4. Commit und `git push`, dann Tag `vX.Y.Z` setzen, pushen und auf GitHub ein Release mit dem Text aus `CHANGELOG.md` anlegen.
5. Schnappschuss im Internet Archive (`https://web.archive.org/save/…`) von Startseite, `/versionen` und der Release-Seite.

## Sonst
- Wird das Logo geändert, die Bild-Adressen `?v=2` überall eine Zahl höher setzen (Browser halten Bilder bis zu 4 Stunden).
- `docs/` bleibt lokal (steht in `.gitignore`).
