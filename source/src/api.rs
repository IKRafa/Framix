//! Perintah dari UI. Bebas platform; dialog & buka folder ada di main.rs.
use crate::{engine::{self, Spec}, jobs::{self, Control, Emit}, media::{self, MediaKind}, store::{Settings, Store}};
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use serde_json::{json, Value};
use std::{io::Cursor, path::{Path, PathBuf}, sync::{atomic::Ordering::SeqCst, Arc, Mutex}, thread};

pub struct App {
    pub store: Arc<Mutex<Store>>,
    pub emit: Emit,
    job: Mutex<Option<Arc<Control>>>,
}

fn data_url(img: &image::DynamicImage, max: u32) -> String {
    let img = if img.width() > max || img.height() > max {
        img.resize(max, max, image::imageops::FilterType::Lanczos3)
    } else {
        img.clone()
    };
    let mut buf = Cursor::new(Vec::new());
    let mime = if img.color().has_alpha() {
        if image::DynamicImage::ImageRgba8(img.to_rgba8()).write_to(&mut buf, image::ImageFormat::Png).is_err() {
            return String::new();
        }
        "png"
    } else {
        let mut enc = image::codecs::jpeg::JpegEncoder::new_with_quality(&mut buf, 95);
        if enc.encode_image(&img.to_rgb8()).is_err() {
            return String::new();
        }
        "jpeg"
    };
    format!("data:image/{mime};base64,{}", B64.encode(buf.into_inner()))
}

fn describe(path: &Path) -> Value {
    let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let meta = std::fs::metadata(path).ok();
    let size = meta.as_ref().map_or(0, |m| m.len());
    let mtime = meta.and_then(|m| m.modified().ok()).and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map_or(0, |d| d.as_secs());
    let kind = media::classify_path(path);
    let kind_str = match kind {
        MediaKind::Image => "image",
        MediaKind::Video => "video",
        MediaKind::Audio => "audio",
        MediaKind::Unknown => "unknown",
    };
    let mut v = json!({"path": path.to_string_lossy(), "name": name, "size": size, "mtime": mtime, "kind": kind_str,
        "format": path.extension().map(|e| e.to_string_lossy().to_uppercase()).unwrap_or_default()});
    match kind {
        MediaKind::Video | MediaKind::Audio => {}
        _ => match engine::load(path) {
            Ok(l) => {
                v["kind"] = "image".into();
                v["w"] = l.img.width().into();
                v["h"] = l.img.height().into();
                v["format"] = format!("{:?}", l.format).to_uppercase().into();
                v["thumb"] = data_url(&l.img, 128).into();
            }
            Err(e) => v["error"] = e.into(),
        },
    }
    v
}

fn strings(v: &Value) -> Vec<String> {
    v.as_array().map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect()).unwrap_or_default()
}

impl App {
    pub fn new(data_dir: PathBuf, emit: Emit) -> Self {
        Self { store: Arc::new(Mutex::new(Store::open(data_dir))), emit, job: Mutex::new(None) }
    }

    fn state(&self) -> Value {
        let s = self.store.lock().unwrap();
        json!({"settings": s.settings, "history": s.history, "version": env!("CARGO_PKG_VERSION")})
    }

    pub fn handle(&self, cmd: &str, a: &Value) -> Result<Value, String> {
        let spec = || serde_json::from_value::<Spec>(a["spec"].clone()).map_err(|e| format!("Pengaturan tidak valid ({e})"));
        match cmd {
            "init" => Ok(self.state()),
            "add" => {
                let include_media = a["include_media"].as_bool().unwrap_or(false);
                let mut files = Vec::new();
                for p in strings(&a["paths"]).iter().map(PathBuf::from) {
                    if p.is_dir() {
                        if include_media { media::media_in(&p, &mut files) } else { engine::images_in(&p, &mut files) }
                    } else { files.push(p) }
                }
                files.sort();
                files.truncate(2000);
                Ok(Value::Array(files.iter().map(|p| describe(p)).collect()))
            }
            "preview" => {
                let path = a["path"].as_str().ok_or("Tidak ada berkas")?;
                let spec = spec()?;
                let l = engine::load(Path::new(path))?;
                let (sw, sh) = (l.img.width(), l.img.height());
                let ext = engine::extension(&spec, l.format);
                let img = engine::transform(l.img, &spec)?;
                let mut out = json!({"w": img.width(), "h": img.height(), "sw": sw, "sh": sh});
                if a["encode"].as_bool().unwrap_or(false) {
                    // ukuran = hasil encode sungguhan, bukan perkiraan
                    let data = engine::encode(&img, ext, &spec, l.exif.as_deref(), l.icc.as_deref())?;
                    out["size"] = data.len().into();
                    let decoded = image::load_from_memory(&data).ok(); // AVIF tak bisa di-decode: WebView yang menampilkan
                    out["url"] = match decoded {
                        Some(d) => data_url(&d, 1200).into(),
                        None => format!("data:image/{ext};base64,{}", B64.encode(&data)).into(),
                    };
                } else {
                    out["url"] = data_url(&img, 1600).into();
                }
                Ok(out)
            }
            "original" => {
                let l = engine::load(Path::new(a["path"].as_str().unwrap_or("")))?;
                Ok(json!({"url": data_url(&l.img, 1200), "w": l.img.width(), "h": l.img.height()}))
            }
            "conflicts" => {
                let spec = spec()?;
                let op = a["op"].as_str().unwrap_or("");
                Ok(json!(strings(&a["paths"]).iter().filter(|p| {
                    let p = Path::new(p);
                    let ext = if media::is_media_file(p) {
                        spec.format.to_ascii_lowercase()
                    } else {
                        let src = image::ImageFormat::from_path(p).unwrap_or(image::ImageFormat::Png);
                        engine::extension(&spec, src).to_string()
                    };
                    Path::new(&spec.out_dir).join(engine::file_name(p, &spec.pattern, &ext, op)).exists()
                }).count()))
            }
            "yt_download" => {
                let url = a["url"].as_str().unwrap_or("").trim().to_string();
                let mode = a["mode"].as_str().unwrap_or("mp4").to_string();
                let quality = a["quality"].as_str().unwrap_or("best").to_string();
                let out_dir = a["out_dir"].as_str().unwrap_or("").trim().to_string();
                if url.is_empty() { return Err("Masukkan tautan YouTube terlebih dahulu".into()); }
                if out_dir.is_empty() { return Err("Pilih folder tujuan terlebih dahulu".into()); }
                let emit = self.emit.clone();
                thread::spawn(move || media::download_youtube(&url, &mode, &quality, Path::new(&out_dir), emit));
                Ok(Value::Null)
            }
            "run" => {
                let mut spec = spec()?;
                let paths = strings(&a["paths"]);
                if paths.is_empty() { return Err("Belum ada berkas yang bisa diproses".into()); }
                if spec.out_dir.trim().is_empty() { return Err("Pilih folder tujuan terlebih dahulu".into()); }
                let mut job = self.job.lock().unwrap();
                // Arc hanya dipegang thread pekerja selama berjalan
                if job.as_ref().is_some_and(|c| Arc::strong_count(c) > 1) { return Err("Tunggu antrean yang sedang berjalan selesai".into()); }
                spec.quality = spec.quality.max(1);
                let ctl = Arc::new(Control::default());
                *job = Some(ctl.clone());
                let (store, emit) = (self.store.clone(), self.emit.clone());
                let kind = a["kind"].as_str().unwrap_or("convert").to_string();
                let label = a["label"].as_str().unwrap_or("Pemrosesan").to_string();
                thread::spawn(move || jobs::run(kind, label, paths, spec, ctl, store, emit));
                Ok(Value::Null)
            }
            "pause" | "resume" | "cancel" => {
                if let Some(c) = self.job.lock().unwrap().as_ref() {
                    match cmd { "cancel" => c.cancel.store(true, SeqCst), _ => c.pause.store(cmd == "pause", SeqCst) }
                }
                Ok(Value::Null)
            }
            "save_settings" => {
                let new: Settings = serde_json::from_value(a["settings"].clone()).map_err(|e| e.to_string())?;
                { let mut s = self.store.lock().unwrap(); s.settings = new; s.save()?; }
                Ok(self.state())
            }
            "clear_history" => {
                { let mut s = self.store.lock().unwrap(); s.history.clear(); s.save()?; }
                Ok(self.state())
            }
            "check_update" => check_github_update(a["repo"].as_str().unwrap_or("")),
            "install_update" => install_windows_update(a["url"].as_str().unwrap_or("")),
            _ => Err(format!("Perintah tidak dikenal: {cmd}")),
        }
    }
}

fn parse_ver(s: &str) -> (u32, u32, u32) {
    let mut parts = s.trim().trim_start_matches(['v', 'V']).split(['.', '-']).filter_map(|p| p.parse::<u32>().ok());
    (parts.next().unwrap_or(0), parts.next().unwrap_or(0), parts.next().unwrap_or(0))
}

fn check_github_update(repo: &str) -> Result<Value, String> {
    let repo = repo.trim().trim_matches('/');
    if repo.is_empty() || !repo.contains('/') {
        return Err("Isi repository GitHub terlebih dahulu (contoh: rafa/framix).".into());
    }
    let url = format!("https://api.github.com/repos/{repo}/releases/latest");
    let mut cmd = std::process::Command::new("curl");
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000);
    }
    let out = cmd
        .args(["-sL", "--max-time", "12", "-H", "User-Agent: Framix", "-H", "Accept: application/vnd.github+json", &url])
        .output()
        .map_err(|e| format!("Gagal mengecek pembaruan ({e})"))?;
    if !out.status.success() {
        return Err("Tidak dapat terhubung ke GitHub Releases.".into());
    }
    let v: Value = serde_json::from_slice(&out.stdout).map_err(|_| "Respons GitHub tidak valid.".to_string())?;
    if let Some(msg) = v["message"].as_str() {
        return Err(format!("GitHub: {msg}"));
    }
    let tag = v["tag_name"].as_str().unwrap_or("").to_string();
    if tag.is_empty() {
        return Err("Belum ada rilis di repository ini.".into());
    }
    let current = env!("CARGO_PKG_VERSION");
    let has_update = parse_ver(&tag) > parse_ver(current);
    let mut exe_url = String::new();
    let mut apk_url = String::new();
    if let Some(assets) = v["assets"].as_array() {
        for asset in assets {
            let name = asset["name"].as_str().unwrap_or("").to_ascii_lowercase();
            let dl = asset["browser_download_url"].as_str().unwrap_or("");
            if name.ends_with(".exe") && exe_url.is_empty() { exe_url = dl.to_string(); }
            if name.ends_with(".apk") && apk_url.is_empty() { apk_url = dl.to_string(); }
        }
    }
    Ok(json!({
        "has_update": has_update,
        "current": current,
        "latest": tag,
        "notes": v["body"].as_str().unwrap_or(""),
        "release_url": v["html_url"].as_str().unwrap_or(""),
        "exe_url": exe_url,
        "apk_url": apk_url,
    }))
}

fn install_windows_update(url: &str) -> Result<Value, String> {
    let u = url.trim();
    if !u.starts_with("https://") {
        return Err("Tautan installer pembaruan tidak valid.".into());
    }
    let dst = std::env::temp_dir().join("Framix-Setup-Update.exe");
    let mut cmd = std::process::Command::new("curl");
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000);
    }
    let out = cmd.args(["-sL", "--fail", "-o"]).arg(&dst).arg(u).output()
        .map_err(|e| format!("Gagal mengunduh pembaruan ({e})"))?;
    if !out.status.success() || !dst.is_file() {
        return Err("Gagal mengunduh installer dari GitHub Releases.".into());
    }
    std::process::Command::new(&dst).spawn().map_err(|e| format!("Gagal menjalankan installer ({e})"))?;
    std::thread::spawn(|| {
        std::thread::sleep(std::time::Duration::from_millis(600));
        std::process::exit(0);
    });
    Ok(Value::Null)
}
