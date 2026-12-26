#![cfg(target_os = "android")]

use crate::api::App;
use jni::objects::{GlobalRef, JClass, JObject, JString, JValue};
use jni::sys::jstring;
use jni::{JNIEnv, JavaVM};
use serde_json::{json, Value};
use std::path::PathBuf;
use std::sync::{Arc, OnceLock};

struct AndroidState {
    app: Arc<App>,
    #[allow(dead_code)]
    vm: JavaVM,
    #[allow(dead_code)]
    cb: GlobalRef,
}

static STATE: OnceLock<AndroidState> = OnceLock::new();

#[no_mangle]
pub extern "system" fn Java_com_rafa_framix_RustBridge_init<'local>(
    mut env: JNIEnv<'local>,
    _cls: JClass<'local>,
    data_dir: JString<'local>,
    callback: JObject<'local>,
) {
    if STATE.get().is_some() {
        return;
    }
    let dir: String = env.get_string(&data_dir).map(Into::into).unwrap_or_else(|_| ".".into());
    let Ok(vm) = env.get_java_vm() else { return };
    let Ok(cb) = env.new_global_ref(callback) else { return };
    let vm_arc = Arc::new(vm);
    let cb_arc = Arc::new(cb);

    let vm_emit = vm_arc.clone();
    let cb_emit = cb_arc.clone();
    let emit = Arc::new(move |name: &str, v: Value| {
        if let Ok(mut e) = vm_emit.attach_current_thread() {
            if let (Ok(jn), Ok(jv)) = (e.new_string(name), e.new_string(v.to_string())) {
                let _ = e.call_method(
                    cb_emit.as_obj(),
                    "onRustEvent",
                    "(Ljava/lang/String;Ljava/lang/String;)V",
                    &[JValue::Object(&jn), JValue::Object(&jv)],
                );
            }
        }
    });

    let app = Arc::new(App::new(PathBuf::from(dir), emit));
    if let (Ok(vm2), Ok(cb2)) = (env.get_java_vm(), env.new_global_ref(cb_arc.as_obj())) {
        let _ = STATE.set(AndroidState { app, vm: vm2, cb: cb2 });
    }
}

#[no_mangle]
pub extern "system" fn Java_com_rafa_framix_RustBridge_handle<'local>(
    mut env: JNIEnv<'local>,
    _cls: JClass<'local>,
    cmd: JString<'local>,
    args_json: JString<'local>,
) -> jstring {
    let cmd_str: String = env.get_string(&cmd).map(Into::into).unwrap_or_default();
    let args_str: String = env.get_string(&args_json).map(Into::into).unwrap_or_else(|_| "{}".into());
    let args: Value = serde_json::from_str(&args_str).unwrap_or_else(|_| json!({}));

    let resp = match STATE.get() {
        Some(st) => match st.app.handle(&cmd_str, &args) {
            Ok(v) => json!({ "ok": true, "data": v }),
            Err(e) => json!({ "ok": false, "error": e }),
        },
        None => json!({ "ok": false, "error": "Rust engine belum diinisialisasi" }),
    };

    env.new_string(resp.to_string())
        .map(|s| s.into_raw())
        .unwrap_or(std::ptr::null_mut())
}
