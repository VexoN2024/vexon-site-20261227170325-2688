# Vexon Core Desktop

Native Rust-Oberfläche mit eframe und egui. Die App startet ein eigenes Fenster und benötigt weder Electron noch einen Browser.

## Funktionen

- Animierter Visual Core und Chat mit Vexon Cloud
- Agent-Leitlinien und lokale Befehle für Tabs und Animation
- Spracheingabe und Vorlesen über Windows-Sprachfunktionen
- Freihändiger Gesprächsmodus
- Ausgewählte Textdateien als Chat-Kontext
- Native Video-Timeline: mehrere Clips importieren, Timeline zoomen, Abspielkopf ziehen, Clips trimmen und teilen
- Ein-/Ausblendung pro Clip, Rückgängig/Wiederholen, Tastatursteuerung und MP4-Export des ausgewählten Clips
- ElevenLabs-Sprachausgabe, sobald der Cloud-Worker mit einem ElevenLabs-Konto verbunden ist, sonst Windows-Stimme

Video bleibt lokal. Für erkannte Videolängen wird `ffprobe` benötigt; ohne `ffprobe` startet ein Clip mit 30 Sekunden, die im Inspector angepasst werden können. Für den Export des ausgewählten Clips muss `ffmpeg` installiert und im PATH verfügbar sein. Der Clip lässt sich außerdem mit dem Standardplayer öffnen.

Die App überträgt Chatnachrichten und ausgewählte Anhänge beim Senden an Vexon Cloud. Die KI kann keine Programme außerhalb der App steuern. Für Windows-Spracherkennung muss eine passende Erkennungssprache installiert sein.

## Build

Mit installiertem Rust:

    cargo build --release --manifest-path desktop/Cargo.toml

Die Windows-EXE liegt anschließend unter `desktop/target/release/vexon-desktop.exe`. Der GitHub-Actions-Workflow „Build Vexon Rust Desktop“ erstellt ebenfalls eine Windows-EXE.
Version 0.4.2 verwendet das dunkle Vexon-Website-Design mit warmen Graphitflächen, Pfirsich-Akzenten und abgestimmten Chatkarten. Für KI und Sprachausgabe ist die Anmeldung mit VGPT-Konto und TOTP-Code erforderlich.
