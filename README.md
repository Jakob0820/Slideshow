# Diashow

Spielt Fotos und Videos als Diashow mit eigener Musik ab, auf Mac und Windows.

## Installieren

Unter „Releases“ die passende Datei herunterladen:

| Rechner                   | Datei                 |
| ------------------------- | --------------------- |
| Windows 10 und 11         | `Diashow-…-Setup.exe` |
| Mac mit Apple-Chip (M1 …) | `Diashow-…-arm64.dmg` |
| Mac mit Intel-Prozessor   | `Diashow-…-x64.dmg`   |

**Windows:** Die Datei starten, Diashow installiert und öffnet sich dann von selbst. Weil sie nicht signiert
ist, warnt Windows vorher: „Weitere Informationen“, dann „Trotzdem ausführen“.

**Mac:** Die Datei öffnen und Diashow in „Programme“ ziehen. Beim ersten Start blockiert macOS die App, weil
sie nicht von Apple geprüft ist. Dann in den Systemeinstellungen unter „Datenschutz & Sicherheit“ auf
„Dennoch öffnen“ klicken.

## Bedienung

Fotos, Videos, Musik oder ganze Ordner in eine Diashow ziehen oder über die Knöpfe auswählen.
Die Reihenfolge änderst du durch Ziehen (oder mit Alt + Pfeiltasten).

**Startbild:** Klick auf ein Bild, dann auf „Abspielen“. Ohne Auswahl beginnt die Diashow beim ersten
Bild, das noch kein Fenster zeigt.

**Mehrere Bildschirme:** „Abspielen“ öffnet jedes Mal ein weiteres Fenster mit derselben Diashow. Alle
Fenster wechseln gleichzeitig zur selben Musik und zeigen verschiedene Bilder. Jedes neue Fenster füllt
einen freien Bildschirm, den mit dem Editor zuletzt. Sind alle belegt, öffnet es sich als normales
Fenster. Endet ein Video, wartet sein letztes Bild auf den nächsten gemeinsamen Wechsel. Ohne „Am Ende
von vorn beginnen“ endet alles, sobald jedes Fenster einmal beim letzten Bild war. Der Editor muss offen
bleiben, darf aber verdeckt oder minimiert sein.

| Taste                     | Während der Diashow                 |
| ------------------------- | ----------------------------------- |
| Leertaste                 | Pause und weiter, in allen Fenstern |
| Pfeil rechts, Pfeil links | Vor, zurück, in allen Fenstern      |
| Esc                       | Dieses Fenster schließen            |

Bewegst du die Maus, erscheint eine Leiste mit denselben Funktionen, einem Knopf für das
Vollbild und einem Regler für die Lautstärke der Musik. Die App merkt sich die Einstellung für diese Diashow.

Jedes Foto wird langsam größer, von 100 % auf 110 %, bis das nächste Bild zu sehen ist.
Füllt ein Foto oder Video den Bildschirm nicht ganz, ist es dahinter noch einmal verschwommen zu sehen.

**Foto bearbeiten:** Wählst du eine einzelne Datei aus, öffnet sich das Bearbeiten sofort, sonst über den
Stift unter dem Bild. Die Leinwand hat das Format des Bildschirms, auf dem die App gerade liegt. Dort
kannst du das Foto verschieben, vergrößern, drehen, zuschneiden und weitere Bilder dazulegen. Zum Drehen
ziehst du außen neben einer Ecke. Ein Klick neben die Bilder hebt die Auswahl auf. Die Liste „Ebenen“ zeigt, was über was liegt, oben ist vorn. Umsortieren
geht durch Ziehen.

| Taste                    | Beim Bearbeiten eines Fotos                          |
| ------------------------ | ---------------------------------------------------- |
| Pfeiltasten              | Verschieben, mit Umschalttaste in größeren Schritten |
| Plus, Minus oder Mausrad | Größer, kleiner                                      |
| Entf                     | Weiteres Bild von der Leinwand entfernen             |
| Cmd+Z oder Strg+Z        | Rückgängig                                           |

**Video kürzen:** Zieh die beiden Griffe unter dem Video an den gewünschten Anfang und das Ende. Mit den
Pfeiltasten geht es in Schritten von 0,1 Sekunden.

**Bilder mit Übergang wechseln:** Mit diesem Schalter blenden die Bilder weich ineinander über, so lange
wie darunter eingestellt. Ohne ihn erscheint das nächste Bild sofort.

**Bilder im Takt wechseln:** Mit diesem Schalter folgen die Bilder der Musik. Die eingestellte
Anzeigedauer ist dann ein Richtwert: Gewechselt wird am nächsten passenden Taktanfang oder dort, wo
sich die Musik deutlich ändert. Lieder ohne klaren Takt und Stücke über 30 Minuten laufen mit der
festen Anzeigedauer.

**Zufällige Reihenfolge:** Mit diesem Schalter ist das nächste Bild ein beliebiges aus der Diashow. Keines
kommt wieder, bevor alle zu sehen waren, auch nicht in einem anderen Fenster. Mit „Am Ende von vorn
beginnen“ wird danach neu gemischt. Ohne Startbild ist auch das erste Bild zufällig. „Pfeil links“ führt zu dem Bild, das vorher zu sehen war.

**Musik von YouTube:** Link unter „Musik hinzufügen“ einfügen. Die App speichert das Lied als M4A in ihrem
Datenordner. Das nötige Programm [yt-dlp](https://github.com/yt-dlp/yt-dlp) ist in der Installation enthalten.

**Formate:** JPG, PNG, WebP, GIF, HEIC, MP4, MOV, M4V, WebM, MP3, M4A, WAV, FLAC, OGG.
Ob ein Video läuft, hängt auch vom Rechner ab. Der Editor markiert, was nicht geht.

Die App merkt sich nur, wo deine Dateien liegen. Verschiebst oder löschst du eine Datei,
fehlt sie in der Diashow. Deine Originale verändert die App nie.

## Neue Version veröffentlichen

GitHub baut die Installationsdateien für Mac und Windows selbst und stellt sie unter „Releases“ bereit,
sobald ein Versions-Tag hochgeladen wird:

1. Die neue Nummer mit `npm version 1.14.0` setzen. Das legt auch den passenden Tag `v1.14.0` an.
2. `git push --follow-tags`

Vorher laufen die Tests, und jede App wird einmal gestartet, unter Windows aus dem installierten Setup.
Schlägt etwas fehl, erscheint kein Release. Unter „Actions“ lässt sich der Ablauf auch von Hand starten, dann
entstehen nur die Dateien und kein Release.

**Wenn YouTube-Links nicht mehr gehen:** YouTube ändert sich oft, dann hilft meist ein neueres yt-dlp.
`npm run tools -- --update` stellt auf die neueste Version um. Danach `scripts/tools.json` mit übernehmen und
eine neue Version veröffentlichen.

## Installationsdatei selbst bauen

Du brauchst [Node.js](https://nodejs.org) 24 oder neuer. Nach `npm install` liegen die Dateien im Ordner
`dist`:

- `npm run build:mac` baut die `.dmg` für den eigenen Mac.
- `npm run build:win` baut das Setup für Windows, auch auf einem Mac.

## Entwickeln

- `npm run dev` startet die App und übernimmt Änderungen sofort.
- `npm test` führt die Tests aus, `npm run lint` und `npm run typecheck` prüfen den Code.
