use framix::{engine::*, jobs::{self, Control}, store::Store};
use image::{DynamicImage, RgbaImage, Rgba};
use std::{fs, path::{Path, PathBuf}, sync::{Arc, Mutex, atomic::Ordering::SeqCst}};

fn tmp(name: &str) -> PathBuf { let d = std::env::temp_dir().join(format!("framix-{name}-{}", std::process::id())); let _ = fs::remove_dir_all(&d); fs::create_dir_all(&d).unwrap(); d }
fn sample(p: &Path) { DynamicImage::ImageRgba8(RgbaImage::from_fn(400, 300, |x, y| Rgba([x as u8, y as u8, 90, 255]))).save(p).unwrap(); }

#[test]
fn every_output_format_encodes() {
    let img = DynamicImage::ImageRgba8(RgbaImage::from_pixel(64, 48, Rgba([1, 2, 3, 128])));
    let spec = Spec { quality: 80, ..Default::default() };
    for ext in ["png", "jpg", "webp", "bmp", "tiff", "gif", "ico", "tga", "avif"] {
        assert!(!encode(&img, ext, &spec, None, None).unwrap().is_empty(), "{ext}");
    }
}
#[test]
fn resize_keeps_ratio() {
    let r = Resize { w: 1920, h: 1080, mode: "fit".into(), lock: true, ..Default::default() };
    assert_eq!(target_size(2400, 1800, &r), (1440, 1080));
    assert_eq!(target_size(2400, 1800, &Resize { pct: 50.0, ..Default::default() }), (1200, 900));
}
#[test]
fn name_conflict_never_overwrites() {
    let d = tmp("conflict");
    let src = d.join("a.png"); fs::write(&src, b"asli").unwrap();
    let first = safe_write(&d, "a.png", b"baru", &src, true).unwrap(); // target = sumber
    assert_eq!(first, d.join("a (1).png"));
    let second = safe_write(&d, "a.png", b"lagi", &src, false).unwrap();
    assert_eq!(second, d.join("a (2).png"));
    assert_eq!(fs::read(&src).unwrap(), b"asli");
}
#[test]
fn corrupt_file_does_not_stop_batch_and_history_persists() {
    let d = tmp("batch");
    sample(&d.join("ok.png")); fs::write(d.join("rusak.tga"), b"xx").unwrap();
    let store = Arc::new(Mutex::new(Store::open(d.join("data"))));
    let spec = Spec { format: "jpg".into(), quality: 80, out_dir: d.join("out").to_string_lossy().into(), ..Default::default() };
    let paths = vec![d.join("rusak.tga").to_string_lossy().into(), d.join("ok.png").to_string_lossy().into()];
    jobs::run("convert".into(), "uji".into(), paths, spec, Default::default(), store, Arc::new(|_, _| {}));
    let h = &Store::open(d.join("data")).history[0];
    assert_eq!((h.ok, h.failed), (1, 1));
    assert!(d.join("out/ok_konversi.jpg").exists());
}
#[test]
fn cancel_writes_nothing() {
    let d = tmp("cancel");
    sample(&d.join("ok.png"));
    let ctl = Arc::new(Control::default()); ctl.cancel.store(true, SeqCst);
    let spec = Spec { out_dir: d.join("out").to_string_lossy().into(), ..Default::default() };
    jobs::run("convert".into(), "uji".into(), vec![d.join("ok.png").to_string_lossy().into()], spec, ctl, Arc::new(Mutex::new(Store::open(d.join("data")))), Arc::new(|_, _| {}));
    assert!(!d.join("out").exists());
}
#[test]
fn edit_and_watermark() {
    let img = DynamicImage::ImageRgba8(RgbaImage::new(800, 400));
    let spec = Spec { edit: Some(Edit { ops: vec!["r90".into()], crop: Some([0.0, 0.0, 0.5, 0.5]), ..Default::default() }),
        watermark: Some(Watermark { text: "© Uji".into(), size: 200.0, color: "#FFFFFF".into(), opacity: 100.0, pos: "c".into(), ..Default::default() }), ..Default::default() };
    let out = transform(img, &spec).unwrap();
    assert_eq!((out.width(), out.height()), (200, 400));
    assert!(out.to_rgba8().pixels().any(|p| p[3] > 0));
}
#[test]
fn remove_bg_and_enhance() {
    // Kotak putih di luar, objek biru di tengah
    let base = DynamicImage::ImageRgba8(RgbaImage::from_fn(40, 40, |x, y| {
        if (12..28).contains(&x) && (12..28).contains(&y) { Rgba([20, 100, 240, 255]) } else { Rgba([255, 255, 255, 255]) }
    }));
    let spec = Spec {
        edit: Some(Edit {
            remove_bg: true, bg_tolerance: 30.0, bg_feather: 1,
            enhance: true, enhance_sharpness: 40.0, enhance_clarity: 30.0, enhance_denoise: true, enhance_upscale: true,
            ..Default::default()
        }),
        ..Default::default()
    };
    let out = transform(base, &spec).unwrap();
    assert_eq!((out.width(), out.height()), (80, 80));
    let rgba = out.to_rgba8();
    assert_eq!(rgba.get_pixel(0, 0).0[3], 0);
    assert!(rgba.get_pixel(40, 40).0[3] > 200);
}
#[test]
fn media_conversion_validation_blocks_image_to_video() {
    use framix::media::{classify_ext, validate_conversion, MediaKind};
    assert_eq!(classify_ext("png"), MediaKind::Image);
    assert_eq!(classify_ext("mp4"), MediaKind::Video);
    assert_eq!(classify_ext("mp3"), MediaKind::Audio);
    assert!(validate_conversion(MediaKind::Image, "webp").is_ok());
    assert!(validate_conversion(MediaKind::Image, "mp4").is_err());
    assert!(validate_conversion(MediaKind::Image, "mp3").is_err());
    assert!(validate_conversion(MediaKind::Video, "mp3").is_ok());
    assert!(validate_conversion(MediaKind::Video, "mkv").is_ok());
    assert!(validate_conversion(MediaKind::Video, "png").is_err());
    assert!(validate_conversion(MediaKind::Audio, "wav").is_ok());
    assert!(validate_conversion(MediaKind::Audio, "mp4").is_err());
}
