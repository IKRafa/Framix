use serde::{Deserialize, Serialize};
use std::{fs, path::PathBuf, time::{SystemTime, UNIX_EPOCH}};

#[derive(Serialize, Deserialize, Clone)]
#[serde(default)]
pub struct Settings {
    pub out_dir: String, pub pattern: String, pub start: String, pub last_page: String, pub notify: bool,
    pub protect_source: bool, pub auto_rename: bool, pub confirm_overwrite: bool, pub keep_meta: bool,
    pub perf: String, pub max_jobs: usize, pub history_on: bool, pub history_days: u32,
    pub github_repo: String,
    pub wm_preset: serde_json::Value,
}
impl Default for Settings {
    fn default() -> Self {
        let home = std::env::var("USERPROFILE").or_else(|_| std::env::var("HOME")).unwrap_or_else(|_| ".".into());
        Self {
            out_dir: PathBuf::from(home).join("Pictures").join("Framix").to_string_lossy().into(),
            pattern: "{nama}_{operasi}".into(), start: "dash".into(), last_page: "dash".into(), notify: true,
            protect_source: true, auto_rename: true, confirm_overwrite: true, keep_meta: true,
            perf: "auto".into(), max_jobs: 4, history_on: true, history_days: 30, github_repo: "IKRafa/Framix".into(), wm_preset: serde_json::Value::Null,
        }
    }
}

#[derive(Serialize, Deserialize, Clone)]
pub struct Entry {
    pub time: u64, pub kind: String, pub label: String, pub total: usize, pub ok: usize, pub failed: usize,
    pub cancelled: usize, pub skipped: usize, pub out_dir: String, pub errors: Vec<String>, pub before: u64, pub after: u64,
}

pub fn now() -> u64 { SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0) }

pub struct Store { pub dir: PathBuf, pub settings: Settings, pub history: Vec<Entry> }

impl Store {
    pub fn open(dir: PathBuf) -> Self {
        fn read<T: serde::de::DeserializeOwned>(p: PathBuf) -> Option<T> { serde_json::from_slice(&fs::read(p).ok()?).ok() }
        let settings = read(dir.join("settings.json")).unwrap_or_default();
        let history = read(dir.join("history.json")).unwrap_or_default();
        let mut s = Self { dir, settings, history };
        s.prune();
        s
    }
    fn prune(&mut self) {
        let days = self.settings.history_days as u64;
        if days > 0 { let min = now().saturating_sub(days * 86_400); self.history.retain(|e| e.time >= min); }
    }
    pub fn save(&mut self) -> Result<(), String> {
        self.prune();
        let w = |name: &str, data: Vec<u8>| -> std::io::Result<()> {
            fs::create_dir_all(&self.dir)?;
            let tmp = self.dir.join(format!("{name}.tmp"));
            fs::write(&tmp, data)?;
            fs::rename(tmp, self.dir.join(name))
        };
        w("settings.json", serde_json::to_vec_pretty(&self.settings).map_err(|e| e.to_string())?)
            .and_then(|_| w("history.json", serde_json::to_vec(&self.history).unwrap_or_default()))
            .map_err(|e| format!("Pengaturan gagal disimpan ({e})"))
    }
}
