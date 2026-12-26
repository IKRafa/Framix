//! Decode → transformasi → encode → tulis aman. Tidak ada kode UI di sini.
use ab_glyph::{Font, FontRef, PxScale, ScaleFont};
use image::codecs::{avif::AvifEncoder, jpeg::JpegEncoder, png::PngEncoder};
use image::{imageops, metadata::Orientation, DynamicImage, ImageDecoder, ImageEncoder, ImageFormat, ImageReader, Rgba, RgbaImage};
use serde::Deserialize;
use std::{fs, io::{Cursor, Write}, path::{Path, PathBuf}};

#[derive(Deserialize, Clone, Default)]
#[serde(default)]
pub struct Spec {
    pub format: String,
    pub quality: u8,
    pub lossless: bool,
    pub bg: String,
    pub out_dir: String,
    pub pattern: String,
    pub keep_meta: bool,
    pub overwrite: bool,
    pub skip_larger: bool,
    pub resize: Option<Resize>,
    pub edit: Option<Edit>,
    pub watermark: Option<Watermark>,
}
#[derive(Deserialize, Clone, Default)]
#[serde(default)]
pub struct Resize { pub w: u32, pub h: u32, pub pct: f32, pub mode: String, pub lock: bool }
#[derive(Deserialize, Clone, Default)]
#[serde(default)]
pub struct Edit {
    pub ops: Vec<String>,
    pub crop: Option<[f32; 4]>,
    pub brightness: i32,
    pub contrast: f32,
    pub blur: f32,
    pub gray: bool,
    pub remove_bg: bool,
    pub bg_tolerance: f32,
    pub bg_feather: u8,
    pub enhance: bool,
    pub enhance_sharpness: f32,
    pub enhance_clarity: f32,
    pub enhance_denoise: bool,
    pub enhance_upscale: bool,
}
#[derive(Deserialize, Clone, Default)]
#[serde(default)]
pub struct Watermark { pub kind: String, pub text: String, pub size: f32, pub color: String, pub rotation: f32, pub opacity: f32, pub pos: String, pub x: f32, pub y: f32, pub logo: String, pub scale: f32, pub margin: f32 }

pub struct Loaded { pub img: DynamicImage, pub format: ImageFormat, pub exif: Option<Vec<u8>>, pub icc: Option<Vec<u8>> }

pub const EXTENSIONS: [&str; 10] = ["png", "jpg", "jpeg", "webp", "bmp", "tif", "tiff", "gif", "ico", "tga"];

pub fn images_in(dir: &Path, out: &mut Vec<PathBuf>) {
    let Ok(rd) = fs::read_dir(dir) else { return };
    for e in rd.flatten() {
        let p = e.path();
        match e.file_type() {
            Ok(t) if t.is_dir() => images_in(&p, out),
            Ok(t) if t.is_file() => if p.extension().and_then(|x| x.to_str()).is_some_and(|x| EXTENSIONS.contains(&x.to_ascii_lowercase().as_str())) { out.push(p) },
            _ => {} // tautan simbolik diabaikan
        }
    }
}

pub fn load(path: &Path) -> Result<Loaded, String> {
    let bad = |e: image::ImageError| format!("Berkas rusak atau tidak didukung ({e})");
    let mut reader = ImageReader::open(path).map_err(|e| format!("Berkas tidak bisa dibuka ({e})"))?
        .with_guessed_format().map_err(|e| e.to_string())?; // isi berkas, ekstensi hanya cadangan
    let mut limits = image::Limits::default();
    limits.max_image_width = Some(30_000);
    limits.max_image_height = Some(30_000);
    limits.max_alloc = Some(1024 * 1024 * 1024);
    reader.limits(limits);
    let format = reader.format().ok_or("Format tidak dikenali")?;
    let mut dec = reader.into_decoder().map_err(bad)?;
    let orientation = dec.orientation().unwrap_or(Orientation::NoTransforms);
    let mut exif = dec.exif_metadata().ok().flatten();
    let icc = dec.icc_profile().ok().flatten();
    let mut img = DynamicImage::from_decoder(dec).map_err(bad)?;
    img.apply_orientation(orientation);
    if let Some(e) = exif.as_mut() { let _ = Orientation::remove_from_exif_chunk(e); }
    Ok(Loaded { img, format, exif, icc })
}

/// Ukuran target sesuai mode (dipakai juga untuk pratinjau).
pub fn target_size(sw: u32, sh: u32, r: &Resize) -> (u32, u32) {
    let clamp = |v: f32| (v.round() as u32).clamp(1, 30_000);
    if r.pct > 0.0 { return (clamp(sw as f32 * r.pct / 100.0), clamp(sh as f32 * r.pct / 100.0)); }
    let ratio = sw as f32 / sh as f32;
    let (w, h) = match (r.w, r.h) {
        (0, 0) => (sw, sh),
        (w, 0) => (w, clamp(w as f32 / ratio)),
        (0, h) => (clamp(h as f32 * ratio), h),
        other => other,
    };
    if r.mode == "fit" && r.lock {
        let k = (w as f32 / sw as f32).min(h as f32 / sh as f32);
        (clamp(sw as f32 * k), clamp(sh as f32 * k))
    } else {
        (w.min(30_000), h.min(30_000))
    }
}

pub fn transform(mut img: DynamicImage, spec: &Spec) -> Result<DynamicImage, String> {
    if let Some(e) = &spec.edit {
        for op in &e.ops {
            img = match op.as_str() {
                "r90" => img.rotate90(), "r180" => img.rotate180(), "r270" => img.rotate270(),
                "fh" => img.fliph(), "fv" => img.flipv(), _ => img,
            };
        }
        if let Some([x, y, w, h]) = e.crop {
            let (iw, ih) = (img.width() as f32, img.height() as f32);
            let (x, y) = ((x.clamp(0.0, 0.99) * iw) as u32, (y.clamp(0.0, 0.99) * ih) as u32);
            img = img.crop_imm(x, y, ((w * iw) as u32).max(1), ((h * ih) as u32).max(1));
        }
        if e.remove_bg { img = remove_background(img, e.bg_tolerance, e.bg_feather); }
        if e.enhance { img = enhance_image(img, e.enhance_sharpness, e.enhance_clarity, e.enhance_denoise, e.enhance_upscale); }
        if e.brightness != 0 { img = img.brighten(e.brightness * 255 / 200); }
        if e.contrast != 0.0 { img = img.adjust_contrast(e.contrast / 2.0); }
        if e.gray { img = img.grayscale(); }
        if e.blur > 0.0 { img = img.fast_blur(e.blur); }
    }
    if let Some(r) = &spec.resize {
        let (w, h) = target_size(img.width(), img.height(), r);
        if (w as u64) * (h as u64) > 200_000_000 { return Err("Ukuran target terlalu besar".into()); }
        let f = imageops::FilterType::Lanczos3;
        img = match r.mode.as_str() {
            "fill" if r.pct <= 0.0 => img.resize_to_fill(w, h, f),
            _ => img.resize_exact(w, h, f),
        };
    }
    if let Some(wm) = &spec.watermark { img = watermark(img, wm)?; }
    Ok(img)
}

fn color_dist(a: [u8; 3], b: [u8; 3]) -> f32 {
    let dr = a[0] as f32 - b[0] as f32;
    let dg = a[1] as f32 - b[1] as f32;
    let db = a[2] as f32 - b[2] as f32;
    (dr * dr + dg * dg + db * db).sqrt()
}

/// Menghapus latar belakang dominan dari tepi gambar secara lokal (flood-fill + feathering).
pub fn remove_background(img: DynamicImage, tolerance: f32, feather: u8) -> DynamicImage {
    let mut rgba = img.to_rgba8();
    let (w, h) = rgba.dimensions();
    if w < 2 || h < 2 { return DynamicImage::ImageRgba8(rgba); }

    let tol = tolerance.clamp(5.0, 160.0);
    let samples = [
        rgba.get_pixel(0, 0).0,
        rgba.get_pixel(w - 1, 0).0,
        rgba.get_pixel(0, h - 1).0,
        rgba.get_pixel(w - 1, h - 1).0,
        rgba.get_pixel(w / 2, 0).0,
        rgba.get_pixel(w / 2, h - 1).0,
        rgba.get_pixel(0, h / 2).0,
        rgba.get_pixel(w - 1, h / 2).0,
    ];
    // Pilih warna referensi tepi yang paling banyak kemiripan antar-sampel.
    let ref_px = samples.iter().max_by_key(|&&s| {
        samples.iter().filter(|&&o| color_dist([s[0], s[1], s[2]], [o[0], o[1], o[2]]) <= tol).count()
    }).copied().unwrap_or(samples[0]);
    let ref_rgb = [ref_px[0], ref_px[1], ref_px[2]];

    let len = (w as usize) * (h as usize);
    let mut visited = vec![false; len];
    let mut bg_mask = vec![false; len];
    let mut queue = std::collections::VecDeque::new();

    let mut try_seed = |x: u32, y: u32| {
        let idx = (y as usize) * (w as usize) + (x as usize);
        if visited[idx] { return; }
        let p = rgba.get_pixel(x, y).0;
        if p[3] == 0 || color_dist([p[0], p[1], p[2]], ref_rgb) <= tol {
            visited[idx] = true;
            queue.push_back((x, y));
        }
    };
    for x in 0..w { try_seed(x, 0); try_seed(x, h - 1); }
    for y in 1..(h - 1) { try_seed(0, y); try_seed(w - 1, y); }

    let step_tol = (tol * 0.55).max(8.0);
    while let Some((x, y)) = queue.pop_front() {
        let idx = (y as usize) * (w as usize) + (x as usize);
        bg_mask[idx] = true;
        let cur = rgba.get_pixel(x, y).0;
        let cur_rgb = [cur[0], cur[1], cur[2]];
        for (dx, dy) in [(1i32, 0i32), (-1, 0), (0, 1), (0, -1)] {
            let (nx, ny) = (x as i32 + dx, y as i32 + dy);
            if nx < 0 || ny < 0 || nx >= w as i32 || ny >= h as i32 { continue; }
            let (ux, uy) = (nx as u32, ny as u32);
            let nidx = (uy as usize) * (w as usize) + (ux as usize);
            if visited[nidx] { continue; }
            let np = rgba.get_pixel(ux, uy).0;
            let nrgb = [np[0], np[1], np[2]];
            if np[3] == 0 || (color_dist(nrgb, ref_rgb) <= tol && color_dist(nrgb, cur_rgb) <= step_tol) {
                visited[nidx] = true;
                queue.push_back((ux, uy));
            }
        }
    }

    for y in 0..h {
        for x in 0..w {
            if bg_mask[(y as usize) * (w as usize) + (x as usize)] {
                rgba.put_pixel(x, y, Rgba([0, 0, 0, 0]));
            }
        }
    }

    // Haluskan tepi (feathering) agar transisi ke area transparan lebih rapi.
    let f_passes = feather.min(10);
    if f_passes > 0 {
        let soft_tol = tol * 1.45;
        let mut dist_map = vec![u8::MAX; len];
        let mut fq = std::collections::VecDeque::new();
        for y in 0..h {
            for x in 0..w {
                let idx = (y as usize) * (w as usize) + (x as usize);
                if bg_mask[idx] {
                    dist_map[idx] = 0;
                    fq.push_back((x, y));
                }
            }
        }
        while let Some((x, y)) = fq.pop_front() {
            let d = dist_map[(y as usize) * (w as usize) + (x as usize)];
            if d >= f_passes { continue; }
            for (dx, dy) in [(1i32, 0i32), (-1, 0), (0, 1), (0, -1)] {
                let (nx, ny) = (x as i32 + dx, y as i32 + dy);
                if nx < 0 || ny < 0 || nx >= w as i32 || ny >= h as i32 { continue; }
                let (ux, uy) = (nx as u32, ny as u32);
                let nidx = (uy as usize) * (w as usize) + (ux as usize);
                if dist_map[nidx] > d + 1 {
                    dist_map[nidx] = d + 1;
                    fq.push_back((ux, uy));
                }
            }
        }
        for y in 0..h {
            for x in 0..w {
                let d = dist_map[(y as usize) * (w as usize) + (x as usize)];
                if d > 0 && d <= f_passes {
                    let mut p = rgba.get_pixel(x, y).0;
                    let cd = color_dist([p[0], p[1], p[2]], ref_rgb);
                    let edge_factor = (d as f32) / (f_passes as f32 + 1.0);
                    let color_factor = (cd / soft_tol).clamp(0.0, 1.0);
                    let alpha_scale = edge_factor.max(color_factor).clamp(0.0, 1.0);
                    p[3] = ((p[3] as f32) * alpha_scale).round() as u8;
                    rgba.put_pixel(x, y, Rgba(p));
                }
            }
        }
    }

    DynamicImage::ImageRgba8(rgba)
}

/// Meningkatkan kualitas gambar: upscale Lanczos3 opsional, denoise adaptif, kejernihan lokal + vibrance, dan penajaman halus tanpa halo.
pub fn enhance_image(mut img: DynamicImage, sharpness: f32, clarity: f32, denoise: bool, upscale: bool) -> DynamicImage {
    if upscale {
        let (w, h) = (img.width(), img.height());
        let (nw, nh) = (w.saturating_mul(2), h.saturating_mul(2));
        if nw <= 10_000 && nh <= 10_000 && (nw as u64) * (nh as u64) <= 100_000_000 {
            img = img.resize_exact(nw, nh, imageops::FilterType::Lanczos3);
        }
    }

    if denoise {
        let orig = img.to_rgba8();
        let blurred = img.fast_blur(0.65).to_rgba8();
        let (w, h) = orig.dimensions();
        let mut out = RgbaImage::new(w, h);
        for (x, y, p) in out.enumerate_pixels_mut() {
            let o = orig.get_pixel(x, y).0;
            let b = blurred.get_pixel(x, y).0;
            let diff = ((o[0] as i32 - b[0] as i32).abs()
                + (o[1] as i32 - b[1] as i32).abs()
                + (o[2] as i32 - b[2] as i32).abs()) as f32 / 3.0;
            // Haluskan area datar bernoise ringan, pertahankan tepi detail tetap utuh.
            let blend = if diff < 12.0 { 0.42 } else if diff < 22.0 { 0.15 } else { 0.0 };
            *p = Rgba([
                ((o[0] as f32) * (1.0 - blend) + (b[0] as f32) * blend).round() as u8,
                ((o[1] as f32) * (1.0 - blend) + (b[1] as f32) * blend).round() as u8,
                ((o[2] as f32) * (1.0 - blend) + (b[2] as f32) * blend).round() as u8,
                o[3],
            ]);
        }
        img = DynamicImage::ImageRgba8(out);
    }

    let cl = clarity.clamp(0.0, 100.0);
    if cl > 0.0 {
        let orig = img.to_rgba8();
        let low_freq = img.fast_blur(4.0).to_rgba8();
        let (w, h) = orig.dimensions();
        let mut out = RgbaImage::new(w, h);
        let micro_k = (cl / 100.0) * 0.45;
        let vib_k = (cl / 100.0) * 0.16;

        for (x, y, p) in out.enumerate_pixels_mut() {
            let o = orig.get_pixel(x, y).0;
            if o[3] == 0 { *p = Rgba(o); continue; }
            let lf = low_freq.get_pixel(x, y).0;

            let mut rgb = [
                (o[0] as f32 + (o[0] as f32 - lf[0] as f32) * micro_k).clamp(0.0, 255.0),
                (o[1] as f32 + (o[1] as f32 - lf[1] as f32) * micro_k).clamp(0.0, 255.0),
                (o[2] as f32 + (o[2] as f32 - lf[2] as f32) * micro_k).clamp(0.0, 255.0),
            ];

            // Vibrance halus: naikkan saturasi warna yang pudar tanpa membuat warna kulit/terang pecah.
            let max_c = rgb[0].max(rgb[1]).max(rgb[2]);
            let min_c = rgb[0].min(rgb[1]).min(rgb[2]);
            let sat = if max_c > 0.0 { (max_c - min_c) / max_c } else { 0.0 };
            let boost = 1.0 + vib_k * (1.0 - sat);
            let avg = (rgb[0] + rgb[1] + rgb[2]) / 3.0;
            for ch in &mut rgb {
                *ch = (avg + (*ch - avg) * boost).clamp(0.0, 255.0);
            }

            *p = Rgba([rgb[0].round() as u8, rgb[1].round() as u8, rgb[2].round() as u8, o[3]]);
        }
        img = DynamicImage::ImageRgba8(out);
    }

    let sh = sharpness.clamp(0.0, 100.0);
    if sh > 0.0 {
        let orig = img.to_rgba8();
        let sigma = 0.65 + (sh / 100.0) * 0.55;
        let blurred = img.fast_blur(sigma).to_rgba8();
        let amount = (sh / 100.0) * 1.15;
        let (w, h) = orig.dimensions();
        let mut out = RgbaImage::new(w, h);
        for (x, y, p) in out.enumerate_pixels_mut() {
            let o = orig.get_pixel(x, y).0;
            let b = blurred.get_pixel(x, y).0;
            let mut res = [o[0], o[1], o[2], o[3]];
            for ch in 0..3 {
                let d = o[ch] as f32 - b[ch] as f32;
                // Ambang batas kecil agar noise halus di area polos tidak ikut dipertajam.
                if d.abs() > 2.5 {
                    res[ch] = (o[ch] as f32 + d * amount).clamp(0.0, 255.0).round() as u8;
                }
            }
            *p = Rgba(res);
        }
        img = DynamicImage::ImageRgba8(out);
    }

    img
}

fn hex(c: &str) -> [u8; 3] {
    let v = u32::from_str_radix(c.trim_start_matches('#'), 16).unwrap_or(0xFF_FFFF);
    [(v >> 16) as u8, (v >> 8) as u8, v as u8]
}

fn text_layer(text: &str, px: f32, color: [u8; 3]) -> Result<RgbaImage, String> {
    let font = FontRef::try_from_slice(include_bytes!("../assets/font.ttf")).map_err(|e| e.to_string())?;
    let scale = PxScale::from(px.clamp(6.0, 2000.0));
    let f = font.as_scaled(scale);
    let (mut x, mut glyphs, mut prev) = (0.0f32, Vec::new(), None);
    for ch in text.chars() {
        let id = f.glyph_id(ch);
        if let Some(p) = prev { x += f.kern(p, id); }
        glyphs.push(id.with_scale_and_position(scale, ab_glyph::point(x, f.ascent())));
        x += f.h_advance(id);
        prev = Some(id);
    }
    let w = (x.ceil() as u32 + 4).min(20_000);
    let h = (f.height().ceil() as u32 + 4).max(1);
    let mut out = RgbaImage::new(w, h);
    for g in glyphs {
        if let Some(o) = font.outline_glyph(g) {
            let b = o.px_bounds();
            o.draw(|gx, gy, cov| {
                let (px, py) = (b.min.x as i32 + gx as i32, b.min.y as i32 + gy as i32);
                if px >= 0 && py >= 0 && (px as u32) < w && (py as u32) < h {
                    out.put_pixel(px as u32, py as u32, Rgba([color[0], color[1], color[2], (cov.min(1.0) * 255.0) as u8]));
                }
            });
        }
    }
    Ok(out)
}

fn rotate(src: &RgbaImage, deg: f32) -> RgbaImage {
    if deg == 0.0 { return src.clone(); }
    let (s, c) = deg.to_radians().sin_cos();
    let (w, h) = (src.width() as f32, src.height() as f32);
    let nw = (w * c.abs() + h * s.abs()).ceil() as u32;
    let nh = (w * s.abs() + h * c.abs()).ceil() as u32;
    RgbaImage::from_fn(nw, nh, |x, y| {
        let (dx, dy) = (x as f32 - nw as f32 / 2.0, y as f32 - nh as f32 / 2.0);
        let (sx, sy) = (dx * c + dy * s + w / 2.0, -dx * s + dy * c + h / 2.0);
        if sx >= 0.0 && sy >= 0.0 && sx < w && sy < h { *src.get_pixel(sx as u32, sy as u32) } else { Rgba([0; 4]) }
    })
}

/// Ukuran teks dihitung relatif terhadap lebar 1920 px agar batch konsisten.
fn watermark(img: DynamicImage, w: &Watermark) -> Result<DynamicImage, String> {
    let mut base = img.to_rgba8();
    let (bw, bh) = (base.width() as f32, base.height() as f32);
    let k = bw / 1920.0;
    let layer = if w.kind == "logo" {
        if w.logo.is_empty() { return Err("Pilih berkas logo terlebih dahulu".into()); }
        let logo = load(Path::new(&w.logo))?.img;
        let lw = (bw * w.scale.clamp(1.0, 100.0) / 100.0).max(1.0) as u32;
        logo.resize(lw, u32::MAX / 2, imageops::FilterType::Lanczos3).to_rgba8()
    } else {
        if w.text.trim().is_empty() { return Err("Isi teks tanda air masih kosong".into()); }
        text_layer(&w.text, w.size * k, hex(&w.color))?
    };
    let mut layer = rotate(&layer, w.rotation);
    let op = (w.opacity / 100.0).clamp(0.0, 1.0);
    for p in layer.pixels_mut() { p[3] = (p[3] as f32 * op) as u8; }
    let (lw, lh) = (layer.width() as f32, layer.height() as f32);
    let m = w.margin * k;
    let (left, cx, right) = (m, (bw - lw) / 2.0, bw - lw - m);
    let (top, cy, bottom) = (m, (bh - lh) / 2.0, bh - lh - m);
    let (x, y) = match w.pos.as_str() {
        "tl" => (left, top), "tc" => (cx, top), "tr" => (right, top),
        "ml" => (left, cy), "c" => (cx, cy), "mr" => (right, cy),
        "bl" => (left, bottom), "bc" => (cx, bottom),
        "custom" => (w.x * bw - lw / 2.0, w.y * bh - lh / 2.0),
        _ => (right, bottom),
    };
    imageops::overlay(&mut base, &layer, x as i64, y as i64);
    Ok(DynamicImage::ImageRgba8(base))
}

pub fn extension(spec: &Spec, source: ImageFormat) -> &'static str {
    match spec.format.to_ascii_lowercase().as_str() {
        "png" => "png", "jpg" => "jpg", "webp" => "webp", "bmp" => "bmp", "tiff" => "tiff",
        "gif" => "gif", "ico" => "ico", "tga" => "tga", "avif" => "avif",
        _ => source.extensions_str().first().copied().unwrap_or("png"),
    }
}

fn flatten(img: &DynamicImage, color: [u8; 3]) -> DynamicImage {
    let mut base = RgbaImage::from_pixel(img.width(), img.height(), Rgba([color[0], color[1], color[2], 255]));
    imageops::overlay(&mut base, &img.to_rgba8(), 0, 0);
    DynamicImage::ImageRgb8(DynamicImage::ImageRgba8(base).to_rgb8())
}

pub fn encode(img: &DynamicImage, ext: &str, spec: &Spec, exif: Option<&[u8]>, icc: Option<&[u8]>) -> Result<Vec<u8>, String> {
    let err = |e: image::ImageError| format!("Gagal menulis format {ext} ({e})");
    let q = spec.quality.clamp(1, 100);
    let img = match spec.bg.as_str() {
        "white" => flatten(img, [255; 3]),
        "black" => flatten(img, [0x18, 0x1C, 0x23]),
        _ if ext == "jpg" && img.color().has_alpha() => flatten(img, [255; 3]),
        _ => img.clone(),
    };
    let rgb_or_rgba = if img.color().has_alpha() { DynamicImage::ImageRgba8(img.to_rgba8()) } else { DynamicImage::ImageRgb8(img.to_rgb8()) };
    let mut out = Vec::new();
    let meta = spec.keep_meta;
    match ext {
        "jpg" => {
            let mut e = JpegEncoder::new_with_quality(&mut out, q);
            if meta {
                if let Some(x) = exif { let _ = e.set_exif_metadata(x.to_vec()); }
                if let Some(x) = icc { let _ = e.set_icc_profile(x.to_vec()); }
            }
            e.encode_image(&DynamicImage::ImageRgb8(rgb_or_rgba.to_rgb8())).map_err(err)?;
        }
        "png" => {
            let mut e = PngEncoder::new_with_quality(&mut out, image::codecs::png::CompressionType::Best, image::codecs::png::FilterType::Adaptive);
            if meta {
                if let Some(x) = exif { let _ = e.set_exif_metadata(x.to_vec()); }
                if let Some(x) = icc { let _ = e.set_icc_profile(x.to_vec()); }
            }
            img.write_with_encoder(e).map_err(err)?;
        }
        "webp" => {
            if img.width() > 16383 || img.height() > 16383 { return Err("WebP dibatasi 16383 px per sisi".into()); }
            let enc = webp::Encoder::from_image(&rgb_or_rgba).map_err(|e| e.to_string())?;
            let mem = if spec.lossless { enc.encode_lossless() } else { enc.encode(q as f32) };
            out = mem.to_vec();
        }
        "avif" => rgb_or_rgba.write_with_encoder(AvifEncoder::new_with_speed_quality(&mut out, 6, q)).map_err(err)?,
        other => {
            let fmt = ImageFormat::from_extension(other).ok_or("Format tidak didukung")?;
            if fmt == ImageFormat::Ico && (img.width() > 256 || img.height() > 256) {
                return encode(&img.resize(256, 256, imageops::FilterType::Lanczos3), other, spec, exif, icc);
            }
            let img = if matches!(fmt, ImageFormat::Ico | ImageFormat::Gif) { DynamicImage::ImageRgba8(img.to_rgba8()) } else { rgb_or_rgba };
            let mut c = Cursor::new(Vec::new());
            img.write_to(&mut c, fmt).map_err(err)?;
            out = c.into_inner();
        }
    }
    Ok(out)
}

pub fn file_name(source: &Path, pattern: &str, ext: &str, op: &str) -> String {
    let stem = source.file_stem().and_then(|s| s.to_str()).unwrap_or("gambar");
    let pattern = if pattern.trim().is_empty() { "{nama}_{operasi}" } else { pattern };
    let name: String = pattern.replace("{nama}", stem).replace("{format}", ext).replace("{operasi}", op)
        .chars().map(|c| if r#"<>:"/\|?*"#.contains(c) || c.is_control() { '_' } else { c }).collect();
    format!("{}.{ext}", name.trim_matches(['.', ' ']))
}

/// Tulis ke berkas sementara lalu rename. Sumber tidak pernah ditimpa.
pub fn safe_write(dir: &Path, name: &str, data: &[u8], source: &Path, overwrite: bool) -> Result<PathBuf, String> {
    let io = |e: std::io::Error| format!("Gagal menyimpan ({e})");
    fs::create_dir_all(dir).map_err(io)?;
    let src = fs::canonicalize(source).ok();
    let (stem, ext) = name.rsplit_once('.').unwrap_or((name, "bin"));
    let mut n = 0;
    let (target, reserved) = loop {
        let cand = dir.join(if n == 0 { name.to_string() } else { format!("{stem} ({n}).{ext}") });
        let is_source = src.is_some() && fs::canonicalize(&cand).ok() == src;
        if !is_source {
            match fs::OpenOptions::new().write(true).create_new(true).open(&cand) {
                Ok(_) => break (cand, true),
                Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => if overwrite { break (cand, false) },
                Err(e) => return Err(io(e)),
            }
        }
        n += 1;
    };
    let tmp = target.with_extension(format!("{ext}.framix-tmp"));
    let result = fs::File::create(&tmp)
        .and_then(|mut f| f.write_all(data).and_then(|_| f.sync_all()))
        .and_then(|_| fs::rename(&tmp, &target));
    if let Err(e) = result {
        let _ = fs::remove_file(&tmp);
        if reserved { let _ = fs::remove_file(&target); }
        return Err(io(e));
    }
    Ok(target)
}
