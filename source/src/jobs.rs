//! Antrean batch: worker terbatas, jeda, batal, satu kegagalan tidak menghentikan yang lain.
use crate::{engine::{self, Spec}, media::{self, MediaKind}, store::{self, Entry, Settings, Store}};
use serde_json::{json, Value};
use std::{collections::VecDeque, path::Path, sync::{atomic::{AtomicBool, Ordering::SeqCst}, Arc, Mutex}, thread, time::Duration};

pub type Emit = Arc<dyn Fn(&str, Value) + Send + Sync>;
#[derive(Default)]
pub struct Control { pub pause: AtomicBool, pub cancel: AtomicBool }

pub fn workers(s: &Settings, cores: usize) -> usize {
    let max = s.max_jobs.clamp(1, 16);
    match s.perf.as_str() { "low" => 1, "fast" => cores.min(max), _ => (cores / 2).clamp(1, max) }
}

enum Outcome { Done(u64, u64, String), Skipped(u64, u64), Cancelled }

fn one(path: &str, spec: &Spec, op: &str, ctl: &Control, step: &dyn Fn(u8)) -> Result<Outcome, String> {
    let p = Path::new(path);
    let kind = media::classify_path(p);
    if matches!(kind, MediaKind::Video | MediaKind::Audio) {
        let target = if spec.format.trim().is_empty() || spec.format == "same" {
            p.extension().and_then(|e| e.to_str()).unwrap_or("mp4").to_string()
        } else {
            spec.format.to_ascii_lowercase()
        };
        step(25);
        if ctl.cancel.load(SeqCst) { return Ok(Outcome::Cancelled); }
        let Some((before, after, out)) = media::convert_media(p, Path::new(&spec.out_dir), &spec.pattern, &target, spec.quality, spec.overwrite, Some(&ctl.cancel))? else {
            return Ok(Outcome::Cancelled);
        };
        step(95);
        return Ok(Outcome::Done(before, after, out));
    }
    let before = std::fs::metadata(p).map_err(|e| format!("Berkas tidak bisa dibuka ({e})"))?.len();
    let l = engine::load(p)?;
    if ctl.cancel.load(SeqCst) { return Ok(Outcome::Cancelled); }
    step(35);
    let ext = engine::extension(spec, l.format);
    media::validate_conversion(MediaKind::Image, ext)?;
    let img = engine::transform(l.img, spec)?;
    step(65);
    if ctl.cancel.load(SeqCst) { return Ok(Outcome::Cancelled); }
    let data = engine::encode(&img, ext, spec, l.exif.as_deref(), l.icc.as_deref())?;
    if ctl.cancel.load(SeqCst) { return Ok(Outcome::Cancelled); }
    if spec.skip_larger && data.len() as u64 >= before { return Ok(Outcome::Skipped(before, data.len() as u64)); }
    step(90);
    let name = engine::file_name(p, &spec.pattern, ext, op);
    let out = engine::safe_write(Path::new(&spec.out_dir), &name, &data, p, spec.overwrite)?;
    Ok(Outcome::Done(before, data.len() as u64, out.to_string_lossy().into()))
}

pub fn run(kind: String, label: String, paths: Vec<String>, spec: Spec, ctl: Arc<Control>, store: Arc<Mutex<Store>>, emit: Emit) {
    let n = {
        let s = store.lock().unwrap();
        workers(&s.settings, thread::available_parallelism().map(|n| n.get()).unwrap_or(2))
    };
    let total = paths.len();
    let queue = Mutex::new(paths.into_iter().collect::<VecDeque<_>>());
    let sum = Mutex::new(Entry { time: store::now(), kind: kind.clone(), label, total, ok: 0, failed: 0, cancelled: 0, skipped: 0, out_dir: spec.out_dir.clone(), errors: vec![], before: 0, after: 0 });
    let op = match kind.as_str() { "convert" => "konversi", "compress" => "kompres", "resize" => "ukuran", "edit" => "edit", _ => "tandaair" };
    thread::scope(|sc| {
        for _ in 0..n.min(total.max(1)) {
            sc.spawn(|| loop {
                while ctl.pause.load(SeqCst) && !ctl.cancel.load(SeqCst) { thread::sleep(Duration::from_millis(100)); }
                let Some(path) = queue.lock().unwrap().pop_front() else { break };
                let send = |status: &str, extra: Value| {
                    let mut v = json!({"kind": kind, "path": path, "status": status});
                    if let (Some(a), Some(b)) = (v.as_object_mut(), extra.as_object()) { a.extend(b.clone()); }
                    emit("item", v);
                };
                let result = if ctl.cancel.load(SeqCst) { Ok(Outcome::Cancelled) } else {
                    send("processing", json!({"pct": 5}));
                    std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                        one(&path, &spec, op, &ctl, &|pct| send("processing", json!({ "pct": pct })))
                    })).unwrap_or_else(|_| Err("Pemroses gagal membaca berkas ini".into()))
                };
                let mut s = sum.lock().unwrap();
                match result {
                    Ok(Outcome::Done(b, a, out)) => { s.ok += 1; s.before += b; s.after += a; send("done", json!({"before": b, "after": a, "out": out})); }
                    Ok(Outcome::Skipped(b, a)) => { s.skipped += 1; send("skipped", json!({"before": b, "after": a})); }
                    Ok(Outcome::Cancelled) => { s.cancelled += 1; send("cancelled", json!({})); }
                    Err(e) => {
                        s.failed += 1;
                        let name = Path::new(&path).file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
                        s.errors.push(format!("{name}: {e}"));
                        send("failed", json!({ "error": e }));
                    }
                }
            });
        }
    });
    let entry = sum.into_inner().unwrap();
    let mut s = store.lock().unwrap();
    if s.settings.history_on { s.history.insert(0, entry.clone()); let _ = s.save(); }
    emit("done", json!({"kind": kind, "entry": entry}));
}
