//! Klasifikasi media, validasi lintas-tipe, konversi video/audio via ffmpeg, dan unduhan YouTube via yt-dlp.
use crate::jobs::Emit;
use serde_json::json;
use std::{
    io::{BufRead, BufReader},
    path::{Path, PathBuf},
    process::{Command, Stdio},
};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MediaKind {
    Image,
    Video,
    Audio,
    Unknown,
}

pub const VIDEO_EXTENSIONS: [&str; 8] = ["mp4", "mkv", "webm", "mov", "avi", "m4v", "flv", "wmv"];
pub const AUDIO_EXTENSIONS: [&str; 8] = ["mp3", "wav", "aac", "m4a", "flac", "ogg", "opus", "wma"];

pub fn classify_ext(ext: &str) -> MediaKind {
    let e = ext.trim_start_matches('.').to_ascii_lowercase();
    if crate::engine::EXTENSIONS.contains(&e.as_str()) || e == "avif" {
        MediaKind::Image
    } else if VIDEO_EXTENSIONS.contains(&e.as_str()) {
        MediaKind::Video
    } else if AUDIO_EXTENSIONS.contains(&e.as_str()) {
        MediaKind::Audio
    } else {
        MediaKind::Unknown
    }
}

pub fn classify_path(path: &Path) -> MediaKind {
    path.extension()
        .and_then(|e| e.to_str())
        .map(classify_ext)
        .unwrap_or(MediaKind::Unknown)
}

pub fn is_media_file(path: &Path) -> bool {
    matches!(classify_path(path), MediaKind::Video | MediaKind::Audio)
}

/// Pastikan berkas gambar tidak pernah bisa dikonversi menjadi video/audio dan sebaliknya.
pub fn validate_conversion(src_kind: MediaKind, target_ext: &str) -> Result<(), String> {
    let dst_kind = classify_ext(target_ext);
    match (src_kind, dst_kind) {
        (MediaKind::Image, MediaKind::Image) => Ok(()),
        (MediaKind::Image, MediaKind::Video | MediaKind::Audio) => {
            Err("File gambar tidak dapat dikonversi menjadi video atau audio.".into())
        }
        (MediaKind::Video, MediaKind::Video | MediaKind::Audio) => Ok(()),
        (MediaKind::Video, MediaKind::Image) => {
            Err("File video tidak dapat dikonversi menjadi gambar.".into())
        }
        (MediaKind::Audio, MediaKind::Audio) => Ok(()),
        (MediaKind::Audio, MediaKind::Image | MediaKind::Video) => {
            Err("File audio hanya dapat dikonversi ke format audio.".into())
        }
        _ => Err(format!("Format konversi tidak didukung ({target_ext}).")),
    }
}

pub fn find_tool(name: &str) -> Option<PathBuf> {
    let exe_name = if cfg!(windows) && !name.ends_with(".exe") {
        format!("{name}.exe")
    } else {
        name.to_string()
    };
    if let Ok(cur) = std::env::current_exe() {
        let beside = cur.with_file_name(&exe_name);
        if beside.is_file() {
            return Some(beside);
        }
        if let Some(parent) = cur.parent() {
            let in_tools = parent.join("tools").join(&exe_name);
            if in_tools.is_file() {
                return Some(in_tools);
            }
        }
    }
    Some(PathBuf::from(name))
}

fn hidden_cmd(bin: &Path) -> Command {
    #[allow(unused_mut)]
    let mut c = Command::new(bin);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x08000000); // CREATE_NO_WINDOW
    }
    c
}

pub fn media_in(dir: &Path, out: &mut Vec<PathBuf>) {
    let Ok(rd) = std::fs::read_dir(dir) else { return };
    for e in rd.flatten() {
        let p = e.path();
        match e.file_type() {
            Ok(t) if t.is_dir() => media_in(&p, out),
            Ok(t) if t.is_file() => {
                if matches!(classify_path(&p), MediaKind::Image | MediaKind::Video | MediaKind::Audio) {
                    out.push(p);
                }
            }
            _ => {}
        }
    }
}

pub fn unique_output_path(dir: &Path, name: &str, source: &Path, overwrite: bool) -> Result<PathBuf, String> {
    std::fs::create_dir_all(dir).map_err(|e| format!("Gagal membuat folder ({e})"))?;
    let src = std::fs::canonicalize(source).ok();
    let (stem, ext) = name.rsplit_once('.').unwrap_or((name, "mp4"));
    let mut n = 0;
    loop {
        let cand = dir.join(if n == 0 { name.to_string() } else { format!("{stem} ({n}).{ext}") });
        let is_source = src.is_some() && std::fs::canonicalize(&cand).ok() == src;
        if !is_source && (overwrite || !cand.exists()) {
            return Ok(cand);
        }
        n += 1;
    }
}

pub fn convert_media(
    source: &Path,
    out_dir: &Path,
    pattern: &str,
    target_ext: &str,
    quality: u8,
    overwrite: bool,
    cancel: Option<&std::sync::atomic::AtomicBool>,
) -> Result<Option<(u64, u64, String)>, String> {
    let src_kind = classify_path(source);
    let ext = target_ext.trim_start_matches('.').to_ascii_lowercase();
    validate_conversion(src_kind, &ext)?;

    let before = std::fs::metadata(source)
        .map_err(|e| format!("Berkas tidak bisa dibuka ({e})"))?
        .len();
    let out_name = crate::engine::file_name(source, pattern, &ext, "konversi");
    let out_path = unique_output_path(out_dir, &out_name, source, overwrite)?;

    let ffmpeg = find_tool("ffmpeg").ok_or("ffmpeg tidak ditemukan")?;
    let mut cmd = hidden_cmd(&ffmpeg);
    cmd.args(["-nostdin", "-y", "-i"]).arg(source);

    let crf = (34 - ((quality.clamp(1, 100) as i32 * 18) / 100)).clamp(16, 34).to_string();
    match ext.as_str() {
        "mp3" => {
            let q = (9 - ((quality.clamp(1, 100) as i32 * 9) / 100)).clamp(0, 9).to_string();
            cmd.args(["-vn", "-c:a", "libmp3lame", "-q:a", &q]);
        }
        "wav" => { cmd.args(["-vn", "-c:a", "pcm_s16le"]); }
        "aac" | "m4a" => { cmd.args(["-vn", "-c:a", "aac", "-b:a", "192k"]); }
        "flac" => { cmd.args(["-vn", "-c:a", "flac"]); }
        "ogg" => { cmd.args(["-vn", "-c:a", "libvorbis", "-q:a", "5"]); }
        "mp4" | "mov" | "mkv" => {
            cmd.args(["-c:v", "libx264", "-crf", &crf, "-preset", "medium", "-c:a", "aac", "-b:a", "192k"]);
            if ext == "mp4" { cmd.args(["-movflags", "+faststart"]); }
        }
        "webm" => { cmd.args(["-c:v", "libvpx-vp9", "-crf", &crf, "-b:v", "0", "-c:a", "libopus"]); }
        "avi" => { cmd.args(["-c:v", "mpeg4", "-q:v", "4", "-c:a", "libmp3lame", "-b:a", "192k"]); }
        _ => return Err(format!("Format keluaran media tidak didukung: {ext}")),
    }
    cmd.arg(&out_path)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped());

    let mut child = cmd.spawn().map_err(|e| {
        if e.kind() == std::io::ErrorKind::NotFound {
            if cfg!(target_os = "android") {
                "Konversi video/audio memerlukan ffmpeg yang belum tersedia di perangkat Android ini.".to_string()
            } else {
                "ffmpeg tidak ditemukan. Pasang ffmpeg atau jalankan Setup-dan-Jalankan.bat.".to_string()
            }
        } else {
            format!("Gagal menjalankan ffmpeg ({e})")
        }
    })?;

    loop {
        if cancel.is_some_and(|c| c.load(std::sync::atomic::Ordering::SeqCst)) {
            let _ = child.kill();
            let _ = child.wait();
            let _ = std::fs::remove_file(&out_path);
            return Ok(None);
        }
        match child.try_wait() {
            Ok(Some(status)) => {
                if !status.success() {
                    let _ = std::fs::remove_file(&out_path);
                    let mut msg = String::new();
                    if let Some(mut se) = child.stderr.take() {
                        use std::io::Read;
                        let _ = se.read_to_string(&mut msg);
                    }
                    let tail = msg.lines().last().unwrap_or("Konversi media gagal");
                    return Err(format!("ffmpeg gagal: {tail}"));
                }
                break;
            }
            Ok(None) => std::thread::sleep(std::time::Duration::from_millis(100)),
            Err(e) => {
                let _ = child.kill();
                let _ = std::fs::remove_file(&out_path);
                return Err(format!("Gagal memantau ffmpeg ({e})"));
            }
        }
    }

    let after = std::fs::metadata(&out_path).map(|m| m.len()).unwrap_or(0);
    Ok(Some((before, after, out_path.to_string_lossy().into_owned())))
}

pub fn download_youtube(url: &str, mode: &str, quality: &str, out_dir: &Path, emit: Emit) {
    let run_inner = || -> Result<String, String> {
        let u = url.trim();
        if !u.starts_with("http://") && !u.starts_with("https://") {
            return Err("Masukkan tautan YouTube yang valid (diawali http:// atau https://)".into());
        }
        std::fs::create_dir_all(out_dir).map_err(|e| format!("Folder tujuan tidak bisa dibuat ({e})"))?;

        let ytdlp = find_tool("yt-dlp").ok_or("yt-dlp tidak ditemukan")?;
        let mut cmd = hidden_cmd(&ytdlp);
        cmd.args(["--newline", "--no-playlist", "--progress"]);

        if let Some(ff) = find_tool("ffmpeg").filter(|p| p.is_file()) {
            if let Some(dir) = ff.parent() {
                cmd.arg("--ffmpeg-location").arg(dir);
            }
        }

        if mode == "mp3" {
            let aq = match quality { "320" => "0", "128" => "5", _ => "2" };
            cmd.args(["-x", "--audio-format", "mp3", "--audio-quality", aq]);
        } else {
            let fmt = match quality {
                "1080" => "bestvideo[height<=1080][ext=mp4]+bestaudio[ext=m4a]/best[height<=1080][ext=mp4]/best[height<=1080]",
                "720" => "bestvideo[height<=720][ext=mp4]+bestaudio[ext=m4a]/best[height<=720][ext=mp4]/best[height<=720]",
                "480" => "bestvideo[height<=480][ext=mp4]+bestaudio[ext=m4a]/best[height<=480][ext=mp4]/best[height<=480]",
                "360" => "bestvideo[height<=360][ext=mp4]+bestaudio[ext=m4a]/best[height<=360][ext=mp4]/best[height<=360]",
                _ => "bestvideo[ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best",
            };
            cmd.args(["-f", fmt, "--merge-output-format", "mp4"]);
        }

        let tmpl = out_dir.join("%(title)s.%(ext)s");
        cmd.arg("-o").arg(tmpl).arg(u);
        cmd.stdout(Stdio::piped()).stderr(Stdio::piped());

        emit("yt_progress", json!({"pct": 2, "status": "Menghubungi YouTube..."}));
        let mut child = cmd.spawn().map_err(|e| {
            if e.kind() == std::io::ErrorKind::NotFound {
                if cfg!(target_os = "android") {
                    "yt-dlp tidak tersedia di perangkat Android ini.".to_string()
                } else {
                    "yt-dlp tidak ditemukan. Pasang yt-dlp atau jalankan Setup-dan-Jalankan.bat.".to_string()
                }
            } else {
                format!("Gagal menjalankan yt-dlp ({e})")
            }
        })?;

        if let Some(stdout) = child.stdout.take() {
            let reader = BufReader::new(stdout);
            for line in reader.lines().map_while(Result::ok) {
                if let Some(pct) = parse_yt_pct(&line) {
                    emit("yt_progress", json!({"pct": pct, "status": line.trim()}));
                } else if line.contains("[ExtractAudio]") || line.contains("[Merger]") {
                    emit("yt_progress", json!({"pct": 95, "status": "Memproses & menggabungkan media..."}));
                }
            }
        }

        let status = child.wait().map_err(|e| format!("Proses unduhan terhenti ({e})"))?;
        if !status.success() {
            let mut err_msg = String::new();
            if let Some(mut se) = child.stderr.take() {
                use std::io::Read;
                let _ = se.read_to_string(&mut err_msg);
            }
            let tail = err_msg.lines().last().unwrap_or("Unduhan YouTube gagal");
            return Err(tail.to_string());
        }

        Ok(format!("Berhasil diunduh ke {}", out_dir.display()))
    };

    match run_inner() {
        Ok(msg) => emit("yt_done", json!({"ok": true, "message": msg, "out_dir": out_dir.to_string_lossy()})),
        Err(err) => emit("yt_done", json!({"ok": false, "message": err})),
    }
}

fn parse_yt_pct(line: &str) -> Option<u8> {
    let rest = line.strip_prefix("[download]")?.trim_start();
    let pct_str = rest.split('%').next()?.trim();
    let val: f32 = pct_str.parse().ok()?;
    Some(val.clamp(0.0, 100.0).round() as u8)
}
