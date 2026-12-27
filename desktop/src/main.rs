#![cfg_attr(target_os = "windows", windows_subsystem = "windows")]

use eframe::egui::{self, Align2, Color32, FontId, Pos2, Stroke, Vec2};
use serde_json::{json, Value};
use std::io::Write;
use std::process::{Command, Stdio};
use std::sync::{atomic::{AtomicBool, Ordering}, mpsc, Arc};
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

const API: &str = "https://vexon-core.vexon-core.workers.dev";
const RULES: &[&str] = &[
    "Hilf dem Nutzer bei seinen Aufgaben und erkläre deine Schritte.",
    "Bleibe ehrlich über Wissen, Grenzen und ausgeführte Aktionen.",
    "Der Nutzer behält die Kontrolle. Frage vor Änderungen außerhalb der App.",
    "Behandle private Daten sorgfältig und sende Anhänge nur nach Auswahl.",
    "Priorisiere das Wohlergehen von Menschen und vermeide schädliche Aktionen.",
];

#[derive(Clone)]
struct Message { role: String, content: String }
enum Event {
    Chat(Result<String, String>),
    Heard(u64, Result<String, String>),
    Spoken(u64),
}
#[derive(Clone, Copy, PartialEq)]
enum View { Chat, Core, Rules, Settings }

struct App {
    view: View,
    messages: Vec<Message>,
    draft: String,
    attachment: Option<(String, String)>,
    status: String,
    busy: bool,
    listening: bool,
    speaking: bool,
    auto_speak: bool,
    hands_free: bool,
    animate: bool,
    language: String,
    tx: mpsc::Sender<Event>,
    rx: mpsc::Receiver<Event>,
    voice_cancel: Arc<AtomicBool>,
    voice_seq: u64,
}

impl Default for App {
    fn default() -> Self {
        let (tx, rx) = mpsc::channel();
        Self {
            view: View::Chat, messages: Vec::new(), draft: String::new(),
            attachment: None, status: "Bereit · Cloud-Verbindung beim Senden".into(),
            busy: false, listening: false, speaking: false, auto_speak: true, hands_free: false, animate: true,
            language: "de-DE".into(), tx, rx, voice_cancel: Arc::new(AtomicBool::new(false)), voice_seq: 0,
        }
    }
}

impl App {
    fn stop_voice(&mut self) {
        self.voice_cancel.store(true, Ordering::SeqCst);
        self.voice_seq += 1;
        self.listening = false;
        self.speaking = false;
        self.status = "Sprache gestoppt".into();
    }
    fn new_voice_task(&mut self) -> (u64, Arc<AtomicBool>) {
        self.stop_voice();
        self.voice_cancel = Arc::new(AtomicBool::new(false));
        (self.voice_seq, self.voice_cancel.clone())
    }
    fn listen(&mut self) {
        if self.busy || self.listening { return; }
        let (seq, cancel) = self.new_voice_task();
        self.listening = true;
        self.status = "Mikrofon aktiv · bitte sprechen".into();
        let tx = self.tx.clone();
        let language = self.language.clone();
        thread::spawn(move || {
            let result = recognize(&language, &cancel);
            let _ = tx.send(Event::Heard(seq, result));
        });
    }
    fn speak(&mut self, text: String) {
        if text.trim().is_empty() { return; }
        let (seq, cancel) = self.new_voice_task();
        self.speaking = true;
        self.status = "Vexon spricht".into();
        let tx = self.tx.clone();
        let language = self.language.clone();
        thread::spawn(move || {
            let clean = spoken_text(&text);
            if !clean.is_empty() && !cancel.load(Ordering::SeqCst) {
                if !eleven_speech(&clean, &cancel) && !cancel.load(Ordering::SeqCst) {
                    let _ = system_speech(&clean, &language, &cancel);
                }
            }
            let _ = tx.send(Event::Spoken(seq));
        });
    }
    fn submit(&mut self) {
        let text = self.draft.trim().to_owned();
        if text.is_empty() || self.busy { return; }
        self.draft.clear();
        if let Some(reply) = self.command(&text) {
            self.messages.push(Message { role: "user".into(), content: text });
            self.messages.push(Message { role: "assistant".into(), content: reply.clone() });
            self.status = reply.clone();
            if self.auto_speak || self.hands_free { self.speak(reply); }
            return;
        }
        let mut content = text;
        if let Some((name, data)) = self.attachment.take() {
            content.push_str(&format!("\n\nAnhang {name}:\n{data}"));
        }
        content = content.chars().take(6000).collect();
        self.messages.push(Message { role: "user".into(), content });
        self.busy = true;
        self.status = "Vexon denkt nach …".into();
        let history: Vec<Value> = self.messages.iter().rev().take(16).collect::<Vec<_>>()
            .into_iter().rev().map(|m| json!({"role":m.role,"content":m.content})).collect();
        let language = self.language.clone();
        let tx = self.tx.clone();
        thread::spawn(move || {
            let result = request_chat(history, language);
            let _ = tx.send(Event::Chat(result));
        });
    }
    fn command(&mut self, text: &str) -> Option<String> {
        let normalized = text.to_lowercase().trim().trim_end_matches(['.', '!', '?']).to_owned();
        match normalized.trim_start_matches("vexon, ").trim_start_matches("vexon ") {
            "öffne einstellungen" | "zeige einstellungen" | "open settings" => {
                self.view = View::Settings; Some("Einstellungen geöffnet.".into())
            }
            "öffne chat" | "öffne den chat" | "open chat" => {
                self.view = View::Chat; Some("Chat geöffnet.".into())
            }
            "öffne core" | "öffne visual core" | "open core" => {
                self.view = View::Core; Some("Visual Core geöffnet.".into())
            }
            "zeige regeln" | "öffne regeln" => {
                self.view = View::Rules; Some("Leitlinien geöffnet.".into())
            }
            "pausiere animation" | "stoppe animation" => {
                self.animate = false; Some("Animation pausiert.".into())
            }
            "starte animation" => { self.animate = true; Some("Animation gestartet.".into()) }
            _ => None,
        }
    }
    fn events(&mut self) {
        while let Ok(event) = self.rx.try_recv() {
            match event {
                Event::Chat(result) => {
                    self.busy = false;
                    match result {
                        Ok(answer) => {
                            self.messages.push(Message { role: "assistant".into(), content: answer.clone() });
                            self.status = "Antwort bereit".into();
                            if self.auto_speak || self.hands_free { self.speak(answer); }
                        }
                        Err(error) => self.status = format!("KI nicht erreichbar: {error}"),
                    }
                }
                Event::Heard(seq, result) if seq == self.voice_seq => {
                    self.listening = false;
                    match result {
                        Ok(text) if !text.trim().is_empty() => { self.draft = text; self.submit(); }
                        Ok(_) => self.status = "Keine Sprache erkannt".into(),
                        Err(error) => { self.status = error; self.hands_free = false; }
                    }
                }
                Event::Spoken(seq) if seq == self.voice_seq => {
                    self.speaking = false;
                    self.status = "Bereit".into();
                    if self.hands_free { self.listen(); }
                }
                _ => {}
            }
        }
    }
    fn attach(&mut self) {
        if let Some(path) = rfd::FileDialog::new().pick_file() {
            match std::fs::metadata(&path) {
                Ok(meta) if meta.len() <= 1_000_000 => match std::fs::read_to_string(&path) {
                    Ok(text) => {
                        let name = path.file_name().unwrap_or_default().to_string_lossy().to_string();
                        self.attachment = Some((name, text.chars().take(4500).collect()));
                        self.status = "Anhang ausgewählt · wird beim Senden an Vexon Cloud übertragen".into();
                    }
                    Err(_) => self.status = "Datei ist keine lesbare Textdatei".into(),
                },
                _ => self.status = "Datei muss eine Textdatei bis 1 MB sein".into(),
            }
        }
    }
}

fn request_chat(messages: Vec<Value>, language: String) -> Result<String, String> {
    let client = reqwest::blocking::Client::builder().timeout(Duration::from_secs(120)).build()
        .map_err(|e| e.to_string())?;
    let response = client.post(format!("{API}/api/chat"))
        .json(&json!({"messages":messages,"language":language})).send().map_err(|e| e.to_string())?;
    if !response.status().is_success() { return Err(format!("HTTP {}", response.status())); }
    let data: Value = response.json().map_err(|e| e.to_string())?;
    data["content"].as_str().filter(|s| !s.is_empty()).map(str::to_owned)
        .ok_or_else(|| "Leere Antwort".into())
}

fn spoken_text(text: &str) -> String {
    text.split("```").enumerate().map(|(i, part)| if i % 2 == 1 { " Codeblock. ".into() } else { part.replace('`', "") })
        .collect::<String>().chars().take(1200).collect()
}

#[cfg(target_os = "windows")]
fn powershell(script: &str) -> Command {
    let mut cmd = Command::new("powershell.exe");
    cmd.args(["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-STA", "-Command", script]);
    cmd
}
#[cfg(target_os = "windows")]
fn run_process(mut cmd: Command, input: Option<&str>, cancel: &AtomicBool) -> Result<String, String> {
    cmd.stdout(Stdio::piped()).stderr(Stdio::piped()).stdin(Stdio::piped());
    let mut child = cmd.spawn().map_err(|e| e.to_string())?;
    if let Some(mut stdin) = child.stdin.take() {
        if let Some(text) = input { let _ = stdin.write_all(text.as_bytes()); }
    }
    loop {
        if cancel.load(Ordering::SeqCst) {
            let _ = child.kill(); let _ = child.wait();
            return Err("Sprache gestoppt".into());
        }
        match child.try_wait().map_err(|e| e.to_string())? {
            Some(status) => {
                let output = child.wait_with_output().map_err(|e| e.to_string())?;
                if status.success() { return Ok(String::from_utf8_lossy(&output.stdout).trim().to_owned()); }
                return Err("Windows-Sprachfunktion nicht verfügbar".into());
            }
            None => thread::sleep(Duration::from_millis(60)),
        }
    }
}
#[cfg(target_os = "windows")]
fn recognize(language: &str, cancel: &AtomicBool) -> Result<String, String> {
    let mut cmd = powershell(include_str!("recognize.ps1"));
    cmd.env("VEXON_LANGUAGE", language);
    run_process(cmd, None, cancel).map_err(|_| "Mikrofon oder Windows-Spracherkennung nicht verfügbar".into())
}
#[cfg(not(target_os = "windows"))]
fn recognize(_: &str, _: &AtomicBool) -> Result<String, String> {
    Err("Spracherkennung ist in dieser Version nur für Windows verfügbar".into())
}
#[cfg(target_os = "windows")]
fn system_speech(text: &str, language: &str, cancel: &AtomicBool) -> Result<String, String> {
    let mut cmd = powershell(include_str!("speak.ps1"));
    cmd.env("VEXON_LANGUAGE", language);
    run_process(cmd, Some(text), cancel)
}
#[cfg(not(target_os = "windows"))]
fn system_speech(_: &str, _: &str, _: &AtomicBool) -> Result<String, String> { Err("Nicht verfügbar".into()) }

fn eleven_speech(text: &str, cancel: &AtomicBool) -> bool {
    #[cfg(target_os = "windows")]
    {
        let client = match reqwest::blocking::Client::builder().timeout(Duration::from_secs(30)).build() {
            Ok(client) => client, Err(_) => return false,
        };
        let response = match client.post(format!("{API}/api/speech")).json(&json!({"text":text})).send() {
            Ok(response) if response.status().is_success() => response, _ => return false,
        };
        let audio = match response.bytes() { Ok(bytes) => bytes, Err(_) => return false };
        if cancel.load(Ordering::SeqCst) { return false; }
        let stamp = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_nanos();
        let path = std::env::temp_dir().join(format!("vexon-{stamp}.mp3"));
        if std::fs::write(&path, audio).is_err() { return false; }
        let mut cmd = powershell(include_str!("play.ps1"));
        cmd.env("VEXON_AUDIO_PATH", &path);
        let ok = run_process(cmd, None, cancel).is_ok();
        let _ = std::fs::remove_file(path);
        ok
    }
    #[cfg(not(target_os = "windows"))]
    { let _ = (text, cancel); false }
}

fn core(ui: &mut egui::Ui, time: f64, active: bool, animate: bool) {
    let width = ui.available_width().clamp(100.0, 360.0);
    let (rect, _) = ui.allocate_exact_size(Vec2::new(width, width), egui::Sense::hover());
    let painter = ui.painter_at(rect);
    let center = rect.center();
    let r = width * 0.38;
    let phase = if animate { time as f32 * 0.25 } else { 0.0 };
    let cyan = Color32::from_rgb(77, 227, 215);
    let blue = Color32::from_rgb(121, 132, 255);
    painter.rect_filled(rect, 14.0, Color32::from_rgb(8, 17, 34));
    for i in 1..=12 {
        painter.circle_stroke(center, r * i as f32 / 10.0,
            Stroke::new(1.0, Color32::from_rgba_unmultiplied(55, 169, 195, 40)));
    }
    for i in 0..120 {
        let a = i as f32 * std::f32::consts::TAU / 120.0;
        let v = egui::vec2(a.cos(), a.sin());
        let inner = r * if i % 5 == 0 { 1.10 } else { 1.15 };
        painter.line_segment([center + v * inner, center + v * r * 1.19], Stroke::new(1.0, cyan));
    }
    let project = |u: f32, v: f32| -> Pos2 {
        let radius = 0.59 + 0.22 * v.cos();
        let x = radius * (u + phase).cos();
        let y = radius * (u + phase).sin();
        let z = 0.22 * v.sin();
        center + egui::vec2(x, y * 0.74 - z * 0.67) * r
    };
    for i in 0..40 {
        let u = i as f32 * std::f32::consts::TAU / 40.0;
        let points = (0..=32).map(|j| project(u, j as f32 * std::f32::consts::TAU / 32.0)).collect::<Vec<_>>();
        painter.add(egui::Shape::line(points, Stroke::new(1.0, cyan.gamma_multiply(0.65))));
    }
    for i in 0..16 {
        let v = i as f32 * std::f32::consts::TAU / 16.0;
        let points = (0..=64).map(|j| project(j as f32 * std::f32::consts::TAU / 64.0, v)).collect::<Vec<_>>();
        painter.add(egui::Shape::line(points, Stroke::new(1.0, blue.gamma_multiply(0.7))));
    }
    painter.text(rect.left_top() + egui::vec2(12.0, 12.0), Align2::LEFT_TOP,
        if active { "● CORE AKTIV" } else { "● CORE BEREIT" }, FontId::monospace(11.0), cyan);
}

impl eframe::App for App {
    fn update(&mut self, ctx: &egui::Context, _: &mut eframe::Frame) {
        self.events();
        let time = ctx.input(|i| i.time);
        egui::TopBottomPanel::top("top").show(ctx, |ui| {
            ui.horizontal(|ui| {
                ui.heading(egui::RichText::new("VEXON").color(Color32::from_rgb(77, 227, 215)).strong());
                ui.label("NATIVE CORE  /  0.3");
            });
        });
        egui::SidePanel::left("sidebar").default_width(260.0).min_width(180.0).show(ctx, |ui| {
            ui.add_space(12.0);
            core(ui, time, self.busy || self.listening || self.speaking, self.animate);
            ui.add_space(12.0);
            for (view, label) in [(View::Chat,"AI Chat"),(View::Core,"Visual Core"),(View::Rules,"Agent-Leitlinien"),(View::Settings,"Einstellungen")] {
                if ui.selectable_label(self.view == view, label).clicked() { self.view = view; }
            }
            ui.separator();
            if ui.button(if self.listening { "Mikrofon aktiv" } else { "🎙 Sprechen" }).clicked() { self.listen(); }
            if ui.checkbox(&mut self.hands_free, "Freihändig").changed() {
                if self.hands_free { self.listen(); } else { self.stop_voice(); }
            }
            if ui.button("Sprache stoppen").clicked() { self.hands_free = false; self.stop_voice(); }
            ui.checkbox(&mut self.animate, "Animation");
        });
        egui::CentralPanel::default().show(ctx, |ui| {
            match self.view {
                View::Chat => {
                    ui.heading("Vexon Agent");
                    ui.label("Frage stellen, Code besprechen oder einen Textanhang auswählen.");
                    ui.separator();
                    egui::ScrollArea::vertical().id_salt("chat").stick_to_bottom(true)
                        .max_height((ui.available_height() - 150.0).max(100.0)).show(ui, |ui| {
                        for message in &self.messages {
                            ui.group(|ui| {
                                ui.label(egui::RichText::new(if message.role == "user" { "DU" } else { "VEXON" }).strong());
                                ui.label(&message.content);
                            });
                            ui.add_space(6.0);
                        }
                    });
                    ui.add(egui::TextEdit::multiline(&mut self.draft).desired_rows(3).desired_width(f32::INFINITY).hint_text("Nachricht an Vexon …"));
                    ui.horizontal(|ui| {
                        if ui.add_enabled(!self.busy, egui::Button::new("Senden")).clicked() { self.submit(); }
                        if ui.button("Textdatei anhängen").clicked() { self.attach(); }
                        if let Some((name, _)) = &self.attachment {
                            ui.label(name);
                            if ui.button("Entfernen").clicked() { self.attachment = None; }
                        }
                    });
                }
                View::Core => {
                    ui.heading("Visual Core");
                    ui.label("Sprich mit dem Agenten oder steuere die Oberfläche mit Befehlen.");
                    ui.add_space(12.0);
                    core(ui, time, self.busy || self.listening || self.speaking, self.animate);
                    if ui.button("Gespräch starten").clicked() { self.listen(); }
                    if ui.button("Letzte Antwort vorlesen").clicked() {
                        if let Some(m) = self.messages.iter().rev().find(|m| m.role == "assistant") {
                            self.speak(m.content.clone());
                        }
                    }
                }
                View::Rules => {
                    ui.heading("Agent-Leitlinien");
                    ui.label("Eigene Leitlinien für Vexon.");
                    for rule in RULES { ui.add_space(9.0); ui.label(format!("• {rule}")); }
                    ui.separator();
                    ui.label("Befehle · Öffne Einstellungen, Öffne Chat, Öffne Core, Zeige Regeln, Pausiere Animation.");
                }
                View::Settings => {
                    ui.heading("Einstellungen");
                    ui.checkbox(&mut self.auto_speak, "Antworten vorlesen");
                    egui::ComboBox::from_label("Sprache").selected_text(&self.language).show_ui(ui, |ui| {
                        for language in ["de-DE", "en-US", "en-GB", "fr-FR", "es-ES"] {
                            ui.selectable_value(&mut self.language, language.to_owned(), language);
                        }
                    });
                    ui.label("Stimme · ElevenLabs bei verfügbarer Verbindung, sonst Windows-Stimme.");
                    if ui.button("Stimme testen").clicked() { self.speak("Vexon ist bereit.".into()); }
                    ui.checkbox(&mut self.animate, "Core-Animation");
                    ui.label("Der Agent verwendet Vexon Cloud für KI-Antworten. Anhänge werden erst beim Senden übertragen.");
                }
            }
            ui.separator();
            ui.label(&self.status);
        });
        if self.animate || self.busy || self.listening || self.speaking {
            ctx.request_repaint_after(Duration::from_millis(33));
        } else {
            ctx.request_repaint_after(Duration::from_millis(250));
        }
    }
}

fn main() -> eframe::Result<()> {
    let options = eframe::NativeOptions {
        viewport: egui::ViewportBuilder::default().with_inner_size([1050.0, 720.0]).with_min_inner_size([650.0, 450.0]),
        ..Default::default()
    };
    eframe::run_native("Vexon Core", options, Box::new(|cc| {
        cc.egui_ctx.set_visuals(egui::Visuals::dark());
        Ok(Box::new(App::default()))
    }))
}
