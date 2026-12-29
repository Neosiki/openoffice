# Slides: Präsentationen

Slides ist der Präsentations-Editor: Er öffnet und speichert .pptx-Dateien.

**Überprüfen → Kennwort zum Öffnen** (`.pptx`). Änderungen gelten beim Speichern. Bereits gespeicherte Kopien behalten ihr Passwort.

## Die Oberfläche

- **Menüband**: Der Tab „Start“ bündelt Einfügen und Formatieren (Textfeld/Form/Bild/Tabelle/Diagramm), Schriftart und Absatz, Ausrichten und Anordnen (Z-Reihenfolge, Ausrichten, Verteilen).
- **Miniaturenleiste** (links): klicken zum Wechseln, ziehen zum Neusortieren, Rechtsklick für Neu/Duplizieren/Löschen.
- **Arbeitsfläche**: WYSIWYG-Bearbeitung; ziehen, Größengriffe, Hilfslinien.
- **Notizen**: Notizen des Vortragenden pro Folie, bleiben in den Exportabläufen erhalten.

- **Kommentare**: Überprüfungskommentare liegen in der pptx. Der Kommentarbereich zeigt standardmäßig die aktuelle Folie; mit **Alle Seiten** sehen Sie die Kommentare des ganzen Decks, und die KI liest sie auf Anfrage.

## Tabs im Menüband

Die Tab-Leiste (unter macOS beginnt sie mit „Start“; unter Windows kommt ein Tab „Datei“ hinzu):

- **Start**: Zwischenablage, Folien und Layouts, Schriftart und Absatz, Ausrichten und Anordnen, Suchen. Die kleine Schaltfläche am Ende der Gruppen für Schrift und Absatz öffnet den vollständigen Dialog **Schriftart** oder **Absatz**; im Dialog für die Schriftart lassen sich lateinische und ostasiatische Zeichen getrennt einstellen. Unter **Einfügen** ▾ finden Sie **Inhalte einfügen**, unter **Suchen** ▾ **Schriftart ersetzen**, womit Sie eine Schriftart in der ganzen Präsentation austauschen.
- **Einfügen**: Textfeld, Tabelle (Zeilen und Spalten wählbar), Bilder, Seitenzahl, eine Sprungschaltfläche (in der Präsentation anklicken, um zu einer Folie zu springen) und mehr. **Formel** und **Symbol** werden dort eingefügt, wo Sie gerade schreiben.
- **Zeichnen**: der **Stift** (freihand auf der Folie zeichnen, wird als Tinte auf der Seite gespeichert) und der **Textmarker** (halbtransparente, dickere Striche), mit Strichstärke; ein erneuter Klick auf das Werkzeug bricht ab.
- **Entwurf**: Designs, Farbschema und Hintergrund; Master und Layouts.
- **Übergänge**: legen Sie fest, wie die aktuelle Folie erscheint. **Effektoptionen** bestimmt die Richtung, daneben stehen Dauer und Sound. Mit **Nach** geht die Präsentation nach dieser Zeit von selbst weiter. **Für alle übernehmen** gibt jeder Folie denselben Übergang; **Ohne** entfernt ihn.

![Der Tab Übergänge](img/slides-transitions.png)

- **Animationen**: Effekte für die ausgewählten Objekte: **Eingang**, **Betont** und **Beenden**, dazu **Pfadanimation** für Bewegungen entlang eines Pfades. **Effektoptionen** bestimmt die Richtung und ob Text auf einmal oder absatzweise erscheint; mit **Trigger** startet ein Effekt beim Klick auf ein anderes Objekt. Der **Animationsbereich** zeigt die Effekte in ihrer Reihenfolge mit ihren Zeiten. **Vorschau** spielt sie auf der Arbeitsfläche ab; **Ohne** entfernt sie.

![Der Tab Animationen](img/slides-animations.png)

Ausprobieren: Titelfeld auswählen ▸ Tab „Animationen“ ▸ Eingangseffekt wählen ▸ **Vorschau** spielt ihn auf der Arbeitsfläche ab.

- **Bildschirmpräsentation**: von Anfang an oder ab der aktuellen Folie präsentieren, dazu Präsentationseinstellungen. Eine Datei mit gespeicherten Folienzeiten läuft von selbst weiter; ändern können Sie das unter **Bildschirmpräsentation einrichten**.
- **Überprüfen**: **neuer Kommentar** auf der aktuellen Folie (wird in die pptx geschrieben und ist in PowerPoint sichtbar). Unter **AutoKorrektur** legen Sie fest, was beim Tippen korrigiert wird.
- **Ansicht**: **Normal** (Miniaturen und Arbeitsfläche), **Gliederungsansicht** (über den Text blättern und springen), **Foliensortierung** (Rasterübersicht, Doppelklick zum Bearbeiten), **Leseansicht** (vollbild, Blatt für Blatt; Esc beendet); außerdem **Folienmaster**, **Referentenansicht**, **Benutzerdefinierte Bildschirmpräsentation** und **Folie ausblenden** sowie Schalter für **Lineal**, **Gitternetzlinien**, **Führungslinien**, **Notizen** und den **Miniaturansichtsbereich**. Verkleinern/Vergrößern/100 % und **An Fenster anpassen** liegen ebenfalls hier.
  - Diese Schalter gelten pro Sitzung — beim nächsten Start der App stehen sie wieder auf ihrem Standardwert. Die Ausnahmen sind die, die Sie nicht verlieren wollen: Die Positionen der **Führungslinien** werden mit der Präsentation gespeichert, und der Miniaturansichtsbereich merkt sich seine Breite.
  - **Benutzerdefinierte Bildschirmpräsentation** legt fest, welche Folien ein Kiosk-Lauf abspielt, und wird mit der Präsentation gespeichert.

## Text eingeben

- Beginnen Sie eine Zeile mit `- `, `* ` oder `1. `, schreiben Sie etwas und drücken Sie die Eingabetaste: Die Zeile wird zur Liste. Mit der Rücktaste am Anfang eines Eintrags entfernen Sie das Aufzählungszeichen, mit Tab rücken Sie ihn eine Ebene ein.
- Beim Tippen wird aus `1/2` das Zeichen ½, das st in `1st` wird hochgestellt, aus `--` wird ein Gedankenstrich und aus geraden werden typografische Anführungszeichen. Drücken Sie sofort Strg+Z (⌘Z), um zurückzubekommen, was Sie getippt haben. Unter **Überprüfen → AutoKorrektur** lässt sich jede dieser Korrekturen ausschalten.
- Eine lateinische Schriftart ändert in gemischtem Text nur lateinische Buchstaben und Ziffern; koreanischer, chinesischer und japanischer Text behält seine Schriftart. Eine koreanische Schriftart ändert beides.

## Tabellen

- Wenn Sie eine Tabelle auswählen, erscheinen im Menüband zwei weitere Registerkarten. Unter **Tabellenentwurf** finden Sie Tabellenformatvorlagen, Schattierung und Rahmen. Unter **Tabellenlayout** fügen Sie Zeilen und Spalten ein oder löschen sie, verbinden und teilen Zellen und legen Größe, Ausrichtung und Ränder fest.

![Tabellenentwurf](img/slides-table-design.png)

- Zeigen Sie knapp außerhalb des Tabellenrands, erscheint ein Pfeil. Ein Klick markiert die ganze Zeile oder Spalte, Ziehen markiert mehrere. Sind ganze Zeilen oder Spalten markiert, entfernt die Rücktaste sie, und Entf löscht nur ihren Text.
- Ziehen Sie die Linie zwischen zwei Spalten, um die Breite zu ändern, oder doppelklicken Sie darauf, um die Spalte an den Text anzupassen. Ziehen Sie bei gedrückter Umschalttaste an einer Ecke der Tabelle, ändert sich die Schriftgröße mit.

## Rechtsklick-Menüs

Das Menü richtet sich danach, wo Sie rechtsklicken:

- **Auf leerer Arbeitsfläche**: neue Folie (Layout wählbar), Folie ausschneiden/kopieren/einfügen (auch **als Bild einfügen** und **unter Beibehaltung der Quellformatierung einfügen**), Folie duplizieren/löschen/ausblenden, **Abschnitt hinzufügen** (davor), Abschnitt umbenennen/nach oben/nach unten verschieben/entfernen/alle einklappen/alle ausklappen, **Hintergrund formatieren** / **Hintergrundbild ändern**, Folienlayout zurücksetzen.
- **Auf einem ausgewählten Element**: Text bearbeiten, Hyperlink, Größe und Position, **Ausrichten** (links/horizontal zentriert/rechts/oben/vertikal zentriert/unten) sowie horizontal und vertikal verteilen, in den Vordergrund / in den Hintergrund, gruppieren/Gruppierung aufheben/neu gruppieren, horizontal/vertikal spiegeln, Bild zuschneiden / Bild ersetzen / als Bild speichern, Form ändern, **als Standardform festlegen**, Punkte bearbeiten; Textelemente erhalten zusätzlich Fett/Kursiv/Unterstrichen/Aufzählung/Nummerierung. Beim Bearbeiten von Text öffnen Sie hier auch die Dialoge **Schriftart…** und **Absatz…**.
- **Auf einer ausgewählten Tabelle**: Zeilen/Spalten einfügen (oben/unten/links/rechts), Zeilen/Spalten löschen, Zellen verbinden, Zellen in die eingegebene Zahl von Spalten und Zeilen teilen, **Zellschattierung**, Zellinhalt ausrichten (oben/Mitte/unten).

## Inhalte

- Textfelder, Formen (Füllung/Kontur/Schatten), Bilder (zuschneiden/ersetzen), Tabellen, Diagramme (Säule/Balken/Linie/Kreis, …, Daten editierbar).
- Registerkarte **Diagrammentwurf**: erscheint, wenn ein Diagramm ausgewählt ist. **Schnelllayout** ordnet Titel, Legende und Beschriftungen in einem Schritt an, **Diagrammtyp ändern** wechselt die Diagrammart. Im ausgewählten Diagramm wählt ein Klick auf einen Balken oder eine Linie die Reihe, ein weiterer nur dieses eine Element, das dann eine eigene Farbe erhalten kann.
- Registerkarte **SmartArt-Design**: erscheint, wenn eine SmartArt-Grafik ausgewählt ist. Hier fügen Sie Elemente hinzu, verschieben sie und ändern Layout, Farben und Formatvorlage. Ein Doppelklick auf ein Element bearbeitet dessen Text an Ort und Stelle, **Textbereich** zeigt alles als Liste. Mit **In SmartArt konvertieren** auf der Registerkarte Start wird die Liste eines ausgewählten Textfelds zu SmartArt.
- Master und Layouts: Schriftarten, Platzhalter und Hintergründe vereinheitlichen; neue Folien übernehmen das gewählte Layout.
- Designfarben und -schriften folgen dem Design.

## KI-Generierung

- Die Kachel **Slides** auf der Startseite: Nennen Sie ein Thema oder eine Gliederung, und die KI baut das Deck.
- Gibt es keinen Weg, Bilder zu erzeugen (weder Ihren ChatGPT-Tarif über das Codex-Programm noch den Schlüssel eines Bildanbieters), kann die KI keine Bilder erzeugen, und ein Deck verwendet stattdessen Bilder aus der Bildsuche; siehe [KI-Modelle und Einstellungen](help://ai-models). Ist Google Antigravity verbunden, können Bilder auch mit Ihrem Google-AI-Tarif erzeugt werden.
- Passen Sie anschließend weiter mit dem KI-Bereich an.
- Rechtsklick auf eine Textauswahl oder ein Bild-/Video-/Audio-Element ▸ **Auswahl vor der KI verbergen** hält sie aus dem Blick des Modells (Details im KI-Panel-Kapitel); eine Folie mit verborgenem Inhalt überspringt die automatische Screenshot-Prüfung.

- Öffnen Sie **Vorlage** im KI-Assistenten und suchen Sie nach Namen oder filtern Sie nach Zweck. Sehen Sie sich Titel, Inhalt sowie Tabelle oder Diagramm an und wählen Sie **Diesen Stil verwenden** für die nächsten von der KI erstellten Folien.

## Präsentieren und exportieren

- **Als PDF exportieren**: seitenweise Rasterisierung in einem verborgenen Fenster, mit Fortschritt und Zeitlimit-Wächter für große Decks.
- Bildexport: eine PNG-Datei pro Seite.
- **Als Video exportieren (MP4)** (Menü Datei): erstellt ein Video mit Übergängen, Animationen, Videos und Ton. Aufgenommene Kommentare und Zeiten können verwendet werden.
- **Bildschirmpräsentation**: im Vollbild vorführen. Stift oder Textmarker im Kontextmenü wählen und am Ende entscheiden, ob die Zeichnungen auf den Folien bleiben. Was unter **Bildschirmpräsentation einrichten** eingestellt ist (Wiederholung, Folien, Weiterschalten), wird in der Datei gespeichert.
- **Aufzeichnen** (Registerkarte **Bildschirmpräsentation**): beim Vorführen die Stimme und die Zeit jeder Folie aufnehmen. Beim Speichern kommt der Ton in das Dokument. Er wird nirgendwohin gesendet.
- Registerkarte **Wiedergabe**: erscheint, wenn ein Video oder Audio ausgewählt ist. Dort lassen sich Zuschnitt, Lautstärke, Wiederholung und Start einstellen oder die folienübergreifende Wiedergabe.

## Speichern

Vollständiger.pptx-Roundtrip: nicht angefasste Seiten bleiben byteidentisch; Notizen, Master und Anmerkungen bleiben erhalten.
