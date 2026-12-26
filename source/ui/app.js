'use strict';
// ---------- jembatan ke Rust ----------
const pending = {}; let seq = 0;
const call = (cmd, args = {}) => new Promise((res, rej) => { pending[++seq] = [res, rej]; window.ipc.postMessage(JSON.stringify({ id: seq, cmd, args })); });
window.__reply = (id, ok, data) => { const p = pending[id]; delete pending[id]; p && p[ok ? 0 : 1](data); };

// ---------- util ----------
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = (n, d = 1) => n.toLocaleString('id-ID', { maximumFractionDigits: d });
const bytes = b => b >= 2 ** 30 ? num(b / 2 ** 30, 2) + ' GB' : b >= 2 ** 20 ? num(b / 2 ** 20) + ' MB' : num(b / 1024, 0) + ' KB';
const when = t => new Date(t * 1000).toLocaleString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const ms = (n, c = '', fill) => `<i class="ms ${c}"${fill ? ` style="font-variation-settings:'FILL' 1"` : ''} aria-hidden="true">${n}</i>`;
const toast = (msg, err) => { const d = document.createElement('div'); d.className = `fx-toast px-gutter-lg py-gutter-sm rounded-full shadow-lg text-label-lg ${err ? 'bg-error text-on-error' : 'bg-inverse-surface text-inverse-on-surface'}`; d.textContent = msg; $('#toast').append(d); setTimeout(() => d.remove(), 4200); };
const guard = p => p.catch(e => { toast(e, true); return null; });

// ---------- komponen (kelas dari desain Stitch) ----------
const CARD = 'fx-card-glass rounded-xl shadow-sm';
const card = (inner, c = 'p-gutter-lg flex flex-col gap-gutter-md', tag = 'section') => `<${tag} class="${CARD} ${c}">${inner}</${tag}>`;
const h2 = t => `<h2 class="text-headline-md text-on-surface">${t}</h2>`;
const at = (a, v) => `data-a="${a}"${v === undefined ? '' : ` data-v="${esc(v)}"`}`;
const btn = (label, a, c, v, off) => `<button type="button" ${at(a, v)} class="${c}"${off ? ' disabled' : ''}>${label}</button>`;
const SOFT = 'px-gutter-md py-gutter-xs rounded-full bg-surface-container-low text-on-surface text-label-md hover:bg-surface-container';
const SOFTW = 'w-full px-gutter-md py-gutter-sm rounded-full bg-surface-container-low text-on-surface text-label-lg hover:bg-surface-container';
const PRIMARY = 'w-full inline-flex items-center justify-center gap-gutter-sm px-gutter-lg py-gutter-sm rounded-full bg-primary text-on-primary text-label-lg shadow-md hover:bg-primary-container';
const DANGER = 'px-gutter-md py-gutter-xs rounded-full bg-error-container text-on-error-container text-label-md';
const OUTLINE = 'inline-flex items-center gap-gutter-xs px-gutter-md py-gutter-sm rounded-full bg-surface-container-lowest/80 border border-outline-variant/50 text-on-surface text-label-lg hover:bg-surface-container-low';
const INPUT = 'rounded-md bg-surface-container-low/90 border border-outline-variant/60 px-gutter-sm py-gutter-xs text-on-surface';
const CHECK = 'rounded border-outline-variant text-primary focus:ring-primary';
const badge = (t, k) => `<span class="inline-flex items-center px-gutter-sm py-gutter-xs rounded-full shrink-0 text-label-sm ${{ ok: 'bg-success-container text-on-success-container', err: 'bg-error-container text-on-error-container', warn: 'bg-warning-container text-on-warning-container', run: 'bg-primary/15 text-primary', idle: 'bg-surface-container text-on-surface-variant' }[k]}">${t}</span>`;
const head = (title, sub, actions = '') => `<div class="flex flex-wrap items-center justify-between gap-gutter-md"><div class="flex-1 basis-80 min-w-0"><h1 class="text-headline-lg text-on-surface">${title}</h1><p class="text-body-md text-on-surface-variant">${sub}</p></div><div class="flex flex-wrap items-center gap-gutter-sm">${actions}</div></div>`;
const addButtons = (label = 'Tambah File') => btn(ms('add_photo_alternate', 'text-title-lg text-primary') + label, 'add', OUTLINE) + btn(ms('create_new_folder', 'text-title-lg text-primary') + 'Tambah Folder', 'addFolder', OUTLINE) + btn(ms('delete_sweep', 'text-title-lg text-error') + 'Reset', 'removeAll', OUTLINE, undefined, !queue()?.items?.length || S.busy);
const two = (left, side) => `<div class="grid grid-cols-1 lg:grid-cols-3 gap-gutter-lg items-start"><div class="lg:col-span-2 flex flex-col gap-gutter-lg min-w-0">${left}</div>${card(side, 'p-gutter-lg flex flex-col gap-gutter-md', 'aside')}</div>`;
// bind: data-b="path.ke.state"
const get = p => p.split('.').reduce((o, k) => o[k], S);
const set = (p, v) => { const k = p.split('.'), last = k.pop(); k.reduce((o, x) => o[x], S)[last] = v; };
const field = (label, b, type = 'text', c = 'text-mono-sm', extra = '') => `<label class="flex flex-col gap-gutter-xs min-w-0"><span class="text-label-md text-on-surface">${label}</span><input type="${type}" data-b="${b}" value="${esc(get(b))}" class="${INPUT} ${c} w-full" ${extra}></label>`;
const check = (label, b) => `<label class="flex items-center justify-between gap-gutter-sm py-gutter-xs cursor-pointer"><span class="text-body-md text-on-surface">${label}</span><input type="checkbox" data-b="${b}" ${get(b) ? 'checked' : ''} class="${CHECK}"></label>`;
const select = (label, b, opts) => `<label class="flex flex-col gap-gutter-xs"><span class="text-label-md text-on-surface">${label}</span><select data-b="${b}" class="${INPUT} text-body-md">${opts.map(([v, t]) => `<option value="${v}" ${String(get(b)) === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>`;
const slider = (label, b, min, max, fmt, step = 1) => `<label class="flex flex-col gap-gutter-xs"><span class="flex items-center justify-between"><span class="text-label-md text-on-surface">${label}</span><span class="text-mono-sm text-primary tabular-nums" data-out="${b}">${fmt(get(b))}</span></span><input type="range" data-b="${b}" data-fmt="${fmt.name}" min="${min}" max="${max}" step="${step}" value="${get(b)}" class="w-full accent-primary"></label>`;
function pct(v) { return v + '%'; } function plain(v) { return String(v); } function signed(v) { return (v > 0 ? '+' : '') + v; } function px(v) { return v + ' px'; } function deg(v) { return v + '°'; }
const FMT = { pct, plain, signed, px, deg };
const folderRow = (label, b) => `<div class="flex flex-col gap-gutter-xs"><span class="text-label-md text-on-surface">${label}</span><div class="flex items-center gap-gutter-xs"><input data-b="${b}" value="${esc(get(b))}" class="${INPUT} flex-1 min-w-0 text-mono-sm">${btn('Pilih', 'folder', 'px-gutter-sm py-gutter-xs rounded-md bg-surface-container text-on-surface text-label-md', b)}</div></div>`;
const SWATCHES = [['#FFFFFF', 'Putih'], ['#181C23', 'Hitam'], ['#005AB3', 'Biru'], ['#DC2626', 'Merah'], ['#FACC15', 'Kuning'], ['#16A34A', 'Hijau']];
const colorPicker = (label, b) => {
  const cur = String(get(b) || '#FFFFFF').toUpperCase();
  return `<div class="flex flex-col gap-gutter-xs"><span class="text-label-md text-on-surface">${label}</span><div class="flex items-center gap-gutter-xs flex-wrap">${SWATCHES.map(([c, t]) => `<button type="button" data-a="wmcolor" data-v="${c}" title="${t}" aria-label="${t}" class="w-8 h-8 rounded-full border-2 ${cur === c ? 'border-primary scale-110 shadow-sm' : 'border-outline-variant/60'}" style="background:${c}"></button>`).join('')}<label class="inline-flex items-center gap-1.5 px-gutter-sm py-1 rounded-full bg-surface-container-low border border-outline-variant/60 text-label-sm cursor-pointer"><input type="color" data-b="${b}" value="${esc(cur)}" class="w-5 h-5 p-0 border-0 bg-transparent cursor-pointer"><span>Pilih</span></label></div></div>`;
};

// ---------- state ----------
const PAGES = [['dash', 'dashboard', 'Dasbor'], ['convert', 'transform', 'Konverter'], ['compress', 'compress', 'Kompresor'], ['resize', 'aspect_ratio', 'Pengubah Ukuran'], ['edit', 'tune', 'Editor'], ['watermark', 'branding_watermark', 'Studio Tanda Air'], ['yt', 'download', 'YouTube Downloader'], ['history', 'history', 'Riwayat'], ['settings', 'settings', 'Pengaturan']];
const IMG_FMTS = ['png', 'jpg', 'webp', 'bmp', 'tiff', 'gif', 'ico', 'tga', 'avif'];
const VID_FMTS = ['mp4', 'mkv', 'webm', 'mov', 'avi'];
const AUD_FMTS = ['mp3', 'wav', 'aac', 'm4a', 'flac', 'ogg'];
const fmtKind = f => IMG_FMTS.includes(f) ? 'image' : VID_FMTS.includes(f) ? 'video' : AUD_FMTS.includes(f) ? 'audio' : 'unknown';
const canConvert = (srcKind, targetFmt) => {
  const dst = fmtKind(targetFmt);
  if (srcKind === 'image') return dst === 'image';
  if (srcKind === 'video') return dst === 'video' || dst === 'audio';
  if (srcKind === 'audio') return dst === 'audio';
  return false;
};
const newEdit = () => ({ ops: [], crop: null, brightness: 0, contrast: 0, blur: 0, gray: false, remove_bg: false, bg_tolerance: 36, bg_feather: 2, enhance: false, enhance_sharpness: 45, enhance_clarity: 35, enhance_denoise: false, enhance_upscale: false });
const newQueue = () => ({ items: [], sel: 0 });
const S = {
  page: 'dash', settings: null, history: [], version: '', unread: [], busy: null, paused: false,
  q: { convert: newQueue(), compress: newQueue(), resize: newQueue(), edit: newQueue(), watermark: newQueue() },
  convert: { format: 'webp', quality: 95, bg: 'keep', out_dir: '', pattern: '{nama}_{format}', keep_meta: true },
  compress: { format: 'same', quality: 88, mode: 'lossy', out_dir: '', keep_meta: false },
  resize: { w: 1920, h: 1080, pct: 0, mode: 'fit', lock: true, out_dir: '', keep_meta: true },
  edit: newEdit(), ed: { undo: [], redo: [], zoom: 100, crop: false, format: 'same', quality: 96, out_dir: '' },
  wm: { kind: 'text', text: '© Framix', size: 48, color: '#FFFFFF', rotation: 0, opacity: 75, pos: 'br', x: .5, y: .5, logo: '', scale: 15, margin: 32 },
  wmo: { out_dir: '' },
  yt: { url: '', mode: 'mp4', quality: 'best', audio_quality: '192', out_dir: '', busy: false, pct: 0, status: '', result: null },
  pv: {}, results: {},
};
const queue = () => S.q[S.page];
const current = () => queue()?.items[queue().sel];
const good = items => items.filter(i => !i.error);

// ---------- spesifikasi untuk backend ----------
function spec(kind) {
  const st = S.settings, base = { pattern: st.pattern, keep_meta: st.keep_meta, format: 'same', quality: 92, overwrite: false };
  if (kind === 'convert') return { ...base, ...S.convert };
  if (kind === 'compress') { const c = S.compress; return { ...base, format: c.format, quality: c.mode === 'aggressive' ? Math.min(c.quality, 45) : c.quality, lossless: c.mode === 'lossless', out_dir: c.out_dir, keep_meta: c.keep_meta, skip_larger: true }; }
  if (kind === 'resize') { const r = S.resize; return { ...base, out_dir: r.out_dir, keep_meta: r.keep_meta, resize: { w: +r.w || 0, h: +r.h || 0, pct: +r.pct || 0, mode: r.mode, lock: r.lock } }; }
  if (kind === 'edit') return { ...base, format: S.ed.format, quality: S.ed.quality, out_dir: S.ed.out_dir, edit: S.edit };
  const w = S.wm; return { ...base, out_dir: S.wmo.out_dir, watermark: { ...w, size: +w.size || 24, margin: +w.margin || 0 } };
}

// ---------- pratinjau ----------
let pvTimer, pvSeq = 0;
function preview(delay = 200) {
  clearTimeout(pvTimer);
  pvTimer = setTimeout(async () => {
    const page = S.page, it = current(), n = ++pvSeq;
    if (!['compress', 'resize', 'edit', 'watermark'].includes(page) || !it) return;
    if (it.error) { S.pv[page] = { path: it.path, error: it.error }; return render(); }
    try {
      const s = spec(page);
      if (page === 'edit' && S.ed.crop) s.edit = { ...s.edit, crop: null };
      const [orig, out] = await Promise.all([call('original', { path: it.path }), call('preview', { path: it.path, spec: s, encode: page === 'compress' })]);
      if (n !== pvSeq) return;
      S.pv[page] = { path: it.path, orig: orig.url, ...out };
    } catch (e) { if (n !== pvSeq) return; S.pv[page] = { path: it.path, error: e }; }
    if (S.page === page) {
      const ae = document.activeElement;
      if (ae && $('#main')?.contains(ae) && ae.matches('input[type="text"],input[type="number"],input[type="color"]')) {
        const img = $('#wmimg') || $('#canvas');
        if (img && r.url) img.src = r.url;
      } else {
        render();
      }
    }
  }, delay);
}
const pvFor = () => { const p = S.pv[S.page], it = current(); return p && it && p.path === it.path ? p : null; };

// ---------- antrean ----------
function statusBadge(i) {
  return i.error ? badge('Gagal', 'err') : ({ processing: badge(`${S.paused ? 'Dijeda' : 'Memproses'} ${i.pct || 0}%`, S.paused ? 'warn' : 'run'), done: badge('Selesai', 'ok'), failed: badge('Gagal', 'err'), cancelled: badge('Dibatalkan', 'idle'), skipped: badge('Lebih besar, dilewati', 'warn'), queued: badge(S.paused ? 'Dijeda' : 'Menunggu', S.paused ? 'warn' : 'idle') }[i.status] || badge('Siap', 'ok'));
}
function rows(sub) {
  const q = queue();
  if (!q.items.length) return `<div class="rounded-lg bg-surface-container-low/60 p-gutter-xl text-center text-body-md text-on-surface-variant">Belum ada gambar. Tekan tombol Tambah atau seret berkas ke jendela ini.</div>`;
  return `<div class="flex flex-col gap-gutter-sm max-h-[28rem] overflow-y-auto">${q.items.map((i, n) => {
    const bad = i.error || i.status === 'failed';
    return `<div ${at('pick', n)} class="rounded-lg p-gutter-sm flex items-center justify-between gap-gutter-md border cursor-pointer ${bad ? 'bg-error-container/30 border-error/30' : n === q.sel ? 'bg-surface-container-low/80 border-primary/30' : 'bg-surface-container-low/80 border-outline-variant/30'}">
    <div class="flex items-center gap-gutter-md min-w-0"><input type="checkbox" data-check="${n}" ${i.checked ? 'checked' : ''} class="${CHECK}" aria-label="Pilih ${esc(i.name)}">
    ${i.thumb ? `<img src="${i.thumb}" alt="" class="w-14 h-12 rounded-md object-cover shrink-0">` : `<div class="w-14 h-12 rounded-md bg-surface-container flex items-center justify-center shrink-0 ${i.kind === 'video' || i.kind === 'audio' ? 'text-primary' : 'text-outline'}">${ms(i.kind === 'video' ? 'movie' : i.kind === 'audio' ? 'audio_file' : 'broken_image')}</div>`}
    <div class="min-w-0"><p class="text-title-md text-on-surface truncate">${esc(i.name)}</p><p class="text-mono-sm tabular-nums truncate ${bad ? 'text-error' : 'text-on-surface-variant'}">${bad ? `${esc(i.format)} • ${esc(i.error || i.msg)}` : sub(i)}</p></div></div>
    <div class="flex items-center gap-gutter-xs">${i.status === 'skipped' ? btn('Simpan saja', 'force', SOFT, n, S.busy) : ''}${i.status === 'done' ? btn('Buka Lokasi', 'reveal', SOFT, i.out) : ''}${statusBadge(i)}</div></div>`;
  }).join('')}</div>`;
}
// cermin target_size() di engine.rs
function target(i) {
  const r = S.resize, c = v => Math.min(Math.max(Math.round(v), 1), 30000), p = +r.pct;
  let w = +r.w || 0, h = +r.h || 0;
  if (p > 0) return `${c(i.w * p / 100)} × ${c(i.h * p / 100)} px`;
  if (!w && !h) [w, h] = [i.w, i.h]; else if (!h) h = c(w * i.h / i.w); else if (!w) w = c(h * i.w / i.h);
  if (r.mode === 'fit' && r.lock) { const k = Math.min(w / i.w, h / i.h); [w, h] = [c(i.w * k), c(i.h * k)]; }
  return `${w} × ${h} px`;
}
const saved = (b, a) => { const d = (a - b) / b * 100; return `${d > 0 ? '+' : ''}${num(d)}%`; };
const jobControls = () => `<div class="grid grid-cols-3 gap-gutter-xs">${btn('Jeda', 'pause', 'px-gutter-sm py-gutter-xs rounded-full bg-warning-container text-on-warning-container text-label-md', undefined, !S.busy || S.paused)}${btn('Lanjutkan', 'resume', SOFT, undefined, !S.paused)}${btn('Batalkan', 'cancel', DANGER, undefined, !S.busy)}</div>`;
function progress() {
  const b = S.busy; if (!b || b.kind !== S.page) return 0;
  const its = S.q[b.kind].items.filter(i => b.paths.includes(i.path));
  return Math.round(its.reduce((s, i) => s + (i.status === 'processing' ? i.pct : i.status === 'queued' ? 0 : 100), 0) / Math.max(its.length, 1));
}
const bar = () => `<div class="flex items-center justify-between"><span class="text-label-md text-on-surface">Kemajuan Antrean</span><span class="text-mono-sm text-primary tabular-nums">${progress()}%</span></div><div class="h-2 w-full rounded-full bg-surface-container-highest overflow-hidden"><div class="fx-bar h-full rounded-full bg-primary" style="width:${progress()}%"></div></div>`;
const foot = inner => `<div class="pt-gutter-sm border-t border-outline-variant/40 flex flex-col gap-gutter-sm">${inner}</div>`;
function resultCard() {
  const r = S.results[S.page]; if (!r) return '';
  const tile = (l, v, c) => `<div class="rounded-lg bg-surface-container-low/80 p-gutter-md"><span class="text-label-sm text-on-surface-variant">${l}</span><p class="text-headline-md tabular-nums ${c}">${v}</p></div>`;
  const anim = S.freshResult === S.page ? ' fx-card' : '';
  return card(`<div class="flex flex-wrap items-center justify-between gap-gutter-md">${h2('Hasil Pemrosesan')}<div class="flex items-center gap-gutter-sm">${r.errors.length ? btn('Lihat Detail File Gagal', 'detail', DANGER, S.history.findIndex(e => e.time === r.time)) : ''}${btn(ms('folder_open', 'text-title-md text-primary') + 'Buka Folder Hasil', 'open', OUTLINE, r.out_dir)}</div></div>
  <div class="grid grid-cols-2 sm:grid-cols-4 gap-gutter-md">${tile('Berhasil', r.ok + ' berkas', 'text-success')}${tile('Gagal', r.failed + ' berkas', 'text-error')}${tile('Total Ukuran Asli', bytes(r.before), 'text-on-surface')}${tile('Total Ukuran Hasil', bytes(r.after), 'text-primary')}</div>`, 'p-gutter-lg flex flex-col gap-gutter-md' + anim);
}

// ---------- potong ----------
const pct100 = v => v * 100 + '%';
const boxStyle = ([x, y, w, h]) => `left:${pct100(x)};top:${pct100(y)};width:${pct100(w)};height:${pct100(h)}`;
function cropBox() {
  const dot = (h, pos, cur) => `<span data-h="${h}" class="absolute w-4 h-4 rounded-full bg-white border-2 border-primary shadow ${pos}" style="cursor:${cur}"></span>`;
  return `<div class="absolute inset-0 overflow-hidden"><div id="rect" data-h="move" class="absolute border-2 border-white cursor-move" style="touch-action:none;box-shadow:0 0 0 9999px rgb(24 28 35/.5);${boxStyle(S.ed.draft)}"></div></div>
  <div id="handles" class="absolute pointer-events-none" style="${boxStyle(S.ed.draft)}"><div class="pointer-events-auto">${dot('nw', '-left-2 -top-2', 'nwse-resize')}${dot('ne', '-right-2 -top-2', 'nesw-resize')}${dot('sw', '-left-2 -bottom-2', 'nesw-resize')}${dot('se', '-right-2 -bottom-2', 'nwse-resize')}</div></div>`;
}
// rasio piksel w/h → rasio dalam koordinat 0..1 milik gambar
function normRatio() { const p = pvFor(); return S.ed.ratio && p ? S.ed.ratio * p.h / p.w : 0; }
function startBox() {
  const k = normRatio(); let w = .8, h = .8;
  if (k) { h = w / k; if (h > .8) { h = .8; w = h * k; } }
  return [(1 - w) / 2, (1 - h) / 2, w, h];
}

// ---------- halaman ----------
const view = {
  dash() {
    const h = S.history, sum = k => h.reduce((s, e) => s + e[k], 0), before = sum('before'), after = sum('after'), diff = Math.max(before - after, 0);
    const stat = (l, v, icon, c, vc = c) => `<article class="h-full ${CARD} p-gutter-md flex flex-col justify-between gap-gutter-sm"><div class="flex items-center justify-between"><span class="text-label-md text-on-surface-variant">${l}</span>${ms(icon, 'text-title-lg ' + c)}</div><p class="text-headline-lg tabular-nums ${vc}">${v}</p></article>`;
    const quick = [['convert', 'transform', 'Konversi Gambar', 'Ubah format ke PNG, JPG, WebP, AVIF, TIFF, atau ICO secara massal.'], ['compress', 'compress', 'Kompres Gambar', 'Perkecil ukuran file dengan perbandingan pratinjau langsung.'], ['resize', 'aspect_ratio', 'Ubah Ukuran Gambar', 'Atur dimensi piksel, persentase, atau preset media sosial.'], ['edit', 'tune', 'Edit Gambar', 'Potong, putar, balik, dan sesuaikan cahaya secara non-destruktif.'], ['watermark', 'branding_watermark', 'Tambah Tanda Air', 'Pasang teks atau logo hak cipta ke seluruh koleksi foto.']];
    const th = (t, c = 'px-gutter-md') => `<th class="py-gutter-sm ${c} text-label-md">${t}</th>`;
    return `<div class="flex flex-wrap items-end justify-between gap-gutter-md"><div><h1 class="text-display-lg text-on-surface">Ringkasan Studio Framix</h1><p class="text-body-md text-on-surface-variant">Pantau statistik pemrosesan gambar, efisiensi ruang penyimpanan, dan mulai tugas baru dengan cepat.</p></div>${btn(ms('transform', 'text-title-lg') + '<span class="text-label-lg">Mulai Konversi Baru</span>', 'go', 'inline-flex items-center gap-gutter-sm px-gutter-lg py-gutter-sm rounded-full bg-primary text-on-primary shadow-md hover:bg-primary-container', 'convert')}</div>
    <section class="grid grid-cols-2 lg:grid-cols-5 gap-gutter-md">${stat('Total Gambar Diproses', num(sum('total')), 'photo_library', 'text-primary', 'text-on-surface')}${stat('Operasi Berhasil', num(sum('ok')), 'check_circle', 'text-success')}${stat('Operasi Gagal', num(sum('failed')), 'error', 'text-error')}${stat('Penyimpanan Dihemat', bytes(diff), 'savings', 'text-primary')}${stat('Total Tugas', num(h.length), 'layers', 'text-secondary', 'text-on-surface')}</section>
    <section class="flex flex-col gap-gutter-md">${h2('Tindakan Cepat')}<div class="grid grid-cols-2 lg:grid-cols-3 gap-gutter-md">${quick.map(([p, icon, t, d]) => btn(`<div class="w-11 h-11 rounded-md bg-primary/10 text-primary flex items-center justify-center shrink-0">${ms(icon, 'text-headline-md')}</div><div class="flex flex-col gap-gutter-xs"><h3 class="text-title-md text-on-surface">${t}</h3><p class="text-body-sm text-on-surface-variant">${d}</p></div>`, 'go', 'h-full text-left rounded-xl bg-surface-container-lowest/75 backdrop-blur-xl border border-surface-bright shadow-sm p-gutter-lg flex items-start gap-gutter-md hover:bg-surface-container-lowest hover:border-primary/40', p)).join('')}</div></section>
    <div class="grid grid-cols-1 lg:grid-cols-3 gap-gutter-lg items-start">${card(`<div class="flex items-center justify-between">${h2('Aktivitas Terkini')}${btn('Lihat Semua Riwayat', 'go', 'text-label-md text-primary hover:underline', 'history')}</div>
      ${h.length ? `<div class="overflow-x-auto"><table class="w-full text-left border-collapse"><thead><tr class="border-b border-outline-variant/50 text-on-surface-variant">${th('Nama Operasi', 'pr-gutter-md')}${th('Tanggal &amp; Waktu')}${th('Jumlah')}${th('Status')}${th('Tindakan', 'pl-gutter-md text-right')}</tr></thead><tbody class="divide-y divide-outline-variant/30">${h.slice(0, 4).map((e, n) => `<tr><td class="py-gutter-sm pr-gutter-md text-title-md">${esc(e.label)}</td><td class="py-gutter-sm px-gutter-md text-mono-sm text-on-surface-variant">${when(e.time)}</td><td class="py-gutter-sm px-gutter-md text-mono-md">${e.total} gambar</td><td class="py-gutter-sm px-gutter-md">${outcome(e)}</td><td class="py-gutter-sm pl-gutter-md text-right">${btn('Lihat Detail', 'detail', SOFT, n)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="text-body-md text-on-surface-variant">Belum ada aktivitas. Hasil tugas pertama Anda akan muncul di sini.</p>'}`, 'lg:col-span-2 p-gutter-lg flex flex-col gap-gutter-md')}
    ${card(`<div class="flex items-center justify-between">${h2('Ringkasan Penyimpanan')}${ms('hard_drive', 'text-headline-md text-primary')}</div><div class="rounded-lg bg-surface-container-low/80 p-gutter-md flex flex-col gap-gutter-sm">${[['Total Ukuran File Asli', before], ['Ukuran Setelah Diproses', after]].map(([l, v]) => `<div class="flex items-center justify-between"><span class="text-body-sm text-on-surface-variant">${l}</span><span class="text-mono-md">${bytes(v)}</span></div>`).join('')}<div class="h-2.5 w-full rounded-full bg-surface-container-highest overflow-hidden"><div class="h-full rounded-full bg-primary" style="width:${before ? Math.min(after / before * 100, 100) : 0}%"></div></div></div>
      <div class="rounded-lg bg-success-container/70 border border-success/20 p-gutter-md flex items-center justify-between"><div class="flex flex-col"><span class="text-label-md text-on-success-container">Total Ruang Dihemat</span><span class="text-body-sm text-on-success-container">Efisiensi rata-rata ${before ? num(diff / before * 100) : 0}%</span></div><span class="text-headline-lg text-on-success-container">${bytes(diff)}</span></div>`)}</div>`;
  },

  convert() {
    const q = queue(), c = S.convert;
    const validItems = good(q.items);
    const hasImg = validItems.some(i => (i.kind || 'image') === 'image');
    const hasVid = validItems.some(i => i.kind === 'video');
    const hasAud = validItems.some(i => i.kind === 'audio');
    const mixed = hasImg && (hasVid || hasAud);
    const allowFmt = f => !validItems.length || validItems.every(i => canConvert(i.kind || 'image', f));
    const fmtBtn = f => {
      const ok = allowFmt(f);
      return btn({ webp: 'WebP' }[f] || f.toUpperCase(), 'format', `px-gutter-sm py-gutter-xs rounded-full text-mono-sm ${c.format === f && ok ? 'bg-primary text-on-primary shadow-sm' : ok ? 'bg-surface-container-low text-on-surface hover:bg-surface-container' : 'bg-surface-container-low/50 text-on-surface-variant/40 cursor-not-allowed'}`, f, !ok);
    };
    const drop = `<section class="rounded-xl bg-surface-container-lowest/70 backdrop-blur-xl border-2 border-dashed border-primary/40 p-gutter-lg flex flex-col sm:flex-row items-center justify-between gap-gutter-md"><div class="flex items-center gap-gutter-md"><div class="w-12 h-12 rounded-full bg-primary/10 text-primary flex items-center justify-center shrink-0">${ms('cloud_upload', 'text-headline-md')}</div><div><h2 class="text-title-md text-on-surface">Seret dan lepas gambar, video, audio, atau folder di sini</h2><p class="text-body-sm text-on-surface-variant">Gambar hanya bisa dikonversi ke format gambar. Video/audio bisa ke MP4, MP3, WAV, MKV, dll.</p></div></div><div class="flex items-center gap-gutter-sm shrink-0">${btn('Hapus yang Dipilih', 'removeSel', SOFT, undefined, S.busy)}${btn('Hapus Semua', 'removeAll', DANGER, undefined, S.busy)}</div></section>`;
    const list = card(`<div class="flex flex-wrap items-center justify-between gap-gutter-sm">${h2(`Antrean Konversi (${q.items.length} Berkas)`)}<span class="text-mono-sm text-on-surface-variant">Total Asli: ${bytes(q.items.reduce((s, i) => s + i.size, 0))}</span></div>${mixed ? `<p class="text-body-sm text-error">Antrean mencampur berkas gambar dan video/audio. Pisahkan agar konversi valid (file gambar tidak dapat dijadikan video).</p>` : ''}${rows(i => i.kind === 'video' || i.kind === 'audio' ? `${i.format} • ${i.kind === 'video' ? 'Video' : 'Audio'} • ${bytes(i.size)}` : `${i.format} • ${i.w} × ${i.h} px • ${bytes(i.size)}`)}`);
    const isMediaFmt = fmtKind(c.format) !== 'image';
    return head('Konverter Gambar &amp; Media', 'Ubah format gambar atau konversi video &amp; audio (MP4 ↔ MP3, dll.) secara aman sesuai jenis berkasnya.', addButtons()) + two(drop + list + resultCard(),
      `${h2('Pengaturan Konversi')}
      <div class="flex flex-col gap-gutter-xs"><span class="text-label-md text-on-surface">Format Gambar</span><div class="grid grid-cols-3 gap-gutter-xs">${IMG_FMTS.map(fmtBtn).join('')}</div></div>
      <div class="flex flex-col gap-gutter-xs"><span class="text-label-md text-on-surface">Format Video</span><div class="grid grid-cols-3 gap-gutter-xs">${VID_FMTS.map(fmtBtn).join('')}</div></div>
      <div class="flex flex-col gap-gutter-xs"><span class="text-label-md text-on-surface">Format Audio (Ekstrak / Konversi)</span><div class="grid grid-cols-3 gap-gutter-xs">${AUD_FMTS.map(fmtBtn).join('')}</div></div>
      ${['jpg', 'webp', 'avif'].includes(c.format) || isMediaFmt ? slider('Kualitas Keluaran', 'convert.quality', 1, 100, pct) : '<p class="text-body-sm text-on-surface-variant">Format ini tidak memakai pengaturan kualitas.</p>'}
      ${!isMediaFmt ? select('Transparansi / Latar Belakang', 'convert.bg', [['keep', 'Pertahankan Transparansi (Alpha)'], ['white', 'Isi Latar Putih (#FFFFFF)'], ['black', 'Isi Latar Hitam (#181C23)']]) : ''}
      ${folderRow('Folder Tujuan Penyimpanan', 'convert.out_dir')}${field('Aturan Penamaan File', 'convert.pattern')}
      ${!isMediaFmt ? check('Pertahankan Metadata (JPG/PNG)', 'convert.keep_meta') : ''}
      ${foot(bar() + btn(ms('play_arrow', 'text-title-lg') + 'Konversi Semua', 'run', PRIMARY, 'all', S.busy || mixed) + jobControls() + btn('Hapus File yang Gagal', 'removeFailed', 'w-full px-gutter-md py-gutter-xs rounded-full bg-surface-container-low text-error text-label-md hover:bg-error-container/50', undefined, S.busy))}`);
  },

  compress() {
    const it = current(), p = pvFor();
    const pane = (label, size, url, lc, sc) => `<div class="rounded-lg bg-surface-container-low/80 p-gutter-sm flex flex-col gap-gutter-sm"><div class="flex items-center justify-between"><span class="text-label-md ${lc}">${label}</span><span class="text-mono-sm ${sc}">${size}</span></div>${url ? `<img src="${url}" alt="${label}" class="fx-img w-full h-56 rounded-md object-contain">` : `<div class="w-full h-56 rounded-md flex items-center justify-center text-body-sm text-on-surface-variant text-center px-4">${p?.error ? esc(p.error) : it ? 'Menyiapkan pratinjau…' : 'Tambahkan gambar untuk membandingkan'}</div>`}</div>`;
    const gain = p?.size && it ? badge(p.size < it.size ? `Penghematan Aktual: ${saved(it.size, p.size)} (${bytes(it.size - p.size)} dihemat)` : `Hasil lebih besar: ${saved(it.size, p.size)}`, p.size < it.size ? 'ok' : 'warn') : '';
    const fmtName = S.compress.format === 'same' ? (it?.format || '') : S.compress.format.toUpperCase();
    const cmp = card(`<div class="flex flex-wrap items-center justify-between gap-gutter-sm">${h2('Pratinjau Perbandingan')}${gain}</div><div class="grid grid-cols-2 gap-gutter-md">${pane('Gambar Asli', it ? bytes(it.size) : '', p?.orig, 'text-on-surface', 'text-on-surface-variant')}${pane(`Gambar Terkompresi ${fmtName ? `(${fmtName} ${S.compress.mode === 'lossless' ? 'lossless' : spec('compress').quality + '%'})` : ''}`, p?.size ? bytes(p.size) : '', p?.url, 'text-primary', 'text-success')}</div>`);
    const list = card(`<div class="rounded-lg border-2 border-dashed border-primary/35 bg-surface-container-low/50 p-gutter-md flex items-center justify-between gap-gutter-md"><div class="flex items-center gap-gutter-sm">${ms('cloud_upload', 'text-headline-md text-primary')}<span class="text-body-md">Seret dan lepas gambar tambahan ke antrean kompresi</span></div><span class="text-mono-sm text-on-surface-variant">${good(queue().items).length} berkas siap</span></div>${rows(i => i.after ? `${bytes(i.size)} → ${bytes(i.after)} (${saved(i.size, i.after)})` : `${i.format} • ${bytes(i.size)}`)}`);
    return head('Kompresor Gambar Cerdas', 'Kurangi ukuran berkas sambil memantau kejernihan visual sebelum menyimpan.', addButtons()) + two(cmp + list + resultCard(),
      `${h2('Pengaturan Kompresi')}${slider('Kualitas (1–100)', 'compress.quality', 1, 100, plain)}<p class="text-body-sm text-on-surface-variant">Angka kualitas tidak setara antarformat. PNG selalu lossless.</p>
      ${select('Mode Kompresi', 'compress.mode', [['lossy', 'Lossy Cerdas (Seimbang)'], ['lossless', 'Lossless (PNG/WebP)'], ['aggressive', 'Agresif (Ukuran Minimum)']])}${select('Format Hasil', 'compress.format', [['same', 'Sama dengan Asli'], ['webp', 'WebP'], ['jpg', 'JPG/JPEG'], ['avif', 'AVIF']])}${folderRow('Folder Hasil', 'compress.out_dir')}${check('Pertahankan Metadata', 'compress.keep_meta')}
      ${foot(bar() + btn(ms('compress', 'text-title-lg') + 'Kompres Semua', 'run', PRIMARY, 'all', S.busy) + btn('Kompres yang Dipilih', 'run', SOFTW, 'sel', S.busy) + `<div class="grid grid-cols-2 gap-gutter-xs">${btn('Atur Ulang', 'resetCompress', SOFT)}${btn('Batalkan', 'cancel', DANGER, undefined, !S.busy)}</div>`)}`);
  },

  resize() {
    const it = current(), p = pvFor(), r = S.resize;
    const pv = card(`<div class="flex items-center justify-between gap-2">${h2('Pratinjau Ukuran Target')}<span class="text-mono-sm text-primary">${p?.w ? `Asli: ${p.sw} × ${p.sh} px → Target: ${p.w} × ${p.h} px` : ''}</span></div><div class="rounded-lg bg-surface-container-low/80 p-gutter-md flex items-center justify-center h-72">${p?.url ? `<img src="${p.url}" alt="Pratinjau hasil" class="max-w-full max-h-full rounded-md shadow-sm">` : `<span class="text-body-sm text-on-surface-variant">${p?.error ? esc(p.error) : it ? 'Menyiapkan pratinjau…' : 'Tambahkan gambar untuk melihat ukuran target'}</span>`}</div>`);
    const list = card(h2(`Antrean Gambar (${queue().items.length} Berkas)`) + rows(i => `${i.w} × ${i.h} px → ${i.error ? '' : target(i)}`));
    const radio = (v, t) => `<label class="flex items-center gap-gutter-sm p-gutter-xs rounded-md bg-surface-container-low/80 cursor-pointer"><input type="radio" name="rm" data-b="resize.mode" value="${v}" ${r.mode === v ? 'checked' : ''} class="text-primary focus:ring-primary"><span class="text-body-sm">${t}</span></label>`;
    return head('Pengubah Ukuran Gambar', 'Sesuaikan dimensi piksel, persentase skala, atau gunakan preset standar secara massal.', addButtons('Tambah Gambar')) + two(pv + list + resultCard(),
      `${h2('Dimensi &amp; Preset')}<div class="grid grid-cols-2 gap-gutter-sm">${field('Lebar (px)', 'resize.w', 'number', 'text-mono-md')}${field('Tinggi (px)', 'resize.h', 'number', 'text-mono-md')}</div>${check('Kunci Rasio Aspek', 'resize.lock')}${field('Ubah Berdasarkan Persentase (%)', 'resize.pct', 'number', 'text-mono-md', 'min="0" placeholder="0 = pakai piksel"')}
      <div class="flex flex-col gap-gutter-xs"><span class="text-label-md">Mode Pengubahan Ukuran</span>${radio('fit', 'Sesuaikan / Muat (seluruh gambar terlihat)')}${radio('fill', 'Isi / Potong (tepi terpotong)')}${radio('stretch', 'Regangkan (bisa distorsi)')}</div>
      <div class="flex flex-col gap-gutter-xs"><span class="text-label-md">Preset Cepat</span><div class="grid grid-cols-2 gap-gutter-xs">${['1920×1080', '1280×720', '1080×1080', '1080×1350'].map(v => btn(v.replace('×', ' × '), 'preset', `px-gutter-sm py-gutter-xs rounded-full text-mono-sm ${!+r.pct && v === `${r.w}×${r.h}` ? 'bg-primary text-on-primary' : 'bg-surface-container-low hover:bg-surface-container'}`, v)).join('')}</div>${btn('Dimensi Kustom', 'custom', SOFT)}</div>
      ${foot(btn('Terapkan pada yang Dipilih', 'run', SOFTW, 'sel', S.busy) + btn('Terapkan pada Semua', 'run', SOFTW, 'all', S.busy) + folderRow('Folder Hasil', 'resize.out_dir') + `<div class="grid grid-cols-2 gap-gutter-xs">${btn('Atur Ulang', 'resetResize', SOFT)}${btn('Ekspor Gambar', 'run', 'px-gutter-sm py-gutter-xs rounded-full bg-primary text-on-primary text-label-md shadow-sm', 'one', S.busy)}</div>` + (S.busy ? bar() + jobControls() : ''))}`);
  },

  edit() {
    const it = current(), p = pvFor(), E = S.edit;
    const tool = (icon, t, a, v) => btn(ms(icon, 'text-title-md text-primary') + t, a, `flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs rounded-md text-label-md ${a === 'crop' && (S.ed.crop || E.crop) ? 'bg-primary/15' : 'bg-surface-container-low hover:bg-surface-container'}`, v, !it);
    const top = (icon, t, a, off) => btn(ms(icon, 'text-title-md') + t, a, OUTLINE.replace('py-gutter-sm', 'py-gutter-xs').replace('text-label-lg', 'text-label-md'), undefined, off);
    const canvas = card(`<div class="flex flex-wrap items-center justify-between gap-gutter-sm"><div class="flex items-center gap-gutter-sm min-w-0"><span class="text-title-md truncate">${esc(it?.name || 'Belum ada gambar')}</span><span class="text-mono-sm text-on-surface-variant">${it?.w ? `Asli: ${it.w} × ${it.h} px` : ''}</span></div><div class="flex items-center gap-gutter-xs bg-surface-container-low rounded-full px-gutter-sm py-gutter-xs">${btn(ms('zoom_out', 'text-body-md'), 'zoom', 'w-7 h-7 rounded-full hover:bg-surface-container', -25)}<span class="text-mono-sm px-gutter-xs">${S.ed.zoom}%</span>${btn(ms('zoom_in', 'text-body-md'), 'zoom', 'w-7 h-7 rounded-full hover:bg-surface-container', 25)}${btn('Sesuaikan dengan Layar', 'zoom', 'px-gutter-sm py-gutter-xs rounded-full bg-surface-container-lowest text-primary text-label-sm', 0)}</div></div>
      ${S.ed.crop ? '<p class="text-body-sm text-primary">Geser kotak atau tarik sudutnya, lalu tekan Terapkan (atau Enter).</p>' : ''}
      <div class="rounded-lg bg-surface-container-low/90 p-gutter-lg flex overflow-auto max-h-[36rem] min-h-[24rem]"${E.remove_bg ? ' style="background-image:radial-gradient(#cbd5e1 1px,transparent 1px);background-size:12px 12px"' : ''}>${p?.url ? `<div id="stage" class="relative m-auto shrink-0" style="width:min(${S.ed.zoom}%, ${(30 * p.w / p.h) * S.ed.zoom / 100}rem)"><img id="canvas" src="${p.url}" alt="Kanvas penyuntingan" class="fx-img block w-full shadow-md" draggable="false">${S.ed.crop ? cropBox() : ''}</div>` : `<div class="m-auto flex flex-col items-center gap-gutter-md text-body-md text-on-surface-variant">${p?.error ? esc(p.error) : it ? 'Menyiapkan pratinjau…' : 'Tambahkan gambar untuk mulai menyunting' + btn('Tambah File', 'add', OUTLINE)}</div>`}</div>
      ${queue().items.length > 1 ? `<div class="flex gap-gutter-sm overflow-x-auto">${queue().items.map((i, n) => btn(i.thumb ? `<img src="${i.thumb}" alt="${esc(i.name)}" class="w-16 h-12 object-cover rounded-md">` : ms('broken_image'), 'pick', `p-1 rounded-md border shrink-0 ${n === queue().sel ? 'border-primary' : 'border-transparent'}`, n)).join('')}</div>` : ''}`);
    return head('Editor Gambar Non-Destruktif', 'Berkas asli tetap aman tidak berubah hingga Anda mengekspor hasil akhir.', top('undo', 'Batalkan', 'undo', !S.ed.undo.length) + top('redo', 'Ulangi', 'redo', !S.ed.redo.length) + top('restart_alt', 'Atur Ulang', 'resetEdit') + top('add_photo_alternate', 'Buka Gambar', 'add') + top('delete_sweep', 'Reset Gambar', 'removeAll', !it || S.busy) + btn('Terapkan', 'applyCrop', 'px-gutter-md py-gutter-xs rounded-full bg-secondary-container text-on-secondary-container text-label-md', undefined, !S.ed.crop) + btn(ms('download', 'text-title-md') + 'Ekspor', 'run', PRIMARY.replace('w-full', '').replace('py-gutter-sm', 'py-gutter-xs'), 'one', !it || it.error || S.busy))
      + two(canvas + resultCard(), `${h2('Alat Penyuntingan')}<div class="flex flex-col gap-gutter-xs"><span class="text-label-md">Potong &amp; Orientasi</span><div class="grid grid-cols-2 gap-gutter-xs">${tool('crop', 'Potong (Crop)', 'crop')}${tool('rotate_right', 'Putar 90°', 'op', 'r90')}${tool('rotate_right', 'Putar 180°', 'op', 'r180')}${tool('rotate_right', 'Putar 270°', 'op', 'r270')}${tool('flip', 'Balik Horizontal', 'op', 'fh')}${tool('flip', 'Balik Vertikal', 'op', 'fv')}</div></div>
      ${S.ed.crop ? `<div class="flex gap-gutter-xs">${[['0', 'Bebas'], ['1', '1:1'], ['1.3333', '4:3'], ['1.7778', '16:9']].map(([v, t]) => btn(t, 'ratio', `${SOFT} ${String(S.ed.ratio || 0) === v ? '!bg-primary !text-on-primary' : ''}`, v)).join('')}</div>` : ''}
      ${foot(check('Hapus Latar Belakang', 'edit.remove_bg') + (E.remove_bg ? slider('Toleransi Warna', 'edit.bg_tolerance', 5, 140, plain) + slider('Haluskan Tepi (Feather)', 'edit.bg_feather', 0, 10, px) : ''))}
      ${foot(check('Image Enhancer (Tingkatkan Kualitas)', 'edit.enhance') + (E.enhance ? slider('Ketajaman (Sharpen)', 'edit.enhance_sharpness', 0, 100, pct) + slider('Kejernihan (Clarity)', 'edit.enhance_clarity', 0, 100, pct) + check('Kurangi Noise (Denoise)', 'edit.enhance_denoise') + check('Perbesar Resolusi 2× (Upscale)', 'edit.enhance_upscale') : ''))}
      ${foot(slider('Kecerahan', 'edit.brightness', -100, 100, signed) + slider('Kontras', 'edit.contrast', -100, 100, signed) + slider('Buram (Blur)', 'edit.blur', 0, 50, px) + check('Skala Abu-abu (Grayscale)', 'edit.gray'))}${foot(select('Format Ekspor', 'ed.format', [['same', 'Sama dengan Asli'], ['png', 'PNG'], ['jpg', 'JPG'], ['webp', 'WebP']]) + folderRow('Folder Hasil', 'ed.out_dir'))}`);
  },

  watermark() {
    const it = current(), p = pvFor(), w = S.wm;
    const pv = card(`<div class="flex items-center justify-between">${h2('Pratinjau Langsung')}${btn('Perbarui Pratinjau', 'refresh', 'px-gutter-md py-gutter-xs rounded-full bg-surface-container-low text-primary text-label-md')}</div><div class="rounded-lg bg-surface-container-low h-96 flex items-center justify-center overflow-hidden">${p?.url ? `<img id="wmimg" src="${p.url}" alt="Pratinjau tanda air" class="fx-img max-w-full max-h-full ${w.pos === 'custom' ? 'cursor-crosshair' : ''}">` : `<span class="text-body-sm text-on-surface-variant px-4 text-center">${p?.error ? esc(p.error) : it ? 'Menyiapkan pratinjau…' : 'Tambahkan gambar untuk melihat pratinjau'}</span>`}</div>${w.pos === 'custom' ? '<p class="text-body-sm text-primary">Klik pada gambar untuk meletakkan tanda air.</p>' : ''}`);
    const tab = (v, t) => btn(t, 'wmkind', `relative z-10 px-gutter-sm py-gutter-xs rounded-full text-label-md ${w.kind === v ? 'text-on-primary' : 'text-on-surface-variant hover:text-on-surface'}`, v);
    const pos = [['tl', 'Kiri Atas'], ['tc', 'Tengah Atas'], ['tr', 'Kanan Atas'], ['custom', 'Kustom'], ['c', 'Tengah'], ['bl', 'Kiri Bawah'], ['bc', 'Tengah Bawah'], ['br', 'Kanan Bawah']];
    const list = queue().items.length ? card(rows(i => `${i.w} × ${i.h} px • ${bytes(i.size)}`)) : '';
    const wmFields = `<div class="${S.freshPanel === 'wm' ? 'fx-panel ' : ''}flex flex-col gap-gutter-md">${w.kind === 'text' ? `${field('Isi Teks', 'wm.text', 'text', 'text-body-md')}${field('Ukuran Fon (px)', 'wm.size', 'number', 'text-mono-md')}${colorPicker('Warna Teks', 'wm.color')}` : `<div class="flex items-center justify-between gap-gutter-sm"><span class="text-body-sm truncate">${esc(w.logo.split(/[\\/]/).pop() || 'Belum ada logo')}</span><div class="flex items-center gap-gutter-xs shrink-0">${btn('Unggah Logo', 'logo', SOFT)}${btn('Reset', 'resetLogo', SOFT, undefined, !w.logo)}</div></div>${slider('Ukuran Logo (% lebar)', 'wm.scale', 1, 100, pct)}`}</div>`;
    return head('Studio Tanda Air (Watermark)', 'Lindungi karya visual Anda dengan tanda air teks atau logo kustom secara massal.', addButtons('Tambah Gambar')) + two(pv + list + resultCard(),
      `${h2('Jenis &amp; Pengaturan')}<div class="relative grid grid-cols-2 gap-gutter-xs p-1 rounded-full bg-surface-container-low/80 border border-white/60"><div id="wm-pill" class="fx-seg-pill" style="left:4px"></div>${tab('text', 'Watermark Teks')}${tab('logo', 'Watermark Logo')}</div>
      ${wmFields}
      <div class="grid grid-cols-2 gap-gutter-sm">${slider('Rotasi', 'wm.rotation', -180, 180, deg)}${slider('Opasitas', 'wm.opacity', 10, 100, pct)}</div>${slider('Margin', 'wm.margin', 0, 200, px)}
      ${foot(`<span class="text-label-md">Posisi Tanda Air</span><div class="grid grid-cols-3 gap-gutter-xs">${pos.map(([v, t]) => btn(t, 'pos', `${v === 'br' ? 'col-span-2' : ''} px-gutter-xs py-gutter-xs rounded-md text-label-sm ${w.pos === v ? 'bg-primary text-on-primary' : 'bg-surface-container-low text-on-surface-variant'}`, v)).join('')}</div>`)}
      ${foot(folderRow('Folder Hasil', 'wmo.out_dir') + `<div class="grid grid-cols-2 gap-gutter-xs">${btn('Terapkan Pilihan', 'run', SOFT, 'sel', S.busy)}${btn('Terapkan Semua', 'run', SOFT, 'all', S.busy)}</div>` + btn('Simpan Preset Watermark', 'savePreset', 'w-full px-gutter-md py-gutter-xs rounded-full bg-secondary-container text-on-secondary-container text-label-md') + btn('Ekspor', 'run', PRIMARY, 'one', S.busy) + (S.busy ? bar() + jobControls() : ''))}`);
  },

  yt() {
    const y = S.yt;
    const tab = (v, t) => btn(t, 'ytmode', `relative z-10 px-gutter-sm py-gutter-xs rounded-full text-label-md ${y.mode === v ? 'text-on-primary' : 'text-on-surface-variant hover:text-on-surface'}`, v, y.busy);
    const mainCard = card(`${h2('Unduh Video / Audio dari YouTube')}
      ${field('Tautan (URL) YouTube', 'yt.url', 'text', 'text-mono-sm', 'placeholder="https://www.youtube.com/watch?v=..."')}
      <div class="flex flex-col gap-gutter-xs"><span class="text-label-md text-on-surface">Format Unduhan</span><div class="relative grid grid-cols-2 gap-gutter-xs p-1 rounded-full bg-surface-container-low/80 border border-white/60"><div id="yt-pill" class="fx-seg-pill" style="left:4px"></div>${tab('mp4', 'Video (MP4)')}${tab('mp3', 'Audio (MP3)')}</div></div>
      ${y.busy || y.pct > 0 ? `<div class="flex flex-col gap-gutter-xs"><div class="flex items-center justify-between"><span class="text-label-md text-on-surface">${esc(y.status || 'Menyiapkan...')}</span><span class="text-mono-sm text-primary tabular-nums">${y.pct}%</span></div><div class="h-2 w-full rounded-full bg-surface-container-highest overflow-hidden"><div class="fx-bar h-full rounded-full bg-primary" style="width:${y.pct}%"></div></div></div>` : ''}
      ${y.result ? `<div class="rounded-lg p-gutter-md ${y.result.ok ? 'bg-success-container/40 text-on-success-container' : 'bg-error-container/40 text-on-error-container'} flex items-center justify-between gap-gutter-md"><span class="text-body-md">${esc(y.result.message)}</span>${y.result.ok && y.result.out_dir ? btn('Buka Folder', 'open', SOFT, y.result.out_dir) : ''}</div>` : ''}`);
    const side = `${h2('Pengaturan Unduhan')}
      <div class="${S.freshPanel === 'yt' ? 'fx-panel' : ''}">${y.mode === 'mp4' ? select('Resolusi Video', 'yt.quality', [['best', 'Kualitas Terbaik'], ['1080', '1080p (Full HD)'], ['720', '720p (HD)'], ['480', '480p (SD)'], ['360', '360p']]) : select('Kualitas Audio (Bitrate)', 'yt.audio_quality', [['320', '320 kbps (Terbaik)'], ['192', '192 kbps (Standar)'], ['128', '128 kbps (Ringan)']])}</div>
      ${folderRow('Folder Tujuan Penyimpanan', 'yt.out_dir')}
      <p class="text-body-sm text-on-surface-variant">Membutuhkan yt-dlp dan ffmpeg (otomatis dicek lewat Setup-dan-Jalankan.bat).</p>
      ${foot(btn(ms('download', 'text-title-lg') + (y.busy ? 'Mengunduh...' : `Unduh ${y.mode.toUpperCase()}`), 'ytDownload', PRIMARY, undefined, y.busy))}`;
    return head('YouTube Downloader', 'Unduh video YouTube menjadi MP4 atau ekstrak audionya langsung ke MP3.', '') + two(mainCard, side);
  },

  history() {
    const th = (t, c = 'px-gutter-md') => `<th class="py-gutter-sm ${c} text-label-md">${t}</th>`, td = (v, c) => `<td class="py-gutter-md px-gutter-md ${c}">${v}</td>`;
    return head('Riwayat Pemrosesan', 'Catatan lengkap seluruh tugas konversi, kompresi, pengubahan ukuran, dan tanda air.', btn(ms('delete_sweep', 'text-title-lg') + 'Hapus Riwayat', 'askClear', DANGER.replace('text-label-md', 'text-label-lg') + ' inline-flex items-center gap-gutter-xs !py-gutter-sm', undefined, !S.history.length))
      + card(S.history.length ? `<div class="overflow-x-auto"><table class="w-full text-left border-collapse"><thead><tr class="border-b border-outline-variant/50 text-on-surface-variant">${th('Tanggal &amp; Waktu', 'pr-gutter-md')}${['Jenis Operasi', 'Dimasukkan', 'Berhasil', 'Gagal', 'Folder Keluaran', 'Status'].map(t => th(t)).join('')}${th('Tindakan', 'pl-gutter-md text-right')}</tr></thead><tbody class="divide-y divide-outline-variant/30">${S.history.map((e, n) => `<tr><td class="py-gutter-md pr-gutter-md text-mono-sm text-on-surface-variant">${when(e.time)}</td>${td(esc(e.label), 'text-title-md')}${td(e.total, 'text-mono-md')}${td(e.ok, 'text-mono-md text-success')}${td(e.failed, 'text-mono-md ' + (e.failed ? 'text-error' : 'text-on-surface-variant'))}${td(esc(e.out_dir), 'text-mono-sm text-on-surface-variant break-all')}${td(outcome(e), '')}<td class="py-gutter-md pl-gutter-md text-right"><div class="inline-flex items-center gap-gutter-xs">${btn('Lihat Detail', 'detail', SOFT, n)}${btn('Buka Folder', 'open', 'px-gutter-sm py-gutter-xs rounded-full bg-primary/10 text-primary text-label-sm', e.out_dir)}</div></td></tr>`).join('')}</tbody></table></div>` : '<p class="text-body-md text-on-surface-variant">Belum ada riwayat.</p>', 'p-gutter-lg');
  },

  settings() {
    const perf = (v, t) => `<label class="flex items-center gap-gutter-sm p-gutter-sm rounded-lg cursor-pointer ${S.settings.perf === v ? 'bg-primary/10 border border-primary/40' : 'bg-surface-container-low/80'}"><input type="radio" name="pm" data-b="settings.perf" value="${v}" ${S.settings.perf === v ? 'checked' : ''} class="text-primary focus:ring-primary"><span class="text-label-md">${t}</span></label>`;
    return `<div class="max-w-4xl flex flex-col gap-gutter-lg">` + head('Pengaturan Aplikasi', 'Atur direktori default, keamanan berkas, performa pemrosesan, dan preferensi riwayat Framix.')
      + card(h2('Umum') + `<div class="grid grid-cols-2 gap-gutter-md">${folderRow('Direktori Keluaran Default', 'settings.out_dir')}${field('Pola Nama Berkas Default', 'settings.pattern')}${select('Perilaku Saat Aplikasi Dimulai', 'settings.start', [['dash', 'Buka Dasbor'], ['last', 'Lanjutkan Halaman Terakhir'], ['convert', 'Mulai di Konverter']])}${check('Tampilkan Notifikasi Selesai (ikon taskbar)', 'settings.notify')}</div>`)
      + card(h2('Keamanan Berkas') + check('Jangan pernah menimpa berkas asli (selalu aktif)', 'settings.protect_source').replace('data-b=', 'disabled data-b=') + check('Ubah nama berkas keluaran otomatis jika terjadi konflik', 'settings.auto_rename') + check('Minta konfirmasi sebelum menimpa berkas yang sudah ada', 'settings.confirm_overwrite') + check('Pertahankan metadata EXIF dan profil warna ICC (JPG/PNG)', 'settings.keep_meta'))
      + card(h2('Performa') + `<div class="grid grid-cols-3 gap-gutter-sm">${perf('auto', 'Mode Otomatis')}${perf('fast', 'Mode Cepat (Multi-Core)')}${perf('low', 'Mode Hemat RAM')}</div><label class="flex items-center justify-between gap-gutter-md"><span class="text-body-md">Jumlah Maksimum Tugas Bersamaan</span><input type="number" min="1" max="16" data-b="settings.max_jobs" value="${S.settings.max_jobs}" class="w-24 ${INPUT} text-mono-md"></label>`)
      + card(h2('Riwayat') + check('Aktifkan pencatatan riwayat pemrosesan', 'settings.history_on') + `<div class="flex flex-wrap items-end justify-between gap-gutter-md">${select('Simpan riwayat selama', 'settings.history_days', [['30', '30 Hari'], ['90', '90 Hari'], ['0', 'Selamanya']])}${btn('Hapus Semua Riwayat', 'askClear', DANGER)}</div>`)
      + card(h2('Pembaruan GitHub') + `<p class="text-body-sm text-on-surface-variant">Masukkan nama repository GitHub (format: <span class="text-mono-sm">username/repo</span>) untuk mengecek versi terbaru dari GitHub Releases secara otomatis.</p><div class="flex flex-wrap items-end gap-gutter-sm"><div class="flex-1 min-w-[14rem]">${field('Repository GitHub', 'settings.github_repo', 'text', 'text-mono-sm', 'placeholder="rafa/framix"')}</div>${btn(ms('system_update', 'text-title-md') + 'Cek Update Sekarang', 'checkUpdate', OUTLINE)}</div>`)
      + card(`<div class="flex flex-col gap-gutter-xs">${h2('Tentang Framix')}<p class="text-body-sm text-on-surface-variant">Framix Desktop Image Processing Suite untuk Windows 10/11 • Oleh <strong>Rafa</strong>.</p></div><span class="px-gutter-md py-gutter-xs rounded-full bg-surface-container-low text-mono-md">Versi ${S.version}</span>`, 'p-gutter-lg flex flex-wrap items-center justify-between gap-gutter-md') + '</div>';
  },
};
const outcome = e => e.failed && e.ok ? badge('Sebagian Gagal', 'warn') : e.failed ? badge('Gagal', 'err') : e.cancelled ? badge('Dibatalkan', 'idle') : badge('Selesai', 'ok');

// ---------- kerangka ----------
let lastPage = '', prevSeg = { wm: 'text', yt: 'mp4' };
function syncSeg(id, cur, opts, key) {
  const pill = $(id); if (!pill) return;
  const from = opts.indexOf(prevSeg[key] ?? cur), to = opts.indexOf(cur);
  prevSeg[key] = cur;
  const pos = i => `translateX(${i * 100}%)`;
  if (from >= 0 && from !== to) {
    pill.style.transition = 'none';
    pill.style.transform = pos(from);
    void pill.offsetWidth;
    pill.style.transition = '';
    requestAnimationFrame(() => { pill.style.transform = pos(to); });
  } else {
    pill.style.transition = 'none';
    pill.style.transform = pos(to);
    void pill.offsetWidth;
    pill.style.transition = '';
  }
}
function render() {
  const side = $('#side');
  if (!side.dataset.ready) {
    side.dataset.ready = '1';
    side.classList.add('fx-glass');
    $('#top').classList.add('fx-glass');
    const nav = PAGES.map(([id, icon, t]) => btn(ms(icon, 'text-title-lg', S.page === id) + `<span class="text-label-lg">${t}</span>`, 'go', 'relative z-10 flex items-center gap-gutter-sm px-gutter-md py-gutter-sm rounded-full text-left text-on-surface-variant hover:text-on-surface', id)).join('');
    side.innerHTML = `<div class="flex flex-col gap-gutter-lg">${btn(`<img src="logo.png" alt="" class="w-9 h-9 rounded-md object-contain shrink-0"><div class="flex flex-col"><span class="brand text-title-lg leading-none">Framix</span><span class="text-label-sm text-on-surface-variant">Studio Gambar Desktop</span></div>`, 'go', 'flex items-center gap-gutter-sm px-gutter-sm py-gutter-xs rounded-lg text-left', 'dash')}<nav id="sidenav" class="relative flex flex-col gap-gutter-xs" aria-label="Navigasi Utama"><div id="nav-pill" class="fx-nav-pill" style="top:0;height:0;opacity:0"></div>${nav}</nav></div>
      <div id="side-status" class="rounded-lg bg-white/55 backdrop-blur-md border border-white/70 p-gutter-md flex flex-col gap-gutter-xs"></div>`;
  }
  const activeBtn = $(`#sidenav [data-v="${S.page}"]`), navPill = $('#nav-pill');
  for (const b of document.querySelectorAll('#sidenav [data-a="go"]')) {
    const on = b.dataset.v === S.page;
    b.classList.toggle('text-on-primary', on);
    b.classList.toggle('text-on-surface-variant', !on);
    b.classList.toggle('hover:text-on-surface', !on);
    const ic = b.querySelector('i.ms');
    if (ic) ic.style.fontVariationSettings = on ? "'FILL' 1" : '';
  }
  if (activeBtn && navPill) {
    navPill.style.opacity = '1';
    navPill.style.top = activeBtn.offsetTop + 'px';
    navPill.style.height = activeBtn.offsetHeight + 'px';
  }
  $('#side-status').innerHTML = `<div class="flex items-center justify-between"><span class="text-label-md">${S.busy ? 'Sedang Memproses' : 'Mesin Lokal Aktif'}</span><span class="w-2 h-2 rounded-full ${S.busy ? 'bg-primary' : 'bg-success'}"></span></div><p class="text-body-sm text-on-surface-variant">Windows • v${S.version}</p>`;
  const page = PAGES.find(p => p[0] === S.page), round = 'relative inline-flex items-center justify-center w-10 h-10 rounded-full bg-white/60 hover:bg-white/85 border border-white/70 backdrop-blur-md';
  $('#top').innerHTML = `<div class="flex items-center gap-gutter-sm">${S.page === 'dash' ? '' : btn(ms('arrow_back', 'text-body-md') + 'Kembali ke Dasbor', 'go', 'inline-flex items-center gap-gutter-xs px-gutter-md py-gutter-xs rounded-full bg-white/60 hover:bg-white/85 border border-white/70 text-label-md', 'dash')}<span class="inline-flex items-center gap-gutter-xs px-gutter-md py-gutter-xs rounded-full bg-primary/10 text-primary text-label-md">${ms(page[1], 'text-body-md')}Halaman Aktif: ${page[2]}</span></div><div class="flex items-center gap-gutter-sm">${btn(ms('notifications', 'text-title-lg') + (S.unread.length ? `<span class="absolute -top-1 -right-1 inline-flex items-center justify-center min-w-5 h-5 px-1 rounded-full bg-primary text-on-primary text-label-sm">${S.unread.length}</span>` : ''), 'notif', round)}${btn(ms('settings', 'text-title-lg'), 'go', round, 'settings')}</div>`;
  const switched = S.page !== lastPage;
  lastPage = S.page;
  const main = $('#main');
  main.className = 'flex flex-col gap-gutter-lg';
  main.innerHTML = view[S.page]();
  syncSeg('#wm-pill', S.wm.kind, ['text', 'logo'], 'wm');
  syncSeg('#yt-pill', S.yt.mode, ['mp4', 'mp3'], 'yt');
  S.freshResult = '';
  S.freshPanel = '';
  if (switched) { void main.offsetWidth; main.classList.add('fx-page'); }
}

// ---------- dialog ----------
let onOk;
function dialog(title, body, ok, fn, danger) {
  onOk = fn;
  $('#dlg').innerHTML = `<div class="flex flex-col gap-gutter-md">${h2(title)}<div class="text-body-md text-on-surface-variant max-h-80 overflow-auto break-words">${body}</div><div class="flex justify-end gap-gutter-sm">${btn(fn ? 'Tidak Jadi' : 'Tutup', 'close', SOFT)}${fn ? btn(ok, 'ok', danger ? 'px-gutter-md py-gutter-xs rounded-full bg-error text-on-error text-label-md' : 'px-gutter-md py-gutter-xs rounded-full bg-primary text-on-primary text-label-md') : ''}</div></div>`;
  $('#dlg').showModal();
}

// ---------- aksi ----------
async function addPaths(paths) {
  if (!paths?.length || !queue()) return;
  const page = S.page, q = S.q[page];
  toast('Membaca berkas…');
  const items = await guard(call('add', { paths, include_media: page === 'convert' }));
  if (!items) return;
  const accepted = page === 'convert' ? items : items.filter(i => (i.kind || 'image') === 'image');
  if (accepted.length < items.length) toast('Berkas video/audio hanya bisa ditambahkan di halaman Konverter', true);
  const have = new Set(q.items.map(i => i.path));
  const fresh = accepted.filter(i => !have.has(i.path));
  if (page === 'edit' && fresh.length) { q.sel = q.items.length; resetEdit(); }
  q.items.push(...fresh.map(i => ({ ...i, checked: !i.error })));
  if (page === 'convert') {
    const first = good(q.items)[0];
    if (first && !canConvert(first.kind || 'image', S.convert.format)) {
      S.convert.format = first.kind === 'video' ? 'mp4' : first.kind === 'audio' ? 'mp3' : 'webp';
    }
  }
  if (q.items[q.sel]?.error) q.sel = Math.max(0, q.items.findIndex(i => !i.error));
  render(); preview(0);
}
async function run(which, force) {
  const kind = S.page, q = queue();
  let items = which === 'one' ? [current()].filter(Boolean) : which === 'all' ? q.items : q.items.filter(i => i.checked);
  if (force !== undefined) items = [q.items[force]];
  items = good(items);
  if (!items.length) return toast('Tambahkan atau pilih berkas terlebih dahulu', true);
  if (kind === 'convert') {
    const bad = items.find(i => !canConvert(i.kind || 'image', S.convert.format));
    if (bad) return toast(`${bad.name}: jenis berkas (${bad.kind || 'image'}) tidak bisa dikonversi ke ${S.convert.format.toUpperCase()}`, true);
  }
  if (kind === 'edit' && S.ed.crop) act.applyCrop();
  const paths = items.map(i => i.path), s = spec(kind), st = S.settings;
  if (force !== undefined) s.skip_larger = false;
  const label = { convert: `Konversi ke ${s.format.toUpperCase()}`, compress: 'Kompresi Gambar', resize: s.resize?.pct ? `Ubah Ukuran ${s.resize.pct}%` : `Ubah Ukuran ${s.resize?.w}×${s.resize?.h}`, edit: 'Edit Gambar', watermark: 'Tanda Air' }[kind];
  const start = async () => {
    S.busy = { kind, paths }; S.paused = false;
    items.forEach(i => Object.assign(i, { status: 'queued', msg: '', after: 0 })); render();
    try { await call('run', { kind, label, paths, spec: s }); } catch (e) { S.busy = null; items.forEach(i => i.status = ''); toast(e, true); render(); }
  };
  if (!st.auto_rename) {
    const n = await guard(call('conflicts', { paths, spec: s, op: { convert: 'konversi', compress: 'kompres', resize: 'ukuran', edit: 'edit', watermark: 'tandaair' }[kind] }));
    if (n === null) return;
    s.overwrite = true;
    if (n && st.confirm_overwrite) return dialog('Timpa berkas yang ada?', `${n} berkas dengan nama sama sudah ada di folder tujuan dan akan diganti.`, 'Timpa Berkas', start, true);
  }
  start();
}
const editStep = fn => { S.ed.undo.push(JSON.stringify(S.edit)); S.ed.redo = []; fn(); render(); preview(); };
function resetEdit() { S.edit = newEdit(); Object.assign(S.ed, { undo: [], redo: [], crop: false, zoom: 100 }); }
let saveTimer;
const persist = () => { clearTimeout(saveTimer); saveTimer = setTimeout(async () => { const s = S.settings; s.max_jobs = Math.min(Math.max(parseInt(s.max_jobs) || 1, 1), 16); s.history_days = +s.history_days; const r = await guard(call('save_settings', { settings: s })); if (r) S.history = r.history; }, 300); };
function go(p) { S.page = p; if (S.settings.last_page !== p && p !== 'settings') { S.settings.last_page = p; persist(); } render(); window.scrollTo(0, 0); preview(0); }

const act = {
  go, pick: v => { queue().sel = +v; if (S.page === 'edit') resetEdit(); render(); preview(0); },
  add: async () => addPaths(await guard(call(S.page === 'convert' ? 'pick_convert_files' : 'pick_files'))),
  addFolder: async () => { const d = await guard(call('pick_folder')); if (d) addPaths([d]); },
  folder: async b => { const d = await guard(call('pick_folder')); if (d) { set(b, d); if (b.startsWith('settings')) persist(); render(); } },
  logo: async () => { const f = await guard(call('pick_image')); if (f) { S.wm.logo = f; render(); preview(0); } },
  resetLogo: () => { S.wm.logo = ''; render(); preview(0); },
  removeSel: () => { const q = queue(); q.items = q.items.filter(i => !i.checked); q.sel = 0; render(); },
  removeAll: () => { Object.assign(queue(), newQueue()); delete S.results[S.page]; delete S.pv[S.page]; if (S.page === 'edit') resetEdit(); render(); },
  removeFailed: () => { const q = queue(); q.items = q.items.filter(i => !i.error && i.status !== 'failed'); q.sel = 0; render(); },
  format: v => {
    const valid = good(queue().items);
    if (valid.some(i => !canConvert(i.kind || 'image', v))) return toast(`Format ${v.toUpperCase()} tidak kompatibel dengan berkas di antrean`, true);
    S.convert.format = v; render();
  },
  ytmode: v => { S.yt.mode = v; S.yt.result = null; S.freshPanel = 'yt'; render(); },
  ytDownload: async () => {
    const y = S.yt;
    if (!y.url.trim()) return toast('Masukkan tautan YouTube terlebih dahulu', true);
    if (!y.out_dir.trim()) return toast('Pilih folder tujuan terlebih dahulu', true);
    y.busy = true; y.pct = 0; y.status = 'Memulai unduhan...'; y.result = null; render();
    const q = y.mode === 'mp3' ? y.audio_quality : y.quality;
    try { await call('yt_download', { url: y.url, mode: y.mode, quality: q, out_dir: y.out_dir }); }
    catch (e) { y.busy = false; toast(e, true); render(); }
  },
  run: v => run(v), force: v => run('one', +v),
  pause: () => { call('pause'); S.paused = true; render(); }, resume: () => { call('resume'); S.paused = false; render(); },
  cancel: () => { call('cancel'); S.paused = false; render(); },
  resetCompress: () => { Object.assign(S.compress, { format: 'same', quality: 78, mode: 'lossy', keep_meta: false }); render(); preview(0); },
  resetResize: () => { Object.assign(S.resize, { w: 1920, h: 1080, pct: 0, mode: 'fit', lock: true }); render(); preview(0); },
  preset: v => { const [w, h] = v.split('×').map(Number); Object.assign(S.resize, { w, h, pct: 0 }); render(); preview(0); },
  custom: () => { S.resize.pct = 0; render(); $('[data-b="resize.w"]').focus(); },
  op: v => editStep(() => S.edit.ops.push(v) && (S.edit.crop = null)),
  crop: () => { S.ed.crop = !S.ed.crop; S.ed.zoom = 100; S.ed.ratio = 0; S.ed.draft = [.1, .1, .8, .8]; S.pv.edit = null; render(); preview(0); },
  ratio: v => { S.ed.ratio = +v; S.ed.draft = startBox(); render(); },
  applyCrop: () => { if (!S.ed.crop || !pvFor()) return; const d = [...S.ed.draft]; S.ed.crop = false; S.pv.edit = null; editStep(() => S.edit.crop = d); },
  undo: () => { S.ed.redo.push(JSON.stringify(S.edit)); S.edit = JSON.parse(S.ed.undo.pop()); render(); preview(0); },
  redo: () => { S.ed.undo.push(JSON.stringify(S.edit)); S.edit = JSON.parse(S.ed.redo.pop()); render(); preview(0); },
  resetEdit: () => editStep(() => { S.edit = newEdit(); S.ed.crop = false; }),
  zoom: v => { S.ed.zoom = +v ? Math.min(Math.max(S.ed.zoom + +v, 25), 400) : 100; render(); },
  wmkind: v => { S.wm.kind = v; S.freshPanel = 'wm'; render(); preview(0); }, pos: v => { S.wm.pos = v; render(); preview(0); }, wmcolor: v => { S.wm.color = v; render(); preview(0); },
  refresh: () => preview(0),
  savePreset: () => { S.settings.wm_preset = { ...S.wm }; persist(); toast('Preset tanda air disimpan'); },
  open: v => guard(call('open', { path: v })), reveal: v => guard(call('reveal', { path: v })),
  detail: n => { const e = S.history[+n]; if (e) dialog(esc(e.label), `<p>${when(e.time)}</p><p>${e.total} dimasukkan, ${e.ok} berhasil, ${e.failed} gagal, ${e.cancelled} dibatalkan, ${e.skipped} dilewati</p><p>${bytes(e.before)} → ${bytes(e.after)}</p><p class="text-mono-sm">${esc(e.out_dir)}</p>${e.errors.map(x => `<p class="text-error">${esc(x)}</p>`).join('')}`); },
  notif: () => { dialog('Notifikasi', S.unread.length ? S.unread.map(x => `<p>${esc(x)}</p>`).join('') : '<p>Tidak ada notifikasi baru.</p>'); S.unread = []; render(); },
  askClear: () => dialog('Hapus semua riwayat?', 'Catatan tugas akan dihapus. Berkas hasil tidak ikut terhapus.', 'Hapus Riwayat', async () => { const r = await guard(call('clear_history')); if (r) { S.history = r.history; render(); } }, true),
  checkUpdate: () => checkForUpdate(true),
  close: () => $('#dlg').close(), ok: () => { $('#dlg').close(); onOk(); },
};

// ---------- event ----------
document.addEventListener('click', e => {
  if (e.target.id === 'wmimg' && S.wm.pos === 'custom') { const r = e.target.getBoundingClientRect(); S.wm.x = (e.clientX - r.left) / r.width; S.wm.y = (e.clientY - r.top) / r.height; return preview(0); }
  if (e.target.matches('input,select')) return;
  const el = e.target.closest('[data-a]');
  if (el && !el.disabled) act[el.dataset.a](el.dataset.v);
});
document.addEventListener('input', e => {
  const t = e.target, b = t.dataset.b;
  if (t.type === 'range') document.querySelector(`[data-out="${b}"]`).textContent = FMT[t.dataset.fmt](t.value);
  else if (b && t.type !== 'checkbox' && t.type !== 'radio') { set(b, t.value); preview(500); }
});
document.addEventListener('change', e => {
  const t = e.target, d = t.dataset;
  if (d.check !== undefined) { queue().items[+d.check].checked = t.checked; return; }
  if (!d.b) return;
  const v = t.type === 'checkbox' ? t.checked : t.type === 'range' ? +t.value : t.value;
  if (d.b.startsWith('edit.')) {
    if (d.b === 'edit.remove_bg' && v && (S.ed.format === 'jpg' || (S.ed.format === 'same' && current()?.format === 'JPEG'))) {
      S.ed.format = 'png';
      toast('Format ekspor diubah ke PNG agar transparansi tersimpan');
    }
    editStep(() => set(d.b, v));
  }
  else {
    set(d.b, v);
    if (d.b.startsWith('settings.')) { persist(); if (d.b === 'settings.out_dir') applyDefaults(); }
    if (t.type !== 'text' && t.type !== 'number') render();
    preview();
  }
});
// potong: geser kotak atau tarik sudut
let drag = null;
document.addEventListener('pointerdown', e => {
  const h = e.target.dataset.h, img = $('#canvas');
  if (!h || !img || !S.ed.crop || e.button !== 0) return;
  e.preventDefault();
  drag = { h, x: e.clientX, y: e.clientY, box: [...S.ed.draft] };
});
document.addEventListener('pointermove', e => {
  const img = $('#canvas');
  if (!drag || !img) return;
  if (!(e.buttons & 1)) return void (drag = null);
  const r = img.getBoundingClientRect(), cl = (v, a, b) => Math.min(Math.max(v, a), b), MIN = .03;
  const dx = (e.clientX - drag.x) / r.width, dy = (e.clientY - drag.y) / r.height;
  let [x, y, w, h] = drag.box;
  if (drag.h === 'move') { x = cl(x + dx, 0, 1 - w); y = cl(y + dy, 0, 1 - h); }
  else {
    const west = drag.h.includes('w'), north = drag.h.includes('n');
    const ax = west ? x + w : x, ay = north ? y + h : y; // sudut seberang diam
    const mw = west ? ax : 1 - ax, mh = north ? ay : 1 - ay;
    w = cl(w + (west ? -dx : dx), MIN, mw); h = cl(h + (north ? -dy : dy), MIN, mh);
    const k = normRatio();
    if (k) { h = w / k; if (h > mh) { h = mh; w = h * k; } }
    x = west ? ax - w : ax; y = north ? ay - h : ay;
  }
  S.ed.draft = [x, y, w, h];
  for (const id of ['#rect', '#handles']) Object.assign($(id).style, { left: pct100(x), top: pct100(y), width: pct100(w), height: pct100(h) });
});
for (const ev of ['pointerup', 'pointercancel']) document.addEventListener(ev, () => drag = null);
document.addEventListener('keydown', e => {
  if (S.page !== 'edit' || !S.ed.crop || $('#dlg').open) return;
  if (e.key === 'Enter' && !e.target.matches('button,input,select')) act.applyCrop();
  if (e.key === 'Escape') act.crop();
});

window.__event = (name, data) => {
  if (name === 'drop') return queue() ? addPaths(data) : toast('Buka salah satu alat gambar, lalu seret berkasnya');
  if (name === 'yt_progress') { S.yt.pct = data.pct; S.yt.status = data.status; if (S.page === 'yt') render(); return; }
  if (name === 'yt_done') {
    S.yt.busy = false; S.yt.pct = data.ok ? 100 : 0; S.yt.status = ''; S.yt.result = data;
    toast(data.message, !data.ok);
    if (S.page === 'yt') render();
    return;
  }
  if (name === 'item') {
    const it = S.q[data.kind].items.find(i => i.path === data.path);
    if (it) Object.assign(it, { status: data.status, pct: data.pct, msg: data.error, after: data.after || it.after, out: data.out });
  }
  if (name === 'done') {
    const e = data.entry; S.busy = null; S.paused = false; S.results[data.kind] = e; S.freshResult = data.kind;
    if (S.settings.history_on) S.history.unshift(e);
    const msg = `${e.label}: ${e.ok} berhasil, ${e.failed} gagal${e.cancelled ? `, ${e.cancelled} dibatalkan` : ''}${e.skipped ? `, ${e.skipped} dilewati` : ''}`;
    S.unread.unshift(msg); toast(msg, e.failed > 0);
    if (S.settings.notify) call('attention').catch(() => {});
  }
  if (S.page === data.kind || name === 'done') render();
};

async function checkForUpdate(manual) {
  const repo = (S.settings?.github_repo || '').trim();
  if (!repo) { if (manual) toast('Isi Repository GitHub terlebih dahulu', true); return; }
  if (manual) toast('Mengecek pembaruan dari GitHub…');
  const r = manual ? await guard(call('check_update', { repo })) : await call('check_update', { repo }).catch(() => null);
  if (!r) return;
  if (!r.has_update) { if (manual) toast(`Framix sudah versi terbaru (v${r.current})`); return; }
  const dlUrl = r.exe_url || r.release_url;
  const notes = r.notes ? `<p class="mt-2 text-body-sm whitespace-pre-wrap">${esc(r.notes.slice(0, 400))}</p>` : '';
  dialog(`Pembaruan Tersedia (${esc(r.latest)})`, `<p>Versi saat ini: <b>v${esc(r.current)}</b> → Versi terbaru: <b>${esc(r.latest)}</b></p>${notes}`, r.exe_url ? 'Unduh & Pasang Update' : 'Buka Halaman Rilis', async () => {
    if (r.exe_url) { toast('Mengunduh installer pembaruan…'); await guard(call('install_update', { url: dlUrl })); }
    else if (r.release_url) { await guard(call('open', { path: r.release_url })); }
  });
}
function applyDefaults() { const o = S.settings.out_dir; S.convert.out_dir = o; S.compress.out_dir = o; S.resize.out_dir = o; S.ed.out_dir = o; S.wmo.out_dir = o; S.yt.out_dir = o; }
(async () => {
  const r = await call('init');
  Object.assign(S, { settings: r.settings, history: r.history, version: r.version });
  applyDefaults(); S.convert.keep_meta = S.resize.keep_meta = r.settings.keep_meta;
  if (r.settings.wm_preset) Object.assign(S.wm, r.settings.wm_preset);
  S.page = r.settings.start === 'last' ? r.settings.last_page : r.settings.start;
  if (!view[S.page]) S.page = 'dash';
  render();
  checkForUpdate(false);
})();
