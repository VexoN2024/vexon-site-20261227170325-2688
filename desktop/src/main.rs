#![cfg_attr(target_os = "windows", windows_subsystem = "windows")]

use eframe::egui::{self, Align2, Color32, FontId, Pos2, Stroke, Vec2};
use serde_json::{json, Value};
use std::io::Write;
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::sync::Mutex;
use std::sync::{
    atomic::{AtomicBool, Ordering},
    mpsc, Arc,
};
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
struct Message {
    role: String,
    content: String,
}
enum Event {
    Chat(Result<String, String>),
    Auth(Result<String, String>),
    LoggedOut,
    Heard(u64, Result<String, String>),
    Spoken(u64),
    Export(Result<String, String>),
}
#[derive(Clone, Copy, PartialEq)]
enum View {
    Chat,
    Core,
    Video,
    Rules,
    Settings,
}

#[derive(Clone)]
struct EditClip {
    path: PathBuf,
    name: String,
    duration: f32,
    start: f32,
    end: f32,
    fade_in: f32,
    fade_out: f32,
}
impl EditClip {
    fn length(&self) -> f32 {
        (self.end - self.start).max(0.05)
    }
}

#[derive(Clone)]
struct EditorSnapshot {
    clips: Vec<EditClip>,
    selected: Option<usize>,
    playhead: f32,
}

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
    logged_in: bool,
    auth_busy: bool,
    auth_email: String,
    auth_password: String,
    auth_code: String,
    auth_status: String,
    http_client: reqwest::blocking::Client,
    session_cookie: Arc<Mutex<Option<String>>>,
    tx: mpsc::Sender<Event>,
    rx: mpsc::Receiver<Event>,
    voice_cancel: Arc<AtomicBool>,
    voice_seq: u64,
    edit_clips: Vec<EditClip>,
    edit_selected: Option<usize>,
    edit_playhead: f32,
    edit_zoom: f32,
    edit_undo: Vec<EditorSnapshot>,
    edit_redo: Vec<EditorSnapshot>,
    edit_drag: Option<EditorDrag>,
    editor_exporting: bool,
}

#[derive(Clone, Copy)]
enum EditorDrag {
    Playhead,
    TrimStart(usize, f32),
    TrimEnd(usize, f32),
}

impl Default for App {
    fn default() -> Self {
        let (tx, rx) = mpsc::channel();
        Self {
            view: View::Chat,
            messages: Vec::new(),
            draft: String::new(),
            attachment: None,
            status: "Bereit · Cloud-Verbindung beim Senden".into(),
            busy: false,
            listening: false,
            speaking: false,
            auto_speak: true,
            hands_free: false,
            animate: true,
            language: "de-DE".into(),
            logged_in: false,
            auth_busy: false,
            auth_email: String::new(),
            auth_password: String::new(),
            auth_code: String::new(),
            auth_status: "Melde dich mit deinem VGPT-Konto an.".into(),
            http_client: reqwest::blocking::Client::builder()
                .timeout(Duration::from_secs(120))
                .build()
                .unwrap_or_else(|_| reqwest::blocking::Client::new()),
            session_cookie: Arc::new(Mutex::new(None)),
            tx,
            rx,
            voice_cancel: Arc::new(AtomicBool::new(false)),
            voice_seq: 0,
            edit_clips: Vec::new(),
            edit_selected: None,
            edit_playhead: 0.0,
            edit_zoom: 1.0,
            edit_undo: Vec::new(),
            edit_redo: Vec::new(),
            edit_drag: None,
            editor_exporting: false,
        }
    }
}

impl App {
    fn login(&mut self) {
        if self.auth_busy
            || self.auth_email.trim().is_empty()
            || self.auth_password.is_empty()
            || self.auth_code.is_empty()
        {
            self.auth_status = "E-Mail, Passwort und Authenticator-Code eingeben.".into();
            return;
        }
        self.auth_busy = true;
        self.auth_status = "Anmeldung wird geprüft …".into();
        let client = self.http_client.clone();
        let session_cookie = self.session_cookie.clone();
        let email = self.auth_email.trim().to_lowercase();
        let password = std::mem::take(&mut self.auth_password);
        let code = std::mem::take(&mut self.auth_code);
        let tx = self.tx.clone();
        thread::spawn(move || {
            let result = (|| {
                let response = client
                    .post(format!("{API}/api/auth/login"))
                    .json(&json!({"email":email,"password":password,"code":code}))
                    .send()
                    .map_err(|e| e.to_string())?;
                let status = response.status();
                let cookie = response
                    .headers()
                    .get(reqwest::header::SET_COOKIE)
                    .and_then(|v| v.to_str().ok())
                    .and_then(|v| v.split(';').next())
                    .map(str::to_owned);
                let body: Value = response.json().map_err(|e| e.to_string())?;
                if !status.is_success() {
                    return Err(body["error"]
                        .as_str()
                        .unwrap_or("E-Mail, Passwort oder Zwei-Faktor-Code ungültig.")
                        .to_owned());
                }
                if let Some(cookie) = cookie {
                    *session_cookie
                        .lock()
                        .map_err(|_| "Sitzung konnte nicht gespeichert werden")? = Some(cookie);
                }
                Ok(body["user"]["email"].as_str().unwrap_or(&email).to_owned())
            })();
            let _ = tx.send(Event::Auth(result));
        });
    }
    fn logout(&mut self) {
        let client = self.http_client.clone();
        let session_cookie = self.session_cookie.clone();
        let cookie = session_cookie.lock().ok().and_then(|value| value.clone());
        let tx = self.tx.clone();
        self.auth_busy = true;
        thread::spawn(move || {
            if let Some(cookie) = cookie {
                let _ = client
                    .post(format!("{API}/api/auth/logout"))
                    .header(reqwest::header::COOKIE, cookie)
                    .send();
            }
            let _ = tx.send(Event::LoggedOut);
        });
        self.logged_in = false;
        if let Ok(mut cookie) = self.session_cookie.lock() {
            *cookie = None;
        }
        self.messages.clear();
        self.draft.clear();
        self.auth_status = "Du wurdest abgemeldet.".into();
        self.view = View::Chat;
    }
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
        if self.busy || self.listening {
            return;
        }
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
        if text.trim().is_empty() {
            return;
        }
        let (seq, cancel) = self.new_voice_task();
        self.speaking = true;
        self.status = "VGPT spricht".into();
        let tx = self.tx.clone();
        let language = self.language.clone();
        let client = self.http_client.clone();
        let session_cookie = self
            .session_cookie
            .lock()
            .ok()
            .and_then(|cookie| cookie.clone());
        thread::spawn(move || {
            let clean = spoken_text(&text);
            if !clean.is_empty() && !cancel.load(Ordering::SeqCst) {
                if !eleven_speech(&client, session_cookie.as_deref(), &clean, &cancel)
                    && !cancel.load(Ordering::SeqCst)
                {
                    let _ = system_speech(&clean, &language, &cancel);
                }
            }
            let _ = tx.send(Event::Spoken(seq));
        });
    }
    fn submit(&mut self) {
        let text = self.draft.trim().to_owned();
        if text.is_empty() || self.busy {
            return;
        }
        self.draft.clear();
        if let Some(reply) = self.command(&text) {
            self.messages.push(Message {
                role: "user".into(),
                content: text,
            });
            self.messages.push(Message {
                role: "assistant".into(),
                content: reply.clone(),
            });
            self.status = reply.clone();
            if self.auto_speak || self.hands_free {
                self.speak(reply);
            }
            return;
        }
        let mut content = text;
        if let Some((name, data)) = self.attachment.take() {
            content.push_str(&format!("\n\nAnhang {name}:\n{data}"));
        }
        content = content.chars().take(6000).collect();
        self.messages.push(Message {
            role: "user".into(),
            content,
        });
        self.busy = true;
        self.status = "VGPT denkt nach …".into();
        let history: Vec<Value> = self
            .messages
            .iter()
            .rev()
            .take(16)
            .collect::<Vec<_>>()
            .into_iter()
            .rev()
            .map(|m| json!({"role":m.role,"content":m.content}))
            .collect();
        let language = self.language.clone();
        let client = self.http_client.clone();
        let cookie = self
            .session_cookie
            .lock()
            .ok()
            .and_then(|value| value.clone());
        let tx = self.tx.clone();
        thread::spawn(move || {
            let result = request_chat(client, cookie, history, language);
            let _ = tx.send(Event::Chat(result));
        });
    }
    fn command(&mut self, text: &str) -> Option<String> {
        let normalized = text
            .to_lowercase()
            .trim()
            .trim_end_matches(['.', '!', '?'])
            .to_owned();
        match normalized
            .trim_start_matches("vexon, ")
            .trim_start_matches("vexon ")
        {
            "öffne einstellungen" | "zeige einstellungen" | "open settings" => {
                self.view = View::Settings;
                Some("Einstellungen geöffnet.".into())
            }
            "öffne chat" | "öffne den chat" | "open chat" => {
                self.view = View::Chat;
                Some("Chat geöffnet.".into())
            }
            "öffne core" | "öffne visual core" | "open core" => {
                self.view = View::Core;
                Some("Visual Core geöffnet.".into())
            }
            "öffne video editor" | "öffne videoeditor" | "open video editor" => {
                self.view = View::Video;
                Some("Video Editor geöffnet.".into())
            }
            "zeige regeln" | "öffne regeln" => {
                self.view = View::Rules;
                Some("Leitlinien geöffnet.".into())
            }
            "pausiere animation" | "stoppe animation" => {
                self.animate = false;
                Some("Animation pausiert.".into())
            }
            "starte animation" => {
                self.animate = true;
                Some("Animation gestartet.".into())
            }
            _ => None,
        }
    }
    fn events(&mut self) {
        while let Ok(event) = self.rx.try_recv() {
            match event {
                Event::Auth(result) => {
                    self.auth_busy = false;
                    match result {
                        Ok(email) => {
                            self.logged_in = true;
                            self.auth_password.clear();
                            self.auth_code.clear();
                            self.status = format!("Angemeldet als {email}");
                        }
                        Err(error) => {
                            self.auth_status = error;
                            self.auth_code.clear();
                        }
                    }
                }
                Event::LoggedOut => {
                    self.auth_busy = false;
                    self.status = "Abgemeldet".into();
                }
                Event::Chat(result) => {
                    self.busy = false;
                    match result {
                        Ok(answer) => {
                            self.messages.push(Message {
                                role: "assistant".into(),
                                content: answer.clone(),
                            });
                            self.status = "Antwort bereit".into();
                            if self.auto_speak || self.hands_free {
                                self.speak(answer);
                            }
                        }
                        Err(error) => {
                            if error == "HTTP 401" {
                                self.logged_in = false;
                                self.auth_status =
                                    "Sitzung abgelaufen. Bitte melde dich erneut an.".into();
                            }
                            self.status = format!("KI nicht erreichbar: {error}");
                        }
                    }
                }
                Event::Heard(seq, result) if seq == self.voice_seq => {
                    self.listening = false;
                    match result {
                        Ok(text) if !text.trim().is_empty() => {
                            self.draft = text;
                            self.submit();
                        }
                        Ok(_) => self.status = "Keine Sprache erkannt".into(),
                        Err(error) => {
                            self.status = error;
                            self.hands_free = false;
                        }
                    }
                }
                Event::Spoken(seq) if seq == self.voice_seq => {
                    self.speaking = false;
                    self.status = "Bereit".into();
                    if self.hands_free {
                        self.listen();
                    }
                }
                Event::Export(result) => {
                    self.editor_exporting = false;
                    self.status = match result {
                        Ok(path) => format!("Exportiert: {path}"),
                        Err(error) => error,
                    };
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
                        let name = path
                            .file_name()
                            .unwrap_or_default()
                            .to_string_lossy()
                            .to_string();
                        self.attachment = Some((name, text.chars().take(4500).collect()));
                        self.status =
                            "Anhang ausgewählt · wird beim Senden an Vexon Cloud übertragen".into();
                    }
                    Err(_) => self.status = "Datei ist keine lesbare Textdatei".into(),
                },
                _ => self.status = "Datei muss eine Textdatei bis 1 MB sein".into(),
            }
        }
    }

    fn editor_snapshot(&mut self) {
        self.edit_undo.push(EditorSnapshot {
            clips: self.edit_clips.clone(),
            selected: self.edit_selected,
            playhead: self.edit_playhead,
        });
        if self.edit_undo.len() > 50 {
            self.edit_undo.remove(0);
        }
        self.edit_redo.clear();
    }
    fn editor_undo(&mut self, redo: bool) {
        let (from, to) = if redo {
            (&mut self.edit_redo, &mut self.edit_undo)
        } else {
            (&mut self.edit_undo, &mut self.edit_redo)
        };
        if let Some(snapshot) = from.pop() {
            to.push(EditorSnapshot {
                clips: self.edit_clips.clone(),
                selected: self.edit_selected,
                playhead: self.edit_playhead,
            });
            self.edit_clips = snapshot.clips;
            self.edit_selected = snapshot.selected;
            self.edit_playhead = snapshot.playhead;
            self.status = if redo {
                "Änderung wiederholt"
            } else {
                "Änderung rückgängig"
            }
            .into();
        }
    }
    fn editor_import(&mut self) {
        if let Some(paths) = rfd::FileDialog::new()
            .add_filter("Videos", &["mp4", "mov", "mkv", "webm", "avi", "m4v"])
            .pick_files()
        {
            self.editor_snapshot();
            let mut duration_fallback = false;
            for path in paths {
                let Some(name) = path.file_name().map(|n| n.to_string_lossy().to_string()) else {
                    continue;
                };
                let found = probe_duration(&path);
                if found.is_none() {
                    duration_fallback = true;
                }
                let duration = found.unwrap_or(30.0).clamp(0.1, 86_400.0);
                self.edit_clips.push(EditClip {
                    path,
                    name,
                    duration,
                    start: 0.0,
                    end: duration,
                    fade_in: 0.0,
                    fade_out: 0.0,
                });
            }
            self.edit_selected = self.edit_clips.len().checked_sub(1);
            self.edit_playhead = self
                .edit_clips
                .iter()
                .take(self.edit_clips.len().saturating_sub(1))
                .map(EditClip::length)
                .sum();
            self.status = if duration_fallback { "Dauer nicht erkannt: 30 s gesetzt. Passe „Quelldauer“ pro Clip an oder installiere ffprobe." }
                else { "Video(s) importiert; Dauer wurde mit ffprobe erkannt." }.into();
        }
    }
    fn editor_export(&mut self) {
        if self.editor_exporting {
            return;
        }
        let Some(i) = self.edit_selected else { return };
        let Some(output) = rfd::FileDialog::new()
            .set_file_name("Vexon-Clip.mp4")
            .save_file()
        else {
            return;
        };
        let clip = self.edit_clips[i].clone();
        let tx = self.tx.clone();
        self.editor_exporting = true;
        self.status = "Clip wird über FFmpeg exportiert …".into();
        thread::spawn(move || {
            let result = export_clip(&clip, &output).map(|_| output.display().to_string());
            let _ = tx.send(Event::Export(result));
        });
    }
}

fn probe_duration(path: &std::path::Path) -> Option<f32> {
    let output = Command::new("ffprobe")
        .args([
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "default=noprint_wrappers=1:nokey=1",
        ])
        .arg(path)
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    String::from_utf8_lossy(&output.stdout)
        .trim()
        .parse::<f32>()
        .ok()
        .filter(|d| d.is_finite() && *d > 0.0)
}

fn export_clip(clip: &EditClip, output: &std::path::Path) -> Result<(), String> {
    let length = clip.length();
    let mut filters = Vec::new();
    if clip.fade_in > 0.0 {
        filters.push(format!("fade=t=in:st=0:d={}", clip.fade_in.min(length)));
    }
    if clip.fade_out > 0.0 {
        filters.push(format!(
            "fade=t=out:st={}:d={}",
            (length - clip.fade_out).max(0.0),
            clip.fade_out.min(length)
        ));
    }
    let mut command = Command::new("ffmpeg");
    command
        .args(["-y", "-ss", &clip.start.to_string(), "-i"])
        .arg(&clip.path)
        .args(["-t", &length.to_string()]);
    if !filters.is_empty() {
        command.arg("-vf").arg(filters.join(","));
    }
    let result = command
        .args([
            "-map", "0:v:0", "-map", "0:a?", "-c:v", "libx264", "-preset", "veryfast", "-crf",
            "20", "-c:a", "aac",
        ])
        .arg(output)
        .output()
        .map_err(|_| {
            "FFmpeg fehlt. Installiere FFmpeg und füge ffmpeg.exe zum PATH hinzu.".to_owned()
        })?;
    if result.status.success() {
        Ok(())
    } else {
        Err(format!(
            "FFmpeg-Export fehlgeschlagen: {}",
            String::from_utf8_lossy(&result.stderr)
                .chars()
                .rev()
                .take(500)
                .collect::<String>()
                .chars()
                .rev()
                .collect::<String>()
        ))
    }
}

fn request_chat(
    client: reqwest::blocking::Client,
    cookie: Option<String>,
    messages: Vec<Value>,
    language: String,
) -> Result<String, String> {
    let mut request = client.post(format!("{API}/api/chat"));
    if let Some(cookie) = cookie {
        request = request.header(reqwest::header::COOKIE, cookie);
    }
    let response = request
        .json(&json!({"messages":messages,"language":language}))
        .send()
        .map_err(|e| e.to_string())?;
    if !response.status().is_success() {
        return Err(format!("HTTP {}", response.status()));
    }
    let data: Value = response.json().map_err(|e| e.to_string())?;
    data["content"]
        .as_str()
        .filter(|s| !s.is_empty())
        .map(str::to_owned)
        .ok_or_else(|| "Leere Antwort".into())
}

fn spoken_text(text: &str) -> String {
    text.split("```")
        .enumerate()
        .map(|(i, part)| {
            if i % 2 == 1 {
                " Codeblock. ".into()
            } else {
                part.replace('`', "")
            }
        })
        .collect::<String>()
        .chars()
        .take(1200)
        .collect()
}

#[cfg(target_os = "windows")]
fn powershell(script: &str) -> Command {
    let mut cmd = Command::new("powershell.exe");
    cmd.args([
        "-NoProfile",
        "-NonInteractive",
        "-WindowStyle",
        "Hidden",
        "-STA",
        "-Command",
        script,
    ]);
    cmd
}
#[cfg(target_os = "windows")]
fn run_process(
    mut cmd: Command,
    input: Option<&str>,
    cancel: &AtomicBool,
) -> Result<String, String> {
    cmd.stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .stdin(Stdio::piped());
    let mut child = cmd.spawn().map_err(|e| e.to_string())?;
    if let Some(mut stdin) = child.stdin.take() {
        if let Some(text) = input {
            let _ = stdin.write_all(text.as_bytes());
        }
    }
    loop {
        if cancel.load(Ordering::SeqCst) {
            let _ = child.kill();
            let _ = child.wait();
            return Err("Sprache gestoppt".into());
        }
        match child.try_wait().map_err(|e| e.to_string())? {
            Some(status) => {
                let output = child.wait_with_output().map_err(|e| e.to_string())?;
                if status.success() {
                    return Ok(String::from_utf8_lossy(&output.stdout).trim().to_owned());
                }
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
    run_process(cmd, None, cancel)
        .map_err(|_| "Mikrofon oder Windows-Spracherkennung nicht verfügbar".into())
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
fn system_speech(_: &str, _: &str, _: &AtomicBool) -> Result<String, String> {
    Err("Nicht verfügbar".into())
}

fn eleven_speech(
    client: &reqwest::blocking::Client,
    cookie: Option<&str>,
    text: &str,
    cancel: &AtomicBool,
) -> bool {
    #[cfg(target_os = "windows")]
    {
        let mut request = client.post(format!("{API}/api/speech"));
        if let Some(cookie) = cookie {
            request = request.header(reqwest::header::COOKIE, cookie);
        }
        let response = match request.json(&json!({"text":text})).send() {
            Ok(response) if response.status().is_success() => response,
            _ => return false,
        };
        let audio = match response.bytes() {
            Ok(bytes) => bytes,
            Err(_) => return false,
        };
        if cancel.load(Ordering::SeqCst) {
            return false;
        }
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos();
        let path = std::env::temp_dir().join(format!("vexon-{stamp}.mp3"));
        if std::fs::write(&path, audio).is_err() {
            return false;
        }
        let mut cmd = powershell(include_str!("play.ps1"));
        cmd.env("VEXON_AUDIO_PATH", &path);
        let ok = run_process(cmd, None, cancel).is_ok();
        let _ = std::fs::remove_file(path);
        ok
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = (client, cookie, text, cancel);
        false
    }
}

fn core(ui: &mut egui::Ui, time: f64, active: bool, animate: bool) {
    let width = ui.available_width().clamp(100.0, 360.0);
    let (rect, _) = ui.allocate_exact_size(Vec2::new(width, width), egui::Sense::hover());
    let painter = ui.painter_at(rect);
    let center = rect.center();
    let r = width * 0.38;
    let phase = if animate { time as f32 * 0.25 } else { 0.0 };
    let cyan = Color32::from_rgb(240, 170, 135);
    let blue = Color32::from_rgb(255, 191, 158);
    painter.rect_filled(rect, 14.0, Color32::from_rgb(25, 24, 22));
    let glow_center = center + Vec2::new(0.0, -width * 0.08);
    for i in (0..16).rev() {
        let t = i as f32 / 15.0;
        let mix = |a: u8, b: u8| (a as f32 + (b as f32 - a as f32) * t) as u8;
        let color = Color32::from_rgb(mix(72, 25), mix(49, 24), mix(38, 22));
        painter.circle_filled(glow_center, width * (0.10 + 0.78 * t), color);
    }
    for i in 1..=12 {
        painter.circle_stroke(
            center,
            r * i as f32 / 10.0,
            Stroke::new(1.0_f32, Color32::from_rgba_unmultiplied(240, 170, 135, 40)),
        );
    }
    for i in 0..120 {
        let a = i as f32 * std::f32::consts::TAU / 120.0;
        let v = egui::vec2(a.cos(), a.sin());
        let inner = r * if i % 5 == 0 { 1.10 } else { 1.15 };
        painter.line_segment(
            [center + v * inner, center + v * r * 1.19],
            Stroke::new(1.0_f32, cyan),
        );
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
        let points = (0..=32)
            .map(|j| project(u, j as f32 * std::f32::consts::TAU / 32.0))
            .collect::<Vec<_>>();
        painter.add(egui::Shape::line(
            points,
            Stroke::new(1.0_f32, cyan.gamma_multiply(0.65)),
        ));
    }
    for i in 0..16 {
        let v = i as f32 * std::f32::consts::TAU / 16.0;
        let points = (0..=64)
            .map(|j| project(j as f32 * std::f32::consts::TAU / 64.0, v))
            .collect::<Vec<_>>();
        painter.add(egui::Shape::line(
            points,
            Stroke::new(1.0_f32, blue.gamma_multiply(0.7)),
        ));
    }
    painter.text(
        rect.left_top() + egui::vec2(12.0, 12.0),
        Align2::LEFT_TOP,
        if active {
            "● CORE AKTIV"
        } else {
            "● CORE BEREIT"
        },
        FontId::monospace(11.0),
        cyan,
    );
}

impl eframe::App for App {
    fn update(&mut self, ctx: &egui::Context, _: &mut eframe::Frame) {
        self.events();
        if !self.logged_in {
            let page = Color32::from_rgb(25, 24, 22);
            let surface = Color32::from_rgb(39, 36, 31);
            let border = Color32::from_rgb(69, 64, 53);
            let accent = Color32::from_rgb(240, 170, 135);
            let muted = Color32::from_rgb(194, 185, 169);
            egui::CentralPanel::default()
                .frame(
                    egui::Frame::new()
                        .fill(page)
                        .inner_margin(egui::Margin::same(24)),
                )
                .show(ctx, |ui| {
                    ui.vertical_centered(|ui| {
                        ui.add_space((ui.available_height() * 0.13).max(28.0));
                        egui::Frame::new()
                            .fill(surface)
                            .stroke(Stroke::new(1.0_f32, border))
                            .corner_radius(egui::CornerRadius::same(18))
                            .inner_margin(egui::Margin::same(28))
                            .show(ui, |ui| {
                                ui.set_max_width(440.0);
                                ui.heading(egui::RichText::new("VEXON").color(accent).strong());
                                ui.label(
                                    egui::RichText::new("VGPT 5.3.1  /  SECURE ACCESS")
                                        .color(muted)
                                        .monospace()
                                        .small(),
                                );
                                ui.add_space(15.0);
                                ui.heading("Anmelden");
                                ui.label(
                                    egui::RichText::new("E-Mail, Passwort und Authenticator-Code")
                                        .color(muted),
                                );
                                ui.add_space(12.0);
                                ui.label("E-Mail-Adresse");
                                ui.text_edit_singleline(&mut self.auth_email);
                                ui.label("Passwort");
                                ui.add(
                                    egui::TextEdit::singleline(&mut self.auth_password)
                                        .password(true),
                                );
                                ui.label("Authenticator- oder Wiederherstellungscode");
                                ui.add(
                                    egui::TextEdit::singleline(&mut self.auth_code)
                                        .hint_text("6-stelliger Code"),
                                );
                                if ui
                                    .add_enabled(
                                        !self.auth_busy,
                                        egui::Button::new(if self.auth_busy {
                                            "Prüfe Anmeldung …"
                                        } else {
                                            "Anmelden"
                                        })
                                        .fill(accent),
                                    )
                                    .clicked()
                                {
                                    self.login();
                                }
                                ui.add_space(8.0);
                                ui.hyperlink_to(
                                    "Konto erstellen und 2FA einrichten",
                                    "https://vexon-core.pages.dev/",
                                );
                                ui.add_space(8.0);
                                ui.label(
                                    egui::RichText::new(&self.auth_status).color(muted).small(),
                                );
                            });
                    });
                });
            ctx.request_repaint_after(Duration::from_millis(100));
            return;
        }
        if self.view == View::Video && !ctx.wants_keyboard_input() {
            let (left, right, shift, delete, undo, redo) = ctx.input(|i| {
                (
                    i.key_pressed(egui::Key::ArrowLeft),
                    i.key_pressed(egui::Key::ArrowRight),
                    i.modifiers.shift,
                    i.key_pressed(egui::Key::Delete) || i.key_pressed(egui::Key::Backspace),
                    i.modifiers.command && i.key_pressed(egui::Key::Z),
                    i.modifiers.command && i.modifiers.shift && i.key_pressed(egui::Key::Z),
                )
            });
            let jump = if shift { 5.0 } else { 0.25 };
            if left {
                self.edit_playhead = (self.edit_playhead - jump).max(0.0);
            }
            if right {
                self.edit_playhead =
                    (self.edit_playhead + jump).min(editor_total(&self.edit_clips));
            }
            if delete && self.edit_selected.is_some() {
                self.editor_snapshot();
                if let Some(i) = self.edit_selected {
                    self.edit_clips.remove(i);
                }
                self.edit_selected = self.edit_clips.len().checked_sub(1);
                self.edit_playhead = self.edit_playhead.min(editor_total(&self.edit_clips));
            }
            if redo {
                self.editor_undo(true);
            } else if undo {
                self.editor_undo(false);
            }
        }
        let time = ctx.input(|i| i.time);
        let page = Color32::from_rgb(25, 24, 22);
        let sidebar = Color32::from_rgb(33, 31, 27);
        let surface = Color32::from_rgb(39, 36, 31);
        let raised = Color32::from_rgb(48, 44, 37);
        let border = Color32::from_rgb(69, 64, 53);
        let accent = Color32::from_rgb(240, 170, 135);
        let muted = Color32::from_rgb(194, 185, 169);
        egui::TopBottomPanel::top("top")
            .frame(
                egui::Frame::new()
                    .fill(sidebar)
                    .inner_margin(egui::Margin::symmetric(20, 12))
                    .stroke(Stroke::new(1.0_f32, border)),
            )
            .show(ctx, |ui| {
                ui.horizontal(|ui| {
                    ui.heading(egui::RichText::new("VEXON").color(accent).strong());
                    ui.label(
                        egui::RichText::new("VGPT 5.3.1  /  APP 0.4.2")
                            .color(muted)
                            .monospace()
                            .small(),
                    );
                });
            });
        egui::SidePanel::left("sidebar")
            .default_width(276.0)
            .min_width(220.0)
            .resizable(false)
            .frame(
                egui::Frame::new()
                    .fill(sidebar)
                    .inner_margin(egui::Margin::same(16))
                    .stroke(Stroke::new(1.0_f32, border)),
            )
            .show(ctx, |ui| {
                ui.label(
                    egui::RichText::new("VISUAL CORE")
                        .color(muted)
                        .monospace()
                        .small(),
                );
                ui.add_space(8.0);
                egui::Frame::new()
                    .fill(page)
                    .stroke(Stroke::new(1.0_f32, border))
                    .corner_radius(egui::CornerRadius::same(14))
                    .inner_margin(egui::Margin::same(5))
                    .show(ui, |ui| {
                        core(
                            ui,
                            time,
                            self.busy || self.listening || self.speaking,
                            self.animate,
                        );
                    });
                ui.add_space(18.0);
                ui.label(
                    egui::RichText::new("ARBEITSBEREICH")
                        .color(muted)
                        .monospace()
                        .small(),
                );
                ui.add_space(7.0);
                for (view, label) in [
                    (View::Chat, "VGPT Chat"),
                    (View::Core, "Visual Core"),
                    (View::Video, "Video Editor"),
                    (View::Rules, "Agent-Leitlinien"),
                    (View::Settings, "Einstellungen"),
                ] {
                    if ui
                        .add_sized(
                            [ui.available_width(), 38.0],
                            egui::Button::new(label).selected(self.view == view),
                        )
                        .clicked()
                    {
                        self.view = view;
                    }
                }
                ui.separator();
                ui.label(
                    egui::RichText::new("SPRACHE")
                        .color(muted)
                        .monospace()
                        .small(),
                );
                ui.add_space(6.0);
                if ui
                    .add_sized(
                        [ui.available_width(), 38.0],
                        egui::Button::new(if self.listening {
                            "Mikrofon aktiv"
                        } else {
                            "Sprechen"
                        })
                        .fill(if self.listening { raised } else { accent })
                        .stroke(Stroke::new(1.0_f32, accent)),
                    )
                    .clicked()
                {
                    self.listen();
                }
                if ui.checkbox(&mut self.hands_free, "Freihändig").changed() {
                    if self.hands_free {
                        self.listen();
                    } else {
                        self.stop_voice();
                    }
                }
                if ui.button("Sprache stoppen").clicked() {
                    self.hands_free = false;
                    self.stop_voice();
                }
                ui.checkbox(&mut self.animate, "Animation");
            });
        egui::CentralPanel::default().frame(egui::Frame::new().fill(page).inner_margin(egui::Margin::same(24))).show(ctx, |ui| {
            match self.view {
                View::Chat => {
                    ui.set_max_width(1040.0);
                    ui.heading(egui::RichText::new("VGPT 5.3.1").size(30.0).strong());
                    ui.label(egui::RichText::new("Dein Assistent für Code, Ideen und tägliche Aufgaben.").color(muted));
                    ui.add_space(18.0);
                    egui::Frame::new().fill(surface).stroke(Stroke::new(1.0_f32, border)).corner_radius(egui::CornerRadius::same(16)).inner_margin(egui::Margin::same(16)).show(ui, |ui| {
                        egui::ScrollArea::vertical().id_salt("chat").stick_to_bottom(true)
                            .max_height((ui.available_height() - 148.0).max(100.0)).show(ui, |ui| {
                            if self.messages.is_empty() {
                                ui.add_space(18.0);
                                ui.label(egui::RichText::new("Willkommen bei VGPT").size(20.0).strong().color(accent));
                                ui.label(egui::RichText::new("Schreib eine Nachricht, um loszulegen.").color(muted));
                                ui.add_space(12.0);
                            }
                            for message in &self.messages {
                                let is_user = message.role == "user";
                                let fill = if is_user { Color32::from_rgb(72, 49, 38) } else { raised };
                                egui::Frame::new().fill(fill).stroke(Stroke::new(1.0_f32, border)).corner_radius(egui::CornerRadius::same(12)).inner_margin(egui::Margin::same(13)).show(ui, |ui| {
                                    ui.label(egui::RichText::new(if is_user { "DU" } else { "VGPT 5.3.1" }).strong().color(accent).small());
                                    ui.add_space(4.0);
                                    ui.label(&message.content);
                                });
                                ui.add_space(9.0);
                            }
                        });
                        ui.add_space(10.0);
                        ui.add(egui::TextEdit::multiline(&mut self.draft).desired_rows(3).desired_width(f32::INFINITY).hint_text("Schreib eine Nachricht an VGPT …"));
                        ui.add_space(7.0);
                        ui.horizontal_wrapped(|ui| {
                            if ui.add_enabled(!self.busy, egui::Button::new("Senden").fill(accent)).clicked() { self.submit(); }
                            if ui.button("Textdatei anhängen").clicked() { self.attach(); }
                            if let Some((name, _)) = &self.attachment {
                                ui.label(egui::RichText::new(name).color(muted));
                                if ui.button("Entfernen").clicked() { self.attachment = None; }
                            }
                        });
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
                View::Video => editor_ui(ui, self),
                View::Rules => {
                    ui.heading("Agent-Leitlinien");
                    ui.label("Leitlinien für VGPT 5.3.1.");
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
                    if ui.button("Stimme testen").clicked() { self.speak("VGPT 5.3.1 ist bereit.".into()); }
                    ui.checkbox(&mut self.animate, "Core-Animation");
                    ui.label("Der Agent verwendet Vexon Cloud für KI-Antworten. Anhänge werden erst beim Senden übertragen.");
                    ui.separator();
                    ui.label(format!("Angemeldet als {}", self.auth_email));
                    if ui.add_enabled(!self.auth_busy, egui::Button::new("Abmelden")).clicked() { self.logout(); }
                }
            }
            ui.add_space(10.0);
            ui.label(egui::RichText::new(&self.status).color(muted).small());
        });
        if self.animate || self.busy || self.listening || self.speaking {
            ctx.request_repaint_after(Duration::from_millis(33));
        } else {
            ctx.request_repaint_after(Duration::from_millis(250));
        }
    }
}

fn editor_ui(ui: &mut egui::Ui, app: &mut App) {
    ui.heading("Vexon Video Studio");
    ui.label("Native Timeline · lokale Dateien bleiben auf deinem Gerät");
    ui.horizontal_wrapped(|ui| {
        if ui.button("Videos importieren").clicked() {
            app.editor_import();
        }
        if ui
            .add_enabled(
                app.edit_selected.is_some() && !app.editor_exporting,
                egui::Button::new(if app.editor_exporting {
                    "Export läuft …"
                } else {
                    "Ausgewählten Clip exportieren"
                }),
            )
            .clicked()
        {
            app.editor_export();
        }
        if ui
            .add_enabled(!app.edit_undo.is_empty(), egui::Button::new("Rückgängig"))
            .clicked()
        {
            app.editor_undo(false);
        }
        if ui
            .add_enabled(!app.edit_redo.is_empty(), egui::Button::new("Wiederholen"))
            .clicked()
        {
            app.editor_undo(true);
        }
        if ui
            .button("−")
            .on_hover_text("Timeline verkleinern")
            .clicked()
        {
            app.edit_zoom = (app.edit_zoom / 1.25).max(0.25);
        }
        ui.label(format!("{} %", (app.edit_zoom * 100.0).round() as u32));
        if ui
            .button("+")
            .on_hover_text("Timeline vergrößern")
            .clicked()
        {
            app.edit_zoom = (app.edit_zoom * 1.25).min(8.0);
        }
        if ui.button("Einpassen").clicked() {
            app.edit_zoom = 1.0;
        }
        if ui.button("Teilen").clicked() {
            if let Some(i) = app.edit_selected {
                let clip = &app.edit_clips[i];
                let offset = app.edit_playhead
                    - app
                        .edit_clips
                        .iter()
                        .take(i)
                        .map(EditClip::length)
                        .sum::<f32>();
                let split = clip.start + offset.clamp(0.0, clip.length());
                if split > clip.start + 0.05 && split < clip.end - 0.05 {
                    app.editor_snapshot();
                    let mut right = app.edit_clips[i].clone();
                    right.start = split;
                    app.edit_clips[i].end = split;
                    app.edit_clips.insert(i + 1, right);
                    app.edit_selected = Some(i + 1);
                }
            }
        }
        if ui
            .add_enabled(app.edit_selected.is_some(), egui::Button::new("Entfernen"))
            .clicked()
        {
            app.editor_snapshot();
            if let Some(i) = app.edit_selected {
                app.edit_clips.remove(i);
            }
            app.edit_selected = app.edit_clips.len().checked_sub(1);
            app.edit_playhead = app.edit_playhead.min(editor_total(&app.edit_clips));
        }
    });
    ui.separator();
    if app.edit_clips.is_empty() {
        ui.group(|ui| { ui.add_space(24.0); ui.heading("Importiere ein Video, um loszulegen"); ui.label("Trimme Clips direkt an den Kanten, ziehe den Abspielkopf und passe Ein- und Ausblendungen an."); ui.add_space(24.0); });
        return;
    }
    let total = editor_total(&app.edit_clips);
    ui.horizontal(|ui| {
        if ui.button("Ausgewählten Clip öffnen").clicked() {
            if let Some(i) = app.edit_selected {
                let path = app.edit_clips[i].path.clone();
                if open_media(&path).is_err() {
                    app.status = "Clip konnte nicht geöffnet werden".into();
                }
            }
        }
        ui.label(format!(
            "Position {:.2} s / {:.2} s",
            app.edit_playhead, total
        ));
    });
    let viewport = ui.available_width().max(260.0);
    let pixels_per_second = (viewport / total.max(1.0) * app.edit_zoom).max(2.0);
    egui::ScrollArea::horizontal()
        .auto_shrink([false, false])
        .show(ui, |ui| {
            let width = (total * pixels_per_second).max(viewport).max(320.0);
            let (rect, response) =
                ui.allocate_exact_size(Vec2::new(width, 112.0), egui::Sense::click_and_drag());
            let painter = ui.painter_at(rect);
            painter.rect_filled(rect, 8.0, Color32::from_rgb(32, 30, 26));
            let step = if pixels_per_second > 70.0 {
                1.0
            } else if pixels_per_second > 24.0 {
                2.0
            } else {
                5.0
            };
            let mut tick = 0.0;
            while tick <= total {
                let x = rect.left() + tick * pixels_per_second;
                painter.line_segment(
                    [Pos2::new(x, rect.top()), Pos2::new(x, rect.bottom())],
                    Stroke::new(1.0_f32, Color32::from_gray(52)),
                );
                painter.text(
                    Pos2::new(x + 4.0, rect.top() + 4.0),
                    Align2::LEFT_TOP,
                    format!("{tick:.0}s"),
                    FontId::monospace(10.0),
                    Color32::from_gray(175),
                );
                tick += step;
            }
            let mut cursor = 0.0;
            let mut clip_rects = Vec::new();
            for (i, clip) in app.edit_clips.iter().enumerate() {
                let left = rect.left() + cursor * pixels_per_second;
                let right = left + (clip.length() * pixels_per_second).max(10.0);
                let r = egui::Rect::from_min_max(
                    Pos2::new(left, rect.top() + 31.0),
                    Pos2::new(right, rect.bottom() - 8.0),
                );
                let color = if app.edit_selected == Some(i) {
                    Color32::from_rgb(72, 49, 38)
                } else {
                    Color32::from_rgb(48, 44, 37)
                };
                painter.rect_filled(r, 5.0, color);
                painter.rect_stroke(
                    r,
                    5.0,
                    Stroke::new(1.0_f32, Color32::from_rgb(69, 64, 53)),
                    egui::StrokeKind::Inside,
                );
                painter.text(
                    r.left_center() + Vec2::new(12.0, 0.0),
                    Align2::LEFT_CENTER,
                    &clip.name,
                    FontId::proportional(11.0),
                    Color32::from_rgb(243, 238, 228),
                );
                painter.rect_filled(
                    egui::Rect::from_min_max(r.min, Pos2::new(r.left() + 9.0, r.bottom())),
                    4.0,
                    Color32::from_rgb(240, 170, 135),
                );
                painter.rect_filled(
                    egui::Rect::from_min_max(Pos2::new(r.right() - 9.0, r.top()), r.max),
                    4.0,
                    Color32::from_rgb(240, 170, 135),
                );
                clip_rects.push((i, r));
                cursor += clip.length();
            }
            if response.drag_started() {
                if let Some(pointer) = response.interact_pointer_pos() {
                    app.editor_snapshot();
                    let mut mode = EditorDrag::Playhead;
                    for (i, r) in &clip_rects {
                        if r.contains(pointer) {
                            app.edit_selected = Some(*i);
                            if pointer.x <= r.left() + 11.0 {
                                mode = EditorDrag::TrimStart(*i, app.edit_clips[*i].start);
                            } else if pointer.x >= r.right() - 11.0 {
                                mode = EditorDrag::TrimEnd(*i, app.edit_clips[*i].end);
                            }
                            break;
                        }
                    }
                    app.edit_drag = Some(mode);
                }
            }
            if response.dragged() {
                if let (Some(pointer), Some(mode)) =
                    (response.interact_pointer_pos(), app.edit_drag)
                {
                    match mode {
                        EditorDrag::Playhead => {
                            app.edit_playhead = ((pointer.x - rect.left()) / pixels_per_second)
                                .clamp(0.0, editor_total(&app.edit_clips))
                        }
                        EditorDrag::TrimStart(i, original) => {
                            let delta = response.drag_delta().x / pixels_per_second;
                            app.edit_clips[i].start =
                                (original + delta).clamp(0.0, app.edit_clips[i].end - 0.05);
                        }
                        EditorDrag::TrimEnd(i, original) => {
                            let delta = response.drag_delta().x / pixels_per_second;
                            app.edit_clips[i].end = (original + delta)
                                .clamp(app.edit_clips[i].start + 0.05, app.edit_clips[i].duration);
                        }
                    }
                }
            }
            if response.drag_stopped() {
                app.edit_drag = None;
            }
            if response.clicked() {
                if let Some(pointer) = response.interact_pointer_pos() {
                    app.edit_playhead =
                        ((pointer.x - rect.left()) / pixels_per_second).clamp(0.0, total);
                    if let Some((i, _)) = clip_rects.iter().find(|(_, r)| r.contains(pointer)) {
                        app.edit_selected = Some(*i);
                    }
                }
            }
            let head_x = rect.left() + app.edit_playhead * pixels_per_second;
            painter.line_segment(
                [
                    Pos2::new(head_x, rect.top()),
                    Pos2::new(head_x, rect.bottom()),
                ],
                Stroke::new(2.0_f32, Color32::from_rgb(240, 170, 135)),
            );
        });
    if let Some(i) = app.edit_selected.filter(|i| *i < app.edit_clips.len()) {
        ui.separator();
        ui.heading(format!("Clip · {}", app.edit_clips[i].name));
        ui.label(app.edit_clips[i].path.display().to_string());
        let mut start = app.edit_clips[i].start;
        let mut end = app.edit_clips[i].end;
        let mut duration = app.edit_clips[i].duration;
        let mut fade_in = app.edit_clips[i].fade_in;
        let mut fade_out = app.edit_clips[i].fade_out;
        ui.horizontal(|ui| {
            ui.label("Start");
            ui.add(
                egui::DragValue::new(&mut start)
                    .range(0.0..=duration)
                    .speed(0.1)
                    .suffix(" s"),
            );
            ui.label("Ende");
            ui.add(
                egui::DragValue::new(&mut end)
                    .range(0.05..=duration)
                    .speed(0.1)
                    .suffix(" s"),
            );
            ui.label("Quelldauer");
            ui.add(
                egui::DragValue::new(&mut duration)
                    .range(0.1..=86400.0)
                    .speed(0.2)
                    .suffix(" s"),
            );
        });
        ui.horizontal(|ui| {
            ui.label("Einblenden");
            ui.add(
                egui::DragValue::new(&mut fade_in)
                    .range(0.0..=10.0)
                    .speed(0.1)
                    .suffix(" s"),
            );
            ui.label("Ausblenden");
            ui.add(
                egui::DragValue::new(&mut fade_out)
                    .range(0.0..=10.0)
                    .speed(0.1)
                    .suffix(" s"),
            );
        });
        let mut slider = app.edit_playhead;
        if ui
            .add(egui::Slider::new(&mut slider, 0.0..=total).text("Abspielkopf"))
            .changed()
        {
            app.edit_playhead = slider;
        }
        if [start, end, duration, fade_in, fade_out]
            != [
                app.edit_clips[i].start,
                app.edit_clips[i].end,
                app.edit_clips[i].duration,
                app.edit_clips[i].fade_in,
                app.edit_clips[i].fade_out,
            ]
        {
            app.editor_snapshot();
            let clip = &mut app.edit_clips[i];
            clip.duration = duration.max(0.1);
            clip.start = start.clamp(0.0, clip.duration - 0.05);
            clip.end = end.clamp(clip.start + 0.05, clip.duration);
            clip.fade_in = fade_in;
            clip.fade_out = fade_out;
        }
    }
    ui.label("Tastatur: ←/→ springen, Shift+←/→ 5 s, Entf entfernen, Strg/Cmd+Z rückgängig.");
}

fn editor_total(clips: &[EditClip]) -> f32 {
    clips.iter().map(EditClip::length).sum()
}

fn open_media(path: &std::path::Path) -> std::io::Result<()> {
    #[cfg(target_os = "windows")]
    {
        Command::new("cmd")
            .args(["/C", "start", ""])
            .arg(path)
            .spawn()
            .map(|_| ())
    }
    #[cfg(target_os = "macos")]
    {
        Command::new("open").arg(path).spawn().map(|_| ())
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        Command::new("xdg-open").arg(path).spawn().map(|_| ())
    }
}

fn vexon_visuals() -> egui::Visuals {
    let mut visuals = egui::Visuals::dark();
    let page = Color32::from_rgb(25, 24, 22);
    let sidebar = Color32::from_rgb(33, 31, 27);
    let surface = Color32::from_rgb(39, 36, 31);
    let raised = Color32::from_rgb(48, 44, 37);
    let hover = Color32::from_rgb(58, 53, 44);
    let border = Color32::from_rgb(69, 64, 53);
    let text = Color32::from_rgb(243, 238, 228);
    let muted = Color32::from_rgb(194, 185, 169);
    let accent = Color32::from_rgb(240, 170, 135);
    let accent_soft = Color32::from_rgb(72, 49, 38);
    visuals.window_fill = page;
    visuals.panel_fill = sidebar;
    visuals.extreme_bg_color = page;
    visuals.faint_bg_color = raised;
    visuals.code_bg_color = Color32::from_rgb(32, 30, 26);
    visuals.override_text_color = Some(text);
    visuals.hyperlink_color = accent;
    visuals.window_stroke = Stroke::new(1.0_f32, border);
    visuals.selection.bg_fill = accent_soft;
    visuals.selection.stroke = Stroke::new(1.0_f32, accent);
    visuals.widgets.noninteractive.bg_fill = surface;
    visuals.widgets.noninteractive.weak_bg_fill = surface;
    visuals.widgets.noninteractive.bg_stroke = Stroke::new(1.0_f32, border);
    visuals.widgets.noninteractive.fg_stroke = Stroke::new(1.0_f32, muted);
    visuals.widgets.inactive.bg_fill = raised;
    visuals.widgets.inactive.weak_bg_fill = raised;
    visuals.widgets.inactive.bg_stroke = Stroke::new(1.0_f32, border);
    visuals.widgets.inactive.fg_stroke = Stroke::new(1.0_f32, text);
    visuals.widgets.hovered.bg_fill = hover;
    visuals.widgets.hovered.weak_bg_fill = hover;
    visuals.widgets.hovered.bg_stroke = Stroke::new(1.0_f32, accent);
    visuals.widgets.hovered.fg_stroke = Stroke::new(1.5_f32, text);
    visuals.widgets.active.bg_fill = accent;
    visuals.widgets.active.weak_bg_fill = accent;
    visuals.widgets.active.bg_stroke = Stroke::new(1.0_f32, accent);
    visuals.widgets.active.fg_stroke = Stroke::new(1.5_f32, page);
    visuals
}

fn main() -> eframe::Result<()> {
    let options = eframe::NativeOptions {
        viewport: egui::ViewportBuilder::default()
            .with_inner_size([1050.0, 720.0])
            .with_min_inner_size([650.0, 450.0]),
        ..Default::default()
    };
    eframe::run_native(
        "Vexon Core",
        options,
        Box::new(|cc| {
            cc.egui_ctx.set_visuals(vexon_visuals());
            Ok(Box::new(App::default()))
        }),
    )
}
