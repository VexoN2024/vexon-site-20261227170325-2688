# Vexon Core Desktop

Native Rust-Oberfläche mit eframe und egui. Die App startet ein eigenes Fenster und benötigt weder Electron noch einen Browser.

## Funktionen

- Animierter Visual Core und Chat mit Vexon Cloud
- Agent-Leitlinien und lokale Befehle für Tabs und Animation
- Spracheingabe und Vorlesen über Windows-Sprachfunktionen
- Freihändiger Gesprächsmodus
- Ausgewählte Textdateien als Chat-Kontext
- ElevenLabs-Sprachausgabe, sobald der Cloud-Worker mit einem ElevenLabs-Konto verbunden ist, sonst Windows-Stimme

Die App überträgt Chatnachrichten und ausgewählte Anhänge beim Senden an Vexon Cloud. Die KI kann keine Programme außerhalb der App steuern. Für Windows-Spracherkennung muss eine passende Erkennungssprache installiert sein.

## Build

Mit installiertem Rust:

    cargo build --release --manifest-path desktop/Cargo.toml

Die Windows-EXE liegt anschließend unter `desktop/target/release/vexon-desktop.exe`. Der GitHub-Actions-Workflow „Build Vexon Rust Desktop“ erstellt ebenfalls eine Windows-EXE.
