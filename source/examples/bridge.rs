//! Alat uji: UI di browser headless ↔ backend asli lewat stdin/stdout.
use serde_json::{json, Value};
use std::{io::BufRead, sync::Arc};
fn main() {
    let dir = std::env::args().nth(1).expect("folder data");
    let app = Arc::new(framix::api::App::new(dir.into(), Arc::new(|n, v| println!("{}", json!({"event": n, "data": v})))));
    for line in std::io::stdin().lock().lines().map_while(Result::ok) {
        let m: Value = serde_json::from_str(&line).unwrap();
        let app = app.clone();
        std::thread::spawn(move || {
            match app.handle(m["cmd"].as_str().unwrap_or(""), &m["args"]) {
                Ok(v) => println!("{}", json!({"id": m["id"], "ok": true, "data": v})),
                Err(e) => println!("{}", json!({"id": m["id"], "ok": false, "data": e})),
            }
        });
    }
}
