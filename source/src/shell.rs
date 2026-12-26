use framix::api::App;
use serde_json::{json, Value};
use std::{borrow::Cow, path::PathBuf, sync::Arc, thread};
use tao::{dpi::LogicalSize, event::{Event, WindowEvent}, event_loop::{ControlFlow, EventLoopBuilder}, window::{Icon, UserAttentionType, WindowBuilder}};
use wry::{http::Response, DragDropEvent, WebContext, WebViewBuilder};

enum Msg { Js(String), Ipc(Value) }

fn asset(path: &str) -> (&'static [u8], &'static str) {
    match path {
        "/app.css" => (include_bytes!("../ui/dist/app.css"), "text/css"),
        "/app.js" => (include_bytes!("../ui/app.js"), "text/javascript"),
        "/f/display.woff2" => (include_bytes!("../ui/dist/f/display.woff2"), "font/woff2"),
        "/f/body.woff2" => (include_bytes!("../ui/dist/f/body.woff2"), "font/woff2"),
        "/f/mono.woff2" => (include_bytes!("../ui/dist/f/mono.woff2"), "font/woff2"),
        "/f/icons.woff2" => (include_bytes!("../ui/dist/f/icons.woff2"), "font/woff2"),
        _ => (include_bytes!("../ui/index.html"), "text/html; charset=utf-8"),
    }
}

fn logo() -> Vec<u8> {
    let beside = std::env::current_exe().ok().and_then(|e| std::fs::read(e.with_file_name("logo.png")).ok());
    beside.filter(|b| image::load_from_memory(b).is_ok()).unwrap_or_else(|| include_bytes!("../assets/logo.png").to_vec())
}

fn window_icon() -> Option<Icon> {
    let img = image::load_from_memory(&logo()).ok()?.thumbnail(64, 64).to_rgba8();
    let (w, h) = img.dimensions();
    Icon::from_rgba(img.into_raw(), w, h).ok()
}

fn reply(id: &Value, r: Result<Value, String>) -> String {
    match r { Ok(v) => format!("__reply({id},true,{v})"), Err(e) => format!("__reply({id},false,{})", json!(e)) }
}

fn open(path: &str, select: bool) -> Result<Value, String> {
    let p = PathBuf::from(path);
    if !p.exists() { return Err("Lokasi belum ada".into()); }
    let mut c = std::process::Command::new("explorer");
    // hanya folder yang dibuka langsung; berkas cukup disorot, tidak pernah dijalankan
    if select || p.is_file() { use std::os::windows::process::CommandExt; c.raw_arg(format!("/select,\"{path}\"")); } else { c.arg(&p); }
    c.spawn().map(|_| Value::Null).map_err(|e| e.to_string())
}

pub fn run() {
    let event_loop = EventLoopBuilder::<Msg>::with_user_event().build();
    let window = WindowBuilder::new().with_title("Framix").with_window_icon(window_icon()).with_inner_size(LogicalSize::new(1280.0, 860.0))
        .with_min_inner_size(LogicalSize::new(1040.0, 680.0)).build(&event_loop).expect("jendela gagal dibuat");
    let data = PathBuf::from(std::env::var("APPDATA").unwrap_or_else(|_| ".".into())).join("Framix");
    let proxy = event_loop.create_proxy();
    let p = proxy.clone();
    let app = Arc::new(App::new(data.clone(), Arc::new(move |name, v| { let _ = p.send_event(Msg::Js(format!("__event({},{v})", json!(name)))); })));

    let mut context = WebContext::new(Some(data.join("webview")));
    let (ipc, drop) = (proxy.clone(), proxy.clone());
    let webview = WebViewBuilder::new_with_web_context(&mut context)
        .with_custom_protocol("framix".into(), |_, req| {
            let (body, mime): (Cow<'static, [u8]>, _) = if req.uri().path() == "/logo.png" {
                (Cow::Owned(logo()), "image/png")
            } else {
                let (b, m) = asset(req.uri().path());
                (Cow::Borrowed(b), m)
            };
            Response::builder().header("Content-Type", mime).body(body).unwrap()
        })
        .with_url("framix://localhost/index.html")
        .with_navigation_handler(|url| url.starts_with("http://framix.localhost") || url.starts_with("framix://"))
        .with_ipc_handler(move |req| { if let Ok(v) = serde_json::from_str(req.body()) { let _ = ipc.send_event(Msg::Ipc(v)); } })
        .with_drag_drop_handler(move |e| {
            if let DragDropEvent::Drop { paths, .. } = e {
                let _ = drop.send_event(Msg::Js(format!("__event(\"drop\",{})", json!(paths))));
            }
            true
        })
        .build(&window);
    let webview = match webview {
        Ok(w) => w,
        Err(e) => {
            rfd::MessageDialog::new().set_title("Framix").set_description(format!("WebView2 Runtime tidak tersedia. Pasang \"Microsoft Edge WebView2 Runtime\" lalu buka lagi.\n\n{e}")).show();
            return;
        }
    };

    event_loop.run(move |event, _, flow| {
        *flow = ControlFlow::Wait;
        match event {
            Event::WindowEvent { event: WindowEvent::CloseRequested, .. } => *flow = ControlFlow::Exit,
            Event::UserEvent(Msg::Js(js)) => { let _ = webview.evaluate_script(&js); }
            Event::UserEvent(Msg::Ipc(m)) => {
                let (id, args) = (m["id"].clone(), m["args"].clone());
                let cmd = m["cmd"].as_str().unwrap_or("").to_string();
                let text = |k: &str| args[k].as_str().unwrap_or("").to_string();
                let images = || rfd::FileDialog::new().add_filter("Gambar", &framix::engine::EXTENSIONS);
                let all_media = || {
                    let mut exts: Vec<&str> = framix::engine::EXTENSIONS.to_vec();
                    exts.extend_from_slice(&framix::media::VIDEO_EXTENSIONS);
                    exts.extend_from_slice(&framix::media::AUDIO_EXTENSIONS);
                    rfd::FileDialog::new().add_filter("Gambar, Video & Audio", &exts)
                };
                let direct = match cmd.as_str() {
                    "pick_files" => Some(Ok(json!(images().pick_files().unwrap_or_default()))),
                    "pick_convert_files" => Some(Ok(json!(all_media().pick_files().unwrap_or_default()))),
                    "pick_image" => Some(Ok(json!(images().pick_file()))),
                    "pick_folder" => Some(Ok(json!(rfd::FileDialog::new().pick_folder()))),
                    "open" => Some(open(&text("path"), false)),
                    "reveal" => Some(open(&text("path"), true)),
                    "attention" => { window.request_user_attention(Some(UserAttentionType::Informational)); Some(Ok(Value::Null)) }
                    _ => None,
                };
                match direct {
                    Some(r) => { let _ = webview.evaluate_script(&reply(&id, r)); }
                    None => {
                        let (app, proxy) = (app.clone(), proxy.clone());
                        thread::spawn(move || { let _ = proxy.send_event(Msg::Js(reply(&id, app.handle(&cmd, &args)))); });
                    }
                }
            }
            _ => {}
        }
    });
}
