# Privater Import für FTB Quests

Der Importer benötigt Node 24, die Questdefinitionen des Servers und eine passende installierte Clientinstanz. Er liest weder die Spielwelt noch die Fortschrittsdateien. Er führt keine Mod-JARs aus.

```sh
npm ci --prefix tools/questbook
node tools/questbook/build.mjs \
  "$SERVER/config/ftbquests/quests" \
  "$CLIENT/minecraft" \
  "$LIBRARIES/com/mojang/minecraft/1.21.1/minecraft-1.21.1-client.jar" \
  "$EXPORT/questbook" 8.7 "$ASSETS/indexes/17.json"
```

1. Für jede Packversion einen frischen Ausgabeordner außerhalb des Repositorys verwenden. Das erste Argument enthält `chapters`, `lang/en_us.snbt`, `chapter_groups.snbt` und `data.snbt`. Das zweite enthält unter anderem `mods` und `kubejs`.
2. Der optionale letzte Parameter benennt den Asset-Index der verwendeten Minecraft-Version. Bei 1.21.1 liegt er im Launcher-Ordner unter `assets/indexes/17.json`. Der Importer überprüft den Hash der zugehörigen deutschen Sprachdatei unter `assets/objects`. Ohne Index stehen für die Suche nur die Sprachen aus den Mods und der Client-JAR zur Verfügung.
3. Die gemeldeten Kapitel-, Quest- und Aufgabenzahlen prüfen. Nicht auflösbare Abhängigkeiten und doppelte IDs brechen den Import ab. Bei einem fehlenden Kapitelmodell verwendet der Importer ein vorhandenes Motiv aus dem Kapitel oder das Buchsymbol.
4. Das private Verzeichnis `DATA_DIR/questbook` für den Campus-Prozess lesbar anlegen. Zuerst alle `icons-<revision>-<seite>.webp` übertragen, danach `pack.json.gz` unter einem temporären Namen auf demselben Dateisystem ablegen und per Umbenennen aktivieren. Vor dem Austausch die bisherige Datei für die Rückkehr zur vorherigen Version sichern.
5. Nach dem Wechsel das Questbuch aufrufen und Packversion, Kapitelzahl, bekannte Abschlüsse und die Liste fehlender Items prüfen. Beim nächsten Abruf liest die App die neue Datei anhand ihres Dateistempels ein. Ein Neustart ist dafür nicht nötig.

`pack.json.gz` enthält Texte, IDs, Aufgaben, Filter und die Blattaufteilung der Icons. Es enthält keine Belohnungsansprüche oder Spielerlisten. Die WebP-Dateien sind statische Inventarbilder. Einige dynamische Modelle werden vereinfacht dargestellt. Den privaten Export und die Quelldateien des Modpacks nicht veröffentlichen.
