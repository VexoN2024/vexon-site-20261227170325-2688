# Vexon Desktop

Die Rust-Anwendung öffnet die Vexon-Oberfläche im Standardbrowser. Sie enthält
die Website beim Kompilieren und benötigt zur Laufzeit keine Rust-Installation.
Das Konsolenfenster bleibt während der Nutzung geöffnet.

Mit Rust Stable lässt sich die Anwendung aus dem Repository-Stamm bauen:

    cargo build --release --manifest-path desktop/Cargo.toml

Die Windows-Version entsteht unter
desktop/target/release/vexon-desktop.exe.

Der KI-Chat verbindet sich mit OpenRouter. Dafür ist ein eigener API-Key
erforderlich. Die Spracheingabe hängt von der Unterstützung der Web Speech API
im Browser ab. Das Modell läuft in der Cloud.
