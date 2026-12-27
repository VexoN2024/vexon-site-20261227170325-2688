use std::io::{Read, Write};
use std::net::TcpListener;
use std::process::Command;
use std::thread;
use std::time::Duration;

const PAGE: &str = include_str!("../../index.html");

fn open_browser(url: &str) {
    #[cfg(target_os = "windows")]
    let result = Command::new("cmd").args(["/C", "start", "", url]).spawn();
    #[cfg(target_os = "macos")]
    let result = Command::new("open").arg(url).spawn();
    #[cfg(all(unix, not(target_os = "macos")))]
    let result = Command::new("xdg-open").arg(url).spawn();
    if let Err(error) = result {
        eprintln!("Browser konnte nicht geöffnet werden: {error}");
    }
}

fn main() -> std::io::Result<()> {
    let listener = TcpListener::bind("127.0.0.1:0")?;
    let address = listener.local_addr()?;
    let url = format!("http://{address}/");
    println!("Vexon Desktop läuft unter {url}");
    println!("Dieses Fenster schließen oder Strg+C drücken, um Vexon zu beenden.");
    open_browser(&url);

    for connection in listener.incoming() {
        let Ok(mut stream) = connection else { continue };
        thread::spawn(move || {
            let _ = stream.set_read_timeout(Some(Duration::from_secs(3)));
            let _ = stream.set_write_timeout(Some(Duration::from_secs(5)));
            let mut buffer = [0_u8; 2048];
            let Ok(size) = stream.read(&mut buffer) else { return };
            let request = String::from_utf8_lossy(&buffer[..size]);
            let first_line = request.lines().next().unwrap_or("");
            let path = first_line.split_whitespace().nth(1).unwrap_or("");
            let is_page = first_line.starts_with("GET ")
                && (path == "/" || path.starts_with("/?"));
            let (status, content_type, body) = if is_page {
                ("200 OK", "text/html; charset=utf-8", PAGE.as_bytes())
            } else {
                ("404 Not Found", "text/plain; charset=utf-8", b"Not found".as_slice())
            };
            let headers = format!(
                "HTTP/1.1 {status}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                body.len()
            );
            let _ = stream.write_all(headers.as_bytes());
            let _ = stream.write_all(body);
        });
    }
    Ok(())
}
