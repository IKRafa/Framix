package com.rafa.framix;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.DownloadManager;
import android.content.ClipData;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.media.MediaCodec;
import android.media.MediaCodecInfo;
import android.media.MediaExtractor;
import android.media.MediaFormat;
import android.media.MediaMuxer;
import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class MainActivity extends Activity {
    private static final int REQ_FILES = 1001;
    private static final int REQ_SINGLE_IMAGE = 1002;
    private static final int REQ_FOLDER = 1003;
    private static final int REQ_PERMS = 1004;

    private WebView webView;
    private final ExecutorService executor = Executors.newCachedThreadPool();
    private long pendingPickerId = -1;
    private volatile boolean mediaPaused = false;
    private volatile boolean mediaCancelled = false;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        File dataDir = new File(getFilesDir(), "FramixData");
        if (!dataDir.exists())
            dataDir.mkdirs();
        RustBridge.init(dataDir.getAbsolutePath(), this);

        requestStoragePermissions();

        webView = new WebView(this);
        WebSettings ws = webView.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setDomStorageEnabled(true);
        ws.setAllowFileAccess(true);
        ws.setAllowFileAccessFromFileURLs(true);
        ws.setAllowUniversalAccessFromFileURLs(true);

        webView.setWebViewClient(new WebViewClient());
        webView.addJavascriptInterface(new Object() {
            @JavascriptInterface
            public void postMessage(String msg) {
                handleIpc(msg);
            }
        }, "AndroidBridge");

        setContentView(webView);
        webView.loadUrl("file:///android_asset/www/index.html");
    }

    private void requestStoragePermissions() {
        if (Build.VERSION.SDK_INT >= 33) {
            String[] perms = {
                    Manifest.permission.READ_MEDIA_IMAGES,
                    Manifest.permission.READ_MEDIA_VIDEO,
                    Manifest.permission.READ_MEDIA_AUDIO
            };
            requestPermissions(perms, REQ_PERMS);
        } else if (Build.VERSION.SDK_INT >= 23) {
            if (checkSelfPermission(Manifest.permission.READ_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
                requestPermissions(new String[] {
                        Manifest.permission.READ_EXTERNAL_STORAGE,
                        Manifest.permission.WRITE_EXTERNAL_STORAGE
                }, REQ_PERMS);
            }
        }
    }

    private void handleIpc(String msg) {
        try {
            JSONObject obj = new JSONObject(msg);
            long id = obj.getLong("id");
            String cmd = obj.optString("cmd", "");
            JSONObject args = obj.optJSONObject("args");
            if (args == null)
                args = new JSONObject();

            if ("pick_files".equals(cmd) || "pick_convert_files".equals(cmd)) {
                pendingPickerId = id;
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                if ("pick_convert_files".equals(cmd)) {
                    intent.setType("*/*");
                    intent.putExtra(Intent.EXTRA_MIME_TYPES, new String[] { "image/*", "video/*", "audio/*" });
                } else {
                    intent.setType("image/*");
                }
                startActivityForResult(intent, REQ_FILES);
                return;
            }
            if ("pick_image".equals(cmd)) {
                pendingPickerId = id;
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("image/*");
                startActivityForResult(intent, REQ_SINGLE_IMAGE);
                return;
            }
            if ("pick_folder".equals(cmd)) {
                pendingPickerId = id;
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
                startActivityForResult(intent, REQ_FOLDER);
                return;
            }
            if ("default_out_dir".equals(cmd)) {
                File dir = new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS),
                        "Framix");
                if (!isWritableDir(dir)) {
                    File ext = getExternalFilesDir("Framix");
                    if (ext != null) {
                        ext.mkdirs();
                        dir = ext;
                    }
                }
                replyJs(id, true, JSONObject.quote(dir.getAbsolutePath()));
                return;
            }
            if ("open".equals(cmd) || "reveal".equals(cmd)) {
                try {
                    Intent i = new Intent(DownloadManager.ACTION_VIEW_DOWNLOADS);
                    i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(i);
                } catch (Exception ignored) {
                }
                replyJs(id, true, "null");
                return;
            }
            if ("attention".equals(cmd)) {
                replyJs(id, true, "null");
                return;
            }
            if ("check_update".equals(cmd)) {
                String repo = args.optString("repo", "").trim();
                executor.execute(() -> checkGithubUpdateAndroid(id, repo));
                return;
            }
            if ("install_update".equals(cmd)) {
                String url = args.optString("url", "").trim();
                if (!url.isEmpty()) {
                    try {
                        Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        startActivity(i);
                    } catch (Exception ignored) {}
                }
                replyJs(id, true, "null");
                return;
            }
            if ("yt_download".equals(cmd)) {
                String ytUrl = args.optString("url", "").trim();
                String mode = args.optString("mode", "mp4");
                String quality = args.optString("quality", "best");
                String outDir = args.optString("out_dir", "").trim();
                if (ytUrl.isEmpty()) {
                    replyJs(id, false, JSONObject.quote("Masukkan tautan YouTube terlebih dahulu"));
                    return;
                }
                replyJs(id, true, "null");
                executor.execute(() -> downloadYoutubeNative(ytUrl, mode, quality, outDir));
                return;
            }
            if ("run".equals(cmd) && "convert".equals(args.optString("kind"))) {
                JSONArray pathsArr = args.optJSONArray("paths");
                if (pathsArr != null && pathsArr.length() > 0 && isMediaPath(pathsArr.optString(0, ""))) {
                    mediaPaused = false;
                    mediaCancelled = false;
                    final JSONObject runArgs = args;
                    replyJs(id, true, "null");
                    executor.execute(() -> convertMediaBatchNative(runArgs));
                    return;
                }
            }
            if ("pause".equals(cmd)) { mediaPaused = true; }
            if ("resume".equals(cmd)) { mediaPaused = false; }
            if ("cancel".equals(cmd)) { mediaCancelled = true; mediaPaused = false; }

            final JSONObject finalArgs = args;
            executor.execute(() -> {
                String raw = RustBridge.handle(cmd, finalArgs.toString());
                try {
                    JSONObject res = new JSONObject(raw);
                    boolean ok = res.optBoolean("ok", false);
                    if (ok) {
                        Object data = res.opt("data");
                        String jsonVal = (data == null) ? "null" : data.toString();
                        replyJs(id, true, jsonVal);
                    } else {
                        String err = res.optString("error", "Terjadi kesalahan");
                        replyJs(id, false, JSONObject.quote(err));
                    }
                } catch (Exception e) {
                    replyJs(id, false, JSONObject.quote(e.getMessage()));
                }
            });
        } catch (Exception e) {
            e.printStackTrace();
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        long id = pendingPickerId;
        pendingPickerId = -1;
        if (id < 0)
            return;

        if (resultCode != RESULT_OK || data == null) {
            replyJs(id, true, requestCode == REQ_FILES ? "[]" : "null");
            return;
        }

        if (requestCode == REQ_FILES) {
            executor.execute(() -> {
                JSONArray arr = new JSONArray();
                ClipData clip = data.getClipData();
                if (clip != null) {
                    for (int i = 0; i < clip.getItemCount(); i++) {
                        String p = copyUriToCache(clip.getItemAt(i).getUri());
                        if (p != null)
                            arr.put(p);
                    }
                } else if (data.getData() != null) {
                    String p = copyUriToCache(data.getData());
                    if (p != null)
                        arr.put(p);
                }
                replyJs(id, true, arr.toString());
            });
        } else if (requestCode == REQ_SINGLE_IMAGE) {
            executor.execute(() -> {
                String p = data.getData() != null ? copyUriToCache(data.getData()) : null;
                replyJs(id, true, p != null ? JSONObject.quote(p) : "null");
            });
        } else if (requestCode == REQ_FOLDER) {
            String path = resolveTreeUri(data.getData());
            replyJs(id, true, path != null ? JSONObject.quote(path) : "null");
        }
    }

    private String copyUriToCache(Uri uri) {
        try {
            String name = "file_" + System.currentTimeMillis();
            try (Cursor c = getContentResolver().query(uri, null, null, null, null)) {
                if (c != null && c.moveToFirst()) {
                    int idx = c.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                    if (idx >= 0 && c.getString(idx) != null)
                        name = c.getString(idx);
                }
            }
            File dir = new File(getCacheDir(), "picked");
            if (!dir.exists())
                dir.mkdirs();
            File dst = new File(dir, name);
            try (InputStream in = getContentResolver().openInputStream(uri);
                    FileOutputStream out = new FileOutputStream(dst)) {
                if (in == null)
                    return null;
                byte[] buf = new byte[16384];
                int n;
                while ((n = in.read(buf)) > 0)
                    out.write(buf, 0, n);
            }
            return dst.getAbsolutePath();
        } catch (Exception e) {
            return null;
        }
    }

    private String resolveTreeUri(Uri uri) {
        if (uri == null)
            return null;
        String docId = uri.getLastPathSegment();
        if (docId != null && docId.startsWith("primary:")) {
            String rel = docId.substring("primary:".length());
            File f = new File(Environment.getExternalStorageDirectory(), rel);
            return f.getAbsolutePath();
        }
        File fallback = new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS),
                "Framix");
        fallback.mkdirs();
        return fallback.getAbsolutePath();
    }

    private void replyJs(long id, boolean ok, String jsonValue) {
        String js = "window.__reply(" + id + "," + ok + "," + jsonValue + ")";
        runOnUiThread(() -> webView.evaluateJavascript(js, null));
    }

    public void onRustEvent(String name, String jsonPayload) {
        if ("item".equals(name)) {
            try {
                JSONObject obj = new JSONObject(jsonPayload);
                if ("done".equals(obj.optString("status"))) {
                    String out = obj.optString("out", "");
                    if (!out.isEmpty())
                        publishToPublicDownloads(new File(out));
                }
            } catch (Exception ignored) {
            }
        }
        String js = "window.__event(" + JSONObject.quote(name) + "," + jsonPayload + ")";
        runOnUiThread(() -> webView.evaluateJavascript(js, null));
    }

    private boolean isMediaPath(String path) {
        String p = path.toLowerCase();
        return p.endsWith(".mp4") || p.endsWith(".mkv") || p.endsWith(".webm") || p.endsWith(".mov")
            || p.endsWith(".avi") || p.endsWith(".m4v") || p.endsWith(".flv") || p.endsWith(".wmv")
            || p.endsWith(".mp3") || p.endsWith(".wav") || p.endsWith(".aac") || p.endsWith(".m4a")
            || p.endsWith(".flac") || p.endsWith(".ogg") || p.endsWith(".opus") || p.endsWith(".wma");
    }

    private void convertMediaBatchNative(JSONObject args) {
        JSONArray paths = args.optJSONArray("paths");
        JSONObject spec = args.optJSONObject("spec");
        String label = args.optString("label", "Konversi Media");
        String targetFmt = spec != null ? spec.optString("format", "mp4").toLowerCase() : "mp4";
        String outDirStr = spec != null ? spec.optString("out_dir", "") : "";
        String pattern = spec != null ? spec.optString("pattern", "{nama}_{format}") : "{nama}_{format}";

        File outDir = outDirStr.isEmpty() ? null : new File(outDirStr);
        if (outDir == null || !isWritableDir(outDir)) {
            outDir = getExternalFilesDir("Framix");
            if (outDir != null) outDir.mkdirs();
        }

        int total = paths != null ? paths.length() : 0;
        int ok = 0, failed = 0, cancelled = 0;
        long beforeTotal = 0, afterTotal = 0;
        JSONArray errors = new JSONArray();

        for (int i = 0; i < total; i++) {
            while (mediaPaused && !mediaCancelled) {
                try { Thread.sleep(100); } catch (InterruptedException ignored) { break; }
            }
            String srcPath = paths.optString(i, "");
            if (mediaCancelled) {
                cancelled++;
                emitItem("convert", srcPath, "cancelled", 0, 0, 0, null, null);
                continue;
            }
            File src = new File(srcPath);
            emitItem("convert", srcPath, "processing", 15, 0, 0, null, null);
            File outFile = null;
            try {
                long b = src.length();
                beforeTotal += b;
                String stem = src.getName();
                int dot = stem.lastIndexOf('.');
                if (dot > 0) stem = stem.substring(0, dot);

                String actualExt = targetFmt;
                if ("mp3".equals(targetFmt) || "ogg".equals(targetFmt) || "flac".equals(targetFmt)) {
                    actualExt = "m4a";
                }
                String outName = (pattern == null || pattern.trim().isEmpty() ? "{nama}_{format}" : pattern)
                    .replace("{nama}", stem).replace("{format}", actualExt).replace("{operasi}", "konversi")
                    .replaceAll("[\\\\/:*?\"<>|]", "_") + "." + actualExt;
                outFile = new File(outDir, outName);
                int idx = 1;
                while (outFile.exists()) {
                    outFile = new File(outDir, stem + "_" + actualExt + " (" + idx++ + ")." + actualExt);
                }

                if ("wav".equals(actualExt)) {
                    decodeAudioToWav(src, outFile);
                } else if ("m4a".equals(actualExt) || "aac".equals(actualExt)) {
                    extractOrTranscodeToM4a(src, outFile);
                } else {
                    remuxVideo(src, outFile, actualExt);
                }

                if (mediaCancelled) {
                    if (outFile != null) outFile.delete();
                    cancelled++;
                    emitItem("convert", srcPath, "cancelled", 0, 0, 0, null, null);
                    continue;
                }

                long a = outFile.length();
                afterTotal += a;
                ok++;
                emitItem("convert", srcPath, "done", 100, b, a, outFile.getAbsolutePath(), null);
            } catch (Exception e) {
                if (outFile != null) outFile.delete();
                if (mediaCancelled) {
                    cancelled++;
                    emitItem("convert", srcPath, "cancelled", 0, 0, 0, null, null);
                } else {
                    failed++;
                    String msg = e.getMessage() != null ? e.getMessage() : "Konversi media gagal";
                    errors.put(src.getName() + ": " + msg);
                    emitItem("convert", srcPath, "failed", 0, 0, 0, null, msg);
                }
            }
        }

        try {
            JSONObject entry = new JSONObject();
            entry.put("time", System.currentTimeMillis() / 1000L);
            entry.put("kind", "convert");
            entry.put("label", label);
            entry.put("total", total);
            entry.put("ok", ok);
            entry.put("failed", failed);
            entry.put("cancelled", cancelled);
            entry.put("skipped", 0);
            entry.put("out_dir", outDir != null ? outDir.getAbsolutePath() : "");
            entry.put("errors", errors);
            entry.put("before", beforeTotal);
            entry.put("after", afterTotal);
            JSONObject done = new JSONObject();
            done.put("kind", "convert");
            done.put("entry", entry);
            onRustEvent("done", done.toString());
        } catch (Exception ignored) {}
    }

    private void emitItem(String kind, String path, String status, int pct, long before, long after, String out, String err) {
        try {
            JSONObject o = new JSONObject();
            o.put("kind", kind);
            o.put("path", path);
            o.put("status", status);
            o.put("pct", pct);
            if (before > 0) o.put("before", before);
            if (after > 0) o.put("after", after);
            if (out != null) o.put("out", out);
            if (err != null) o.put("error", err);
            onRustEvent("item", o.toString());
        } catch (Exception ignored) {}
    }

    private void remuxVideo(File src, File dst, String ext) throws Exception {
        MediaExtractor extractor = new MediaExtractor();
        extractor.setDataSource(src.getAbsolutePath());
        int fmt = "webm".equals(ext) ? MediaMuxer.OutputFormat.MUXER_OUTPUT_WEBM : MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4;
        MediaMuxer muxer = new MediaMuxer(dst.getAbsolutePath(), fmt);
        try {
            int trackCount = extractor.getTrackCount();
            int[] dstIdx = new int[trackCount];
            int added = 0;
            for (int i = 0; i < trackCount; i++) {
                MediaFormat mf = extractor.getTrackFormat(i);
                String mime = mf.getString(MediaFormat.KEY_MIME);
                if (mime != null && (mime.startsWith("video/") || mime.startsWith("audio/"))) {
                    dstIdx[i] = muxer.addTrack(mf);
                    extractor.selectTrack(i);
                    added++;
                } else {
                    dstIdx[i] = -1;
                }
            }
            if (added == 0) throw new Exception("Tidak ada trek video/audio yang didukung.");
            muxer.start();
            ByteBuffer buf = ByteBuffer.allocate(1024 * 1024);
            MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
            while (!mediaCancelled) {
                while (mediaPaused && !mediaCancelled) {
                    try { Thread.sleep(100); } catch (InterruptedException ignored) { break; }
                }
                int track = extractor.getSampleTrackIndex();
                if (track < 0) break;
                int size = extractor.readSampleData(buf, 0);
                if (size < 0) break;
                if (dstIdx[track] >= 0) {
                    info.offset = 0;
                    info.size = size;
                    info.presentationTimeUs = extractor.getSampleTime();
                    info.flags = extractor.getSampleFlags();
                    muxer.writeSampleData(dstIdx[track], buf, info);
                }
                extractor.advance();
            }
            muxer.stop();
        } finally {
            try { muxer.release(); } catch (Exception ignored) {}
            try { extractor.release(); } catch (Exception ignored) {}
        }
    }

    private void extractOrTranscodeToM4a(File src, File dst) throws Exception {
        MediaExtractor extractor = new MediaExtractor();
        extractor.setDataSource(src.getAbsolutePath());
        int audioTrack = -1;
        MediaFormat inFmt = null;
        for (int i = 0; i < extractor.getTrackCount(); i++) {
            MediaFormat mf = extractor.getTrackFormat(i);
            String mime = mf.getString(MediaFormat.KEY_MIME);
            if (mime != null && mime.startsWith("audio/")) {
                audioTrack = i;
                inFmt = mf;
                break;
            }
        }
        if (audioTrack < 0 || inFmt == null) {
            extractor.release();
            throw new Exception("Berkas tidak memiliki trek audio.");
        }
        String mime = inFmt.getString(MediaFormat.KEY_MIME);
        if ("audio/mp4a-latm".equals(mime)) {
            MediaMuxer muxer = new MediaMuxer(dst.getAbsolutePath(), MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4);
            try {
                extractor.selectTrack(audioTrack);
                int outTrack = muxer.addTrack(inFmt);
                muxer.start();
                ByteBuffer buf = ByteBuffer.allocate(512 * 1024);
                MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
                while (!mediaCancelled) {
                    while (mediaPaused && !mediaCancelled) {
                        try { Thread.sleep(100); } catch (InterruptedException ignored) { break; }
                    }
                    int size = extractor.readSampleData(buf, 0);
                    if (size < 0) break;
                    info.offset = 0;
                    info.size = size;
                    info.presentationTimeUs = extractor.getSampleTime();
                    info.flags = extractor.getSampleFlags();
                    muxer.writeSampleData(outTrack, buf, info);
                    extractor.advance();
                }
                muxer.stop();
                return;
            } finally {
                try { muxer.release(); } catch (Exception ignored) {}
                try { extractor.release(); } catch (Exception ignored) {}
            }
        }
        extractor.selectTrack(audioTrack);
        int sampleRate = inFmt.containsKey(MediaFormat.KEY_SAMPLE_RATE) ? inFmt.getInteger(MediaFormat.KEY_SAMPLE_RATE) : 44100;
        int channels = inFmt.containsKey(MediaFormat.KEY_CHANNEL_COUNT) ? inFmt.getInteger(MediaFormat.KEY_CHANNEL_COUNT) : 2;
        MediaCodec decoder = MediaCodec.createDecoderByType(mime);
        decoder.configure(inFmt, null, null, 0);
        decoder.start();

        MediaFormat encFmt = MediaFormat.createAudioFormat(MediaFormat.MIMETYPE_AUDIO_AAC, sampleRate, channels);
        encFmt.setInteger(MediaFormat.KEY_AAC_PROFILE, MediaCodecInfo.CodecProfileLevel.AACObjectLC);
        encFmt.setInteger(MediaFormat.KEY_BIT_RATE, 192000);
        MediaCodec encoder = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_AUDIO_AAC);
        encoder.configure(encFmt, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE);
        encoder.start();

        MediaMuxer muxer = new MediaMuxer(dst.getAbsolutePath(), MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4);
        int outTrack = -1;
        boolean muxStarted = false;
        boolean inDone = false, decDone = false, encDone = false;
        MediaCodec.BufferInfo decInfo = new MediaCodec.BufferInfo();
        MediaCodec.BufferInfo encInfo = new MediaCodec.BufferInfo();
        try {
            while (!encDone && !mediaCancelled) {
                while (mediaPaused && !mediaCancelled) {
                    try { Thread.sleep(100); } catch (InterruptedException ignored) { break; }
                }
                if (!inDone) {
                    int idx = decoder.dequeueInputBuffer(5000);
                    if (idx >= 0) {
                        ByteBuffer ib = decoder.getInputBuffer(idx);
                        int sz = extractor.readSampleData(ib, 0);
                        if (sz < 0) {
                            decoder.queueInputBuffer(idx, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM);
                            inDone = true;
                        } else {
                            decoder.queueInputBuffer(idx, 0, sz, extractor.getSampleTime(), 0);
                            extractor.advance();
                        }
                    }
                }
                if (!decDone) {
                    int oidx = decoder.dequeueOutputBuffer(decInfo, 5000);
                    if (oidx >= 0) {
                        ByteBuffer ob = decoder.getOutputBuffer(oidx);
                        byte[] pcm = new byte[decInfo.size];
                        if (ob != null && decInfo.size > 0) ob.get(pcm);
                        boolean eos = (decInfo.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0;
                        int eidx = encoder.dequeueInputBuffer(10000);
                        if (eidx >= 0) {
                            ByteBuffer eb = encoder.getInputBuffer(eidx);
                            if (eb != null && pcm.length > 0) eb.put(pcm, 0, Math.min(pcm.length, eb.remaining()));
                            encoder.queueInputBuffer(eidx, 0, pcm.length, decInfo.presentationTimeUs, eos ? MediaCodec.BUFFER_FLAG_END_OF_STREAM : 0);
                        }
                        decoder.releaseOutputBuffer(oidx, false);
                        if (eos) decDone = true;
                    }
                }
                int eoidx = encoder.dequeueOutputBuffer(encInfo, 5000);
                if (eoidx == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                    outTrack = muxer.addTrack(encoder.getOutputFormat());
                    muxer.start();
                    muxStarted = true;
                } else if (eoidx >= 0) {
                    ByteBuffer eob = encoder.getOutputBuffer(eoidx);
                    if (muxStarted && eob != null && encInfo.size > 0 && (encInfo.flags & MediaCodec.BUFFER_FLAG_CODEC_CONFIG) == 0) {
                        eob.position(encInfo.offset);
                        eob.limit(encInfo.offset + encInfo.size);
                        muxer.writeSampleData(outTrack, eob, encInfo);
                    }
                    encoder.releaseOutputBuffer(eoidx, false);
                    if ((encInfo.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) encDone = true;
                }
            }
            if (muxStarted) muxer.stop();
        } finally {
            try { decoder.stop(); decoder.release(); } catch (Exception ignored) {}
            try { encoder.stop(); encoder.release(); } catch (Exception ignored) {}
            try { muxer.release(); } catch (Exception ignored) {}
            try { extractor.release(); } catch (Exception ignored) {}
        }
    }

    private void decodeAudioToWav(File src, File dst) throws Exception {
        MediaExtractor extractor = new MediaExtractor();
        extractor.setDataSource(src.getAbsolutePath());
        int audioTrack = -1;
        MediaFormat inFmt = null;
        for (int i = 0; i < extractor.getTrackCount(); i++) {
            MediaFormat mf = extractor.getTrackFormat(i);
            String mime = mf.getString(MediaFormat.KEY_MIME);
            if (mime != null && mime.startsWith("audio/")) {
                audioTrack = i;
                inFmt = mf;
                break;
            }
        }
        if (audioTrack < 0 || inFmt == null) {
            extractor.release();
            throw new Exception("Berkas tidak memiliki trek audio.");
        }
        extractor.selectTrack(audioTrack);
        String mime = inFmt.getString(MediaFormat.KEY_MIME);
        int sampleRate = inFmt.containsKey(MediaFormat.KEY_SAMPLE_RATE) ? inFmt.getInteger(MediaFormat.KEY_SAMPLE_RATE) : 44100;
        int channels = inFmt.containsKey(MediaFormat.KEY_CHANNEL_COUNT) ? inFmt.getInteger(MediaFormat.KEY_CHANNEL_COUNT) : 2;
        MediaCodec decoder = MediaCodec.createDecoderByType(mime);
        decoder.configure(inFmt, null, null, 0);
        decoder.start();

        try (java.io.RandomAccessFile raf = new java.io.RandomAccessFile(dst, "rw")) {
            raf.write(new byte[44]);
            long dataBytes = 0;
            boolean inDone = false, outDone = false;
            MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
            while (!outDone && !mediaCancelled) {
                while (mediaPaused && !mediaCancelled) {
                    try { Thread.sleep(100); } catch (InterruptedException ignored) { break; }
                }
                if (!inDone) {
                    int idx = decoder.dequeueInputBuffer(5000);
                    if (idx >= 0) {
                        ByteBuffer ib = decoder.getInputBuffer(idx);
                        int sz = extractor.readSampleData(ib, 0);
                        if (sz < 0) {
                            decoder.queueInputBuffer(idx, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM);
                            inDone = true;
                        } else {
                            decoder.queueInputBuffer(idx, 0, sz, extractor.getSampleTime(), 0);
                            extractor.advance();
                        }
                    }
                }
                int oidx = decoder.dequeueOutputBuffer(info, 5000);
                if (oidx >= 0) {
                    ByteBuffer ob = decoder.getOutputBuffer(oidx);
                    if (ob != null && info.size > 0) {
                        byte[] pcm = new byte[info.size];
                        ob.position(info.offset);
                        ob.get(pcm);
                        raf.write(pcm);
                        dataBytes += pcm.length;
                    }
                    decoder.releaseOutputBuffer(oidx, false);
                    if ((info.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) outDone = true;
                }
            }
            raf.seek(0);
            ByteBuffer hdr = ByteBuffer.allocate(44).order(ByteOrder.LITTLE_ENDIAN);
            hdr.put("RIFF".getBytes(StandardCharsets.US_ASCII));
            hdr.putInt((int) (36 + dataBytes));
            hdr.put("WAVE".getBytes(StandardCharsets.US_ASCII));
            hdr.put("fmt ".getBytes(StandardCharsets.US_ASCII));
            hdr.putInt(16);
            hdr.putShort((short) 1);
            hdr.putShort((short) channels);
            hdr.putInt(sampleRate);
            hdr.putInt(sampleRate * channels * 2);
            hdr.putShort((short) (channels * 2));
            hdr.putShort((short) 16);
            hdr.put("data".getBytes(StandardCharsets.US_ASCII));
            hdr.putInt((int) dataBytes);
            raf.write(hdr.array());
        } finally {
            try { decoder.stop(); decoder.release(); } catch (Exception ignored) {}
            try { extractor.release(); } catch (Exception ignored) {}
        }
    }

    private int[] parseVer(String s) {
        String clean = s == null ? "" : s.trim().replaceFirst("^[vV]", "");
        String[] parts = clean.split("[.-]");
        int[] out = new int[]{0, 0, 0};
        for (int i = 0; i < 3 && i < parts.length; i++) {
            try { out[i] = Integer.parseInt(parts[i]); } catch (Exception ignored) {}
        }
        return out;
    }

    private boolean isNewerVer(String latest, String current) {
        int[] a = parseVer(latest), b = parseVer(current);
        for (int i = 0; i < 3; i++) {
            if (a[i] != b[i]) return a[i] > b[i];
        }
        return false;
    }

    private void checkGithubUpdateAndroid(long id, String repo) {
        try {
            repo = repo.replaceAll("^/+|/+$", "");
            if (repo.isEmpty() || !repo.contains("/")) {
                replyJs(id, false, JSONObject.quote("Isi repository GitHub terlebih dahulu (contoh: rafa/framix)."));
                return;
            }
            HttpURLConnection conn = (HttpURLConnection) new URL("https://api.github.com/repos/" + repo + "/releases/latest").openConnection();
            conn.setConnectTimeout(12000);
            conn.setReadTimeout(12000);
            conn.setRequestProperty("User-Agent", "Framix-Android");
            conn.setRequestProperty("Accept", "application/vnd.github+json");
            InputStream in = conn.getResponseCode() >= 400 ? conn.getErrorStream() : conn.getInputStream();
            String text = in != null ? new String(in.readAllBytes(), StandardCharsets.UTF_8) : "{}";
            JSONObject v = new JSONObject(text);
            if (v.has("message") && !v.has("tag_name")) {
                replyJs(id, false, JSONObject.quote("GitHub: " + v.optString("message")));
                return;
            }
            String tag = v.optString("tag_name", "");
            if (tag.isEmpty()) {
                replyJs(id, false, JSONObject.quote("Belum ada rilis di repository ini."));
                return;
            }
            String current = "0.5.0";
            String exeUrl = "", apkUrl = "";
            JSONArray assets = v.optJSONArray("assets");
            if (assets != null) {
                for (int i = 0; i < assets.length(); i++) {
                    JSONObject a = assets.getJSONObject(i);
                    String n = a.optString("name", "").toLowerCase();
                    String dl = a.optString("browser_download_url", "");
                    if (n.endsWith(".exe") && exeUrl.isEmpty()) exeUrl = dl;
                    if (n.endsWith(".apk") && apkUrl.isEmpty()) apkUrl = dl;
                }
            }
            JSONObject out = new JSONObject();
            out.put("has_update", isNewerVer(tag, current));
            out.put("current", current);
            out.put("latest", tag);
            out.put("notes", v.optString("body", ""));
            out.put("release_url", v.optString("html_url", ""));
            out.put("exe_url", exeUrl);
            out.put("apk_url", apkUrl);
            replyJs(id, true, out.toString());
        } catch (Exception e) {
            replyJs(id, false, JSONObject.quote("Gagal mengecek pembaruan: " + e.getMessage()));
        }
    }

    private String extractVideoId(String url) {
        Matcher m = Pattern.compile("(?:v=|youtu\\.be/|shorts/|live/|embed/)([A-Za-z0-9_-]{11})").matcher(url);
        return m.find() ? m.group(1) : null;
    }

    private static final String YT_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 15_7_3) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";

    private String readText(InputStream in) throws Exception {
        if (in == null)
            return "";
        try (InputStream i = in; ByteArrayOutputStream bos = new ByteArrayOutputStream()) {
            byte[] buf = new byte[16384];
            int n;
            while ((n = i.read(buf)) > 0)
                bos.write(buf, 0, n);
            return bos.toString("UTF-8");
        }
    }

    private String fetchVisitorData(String vid) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL("https://www.youtube.com/watch?v=" + vid).openConnection();
        c.setConnectTimeout(15000);
        c.setReadTimeout(20000);
        c.setRequestProperty("User-Agent", YT_UA);
        c.setRequestProperty("Accept-Language", "en-US,en;q=0.9");
        Matcher m = Pattern.compile("\"visitorData\":\"([^\"]+)\"").matcher(readText(c.getInputStream()));
        return m.find() ? m.group(1).replace("\\u003d", "=") : "";
    }

    private JSONObject fetchInnertubePlayer(String vid) throws Exception {
        String visitor = fetchVisitorData(vid);

        JSONObject client = new JSONObject();
        client.put("clientName", "VISIONOS");
        client.put("clientVersion", "1.02");
        client.put("deviceMake", "Apple");
        client.put("deviceModel", "RealityDevice17,1");
        client.put("osName", "visionOS");
        client.put("osVersion", "26.5.23O471");
        client.put("userAgent", YT_UA);
        client.put("hl", "en");
        if (!visitor.isEmpty())
            client.put("visitorData", visitor);

        JSONObject body = new JSONObject();
        body.put("context", new JSONObject().put("client", client));
        body.put("videoId", vid);
        body.put("contentCheckOk", true);
        body.put("racyCheckOk", true);

        HttpURLConnection conn = (HttpURLConnection) new URL(
                "https://www.youtube.com/youtubei/v1/player?prettyPrint=false").openConnection();
        conn.setRequestMethod("POST");
        conn.setDoOutput(true);
        conn.setConnectTimeout(15000);
        conn.setReadTimeout(20000);
        conn.setRequestProperty("Content-Type", "application/json");
        conn.setRequestProperty("Origin", "https://www.youtube.com");
        conn.setRequestProperty("User-Agent", YT_UA);
        conn.setRequestProperty("X-YouTube-Client-Name", "101");
        conn.setRequestProperty("X-YouTube-Client-Version", "1.02");
        if (!visitor.isEmpty())
            conn.setRequestProperty("X-Goog-Visitor-Id", visitor);
        try (OutputStream os = conn.getOutputStream()) {
            os.write(body.toString().getBytes(StandardCharsets.UTF_8));
        }

        int code = conn.getResponseCode();
        String text = readText(code >= 400 ? conn.getErrorStream() : conn.getInputStream());
        if (code >= 400)
            throw new Exception("Player API HTTP " + code);
        return new JSONObject(text);
    }

    private void downloadYoutubeNative(String ytUrl, String mode, String quality, String outDirPath) {
        File tmpV = null, tmpA = null;
        try {
            String vid = extractVideoId(ytUrl);
            if (vid == null)
                throw new Exception("Tautan YouTube tidak valid.");

            emitYt("yt_progress", 5, "Mengambil info video...");
            JSONObject json = fetchInnertubePlayer(vid);

            JSONObject sd = json.optJSONObject("streamingData");
            if (sd == null) {
                JSONObject ps = json.optJSONObject("playabilityStatus");
                String why = ps == null ? "" : ps.optString("status") + " " + ps.optString("reason");
                throw new Exception("Stream tidak tersedia: " + why);
            }
            JSONArray formats = sd.optJSONArray("adaptiveFormats");
            if (formats == null)
                throw new Exception("adaptiveFormats kosong.");

            boolean audioOnly = "mp3".equals(mode);
            JSONObject audio = pickAudio(formats);
            if (audio == null)
                throw new Exception("Stream audio tidak ditemukan.");

            int target = "1080".equals(quality) ? 1080
                    : "720".equals(quality) ? 720
                            : "480".equals(quality) ? 480 : "360".equals(quality) ? 360 : 2160;
            JSONObject video = audioOnly ? null : pickVideo(formats, target);
            if (!audioOnly && video == null)
                throw new Exception("Stream video MP4 tidak ditemukan.");

            JSONObject details = json.optJSONObject("videoDetails");
            String title = details != null ? details.optString("title", vid) : vid;
            title = title.replaceAll("[\\\\/:*?\"<>|\\n\\r]", "_").trim();
            if (title.length() > 60)
                title = title.substring(0, 60).trim();
            if (title.isEmpty())
                title = "Framix_" + vid;

            File dir = outDirPath.isEmpty() ? null : new File(outDirPath);
            if (dir == null || !isWritableDir(dir)) {
                dir = getExternalFilesDir("Framix");
                if (dir != null)
                    dir.mkdirs();
            }
            File outFile = new File(dir, title + (audioOnly ? ".m4a" : ".mp4"));

            if (audioOnly) {
                downloadStream(audio, outFile, 10, 98);
            } else {
                tmpV = new File(getCacheDir(), vid + ".video.tmp");
                tmpA = new File(getCacheDir(), vid + ".audio.tmp");
                downloadStream(video, tmpV, 10, 80);
                downloadStream(audio, tmpA, 80, 92);
                emitYt("yt_progress", 94, "Menggabungkan video dan audio...");
                muxMp4(tmpV, tmpA, outFile);
            }

            publishToPublicDownloads(outFile);
            JSONObject done = new JSONObject();
            done.put("ok", true);
            done.put("message", "Berhasil diunduh (" + outFile.getName() + ")");
            done.put("out_dir", outFile.getParent());
            onRustEvent("yt_done", done.toString());
        } catch (Exception e) {
            try {
                JSONObject err = new JSONObject();
                err.put("ok", false);
                err.put("message", e.getMessage() != null ? e.getMessage() : e.toString());
                onRustEvent("yt_done", err.toString());
            } catch (Exception ignored) {
            }
        } finally {
            if (tmpV != null)
                tmpV.delete();
            if (tmpA != null)
                tmpA.delete();
        }
    }

    private JSONObject pickAudio(JSONArray formats) throws Exception {
        JSONObject best = null;
        for (int i = 0; i < formats.length(); i++) {
            JSONObject f = formats.getJSONObject(i);
            if (!f.optString("mimeType").startsWith("audio/mp4") || f.optString("url").isEmpty())
                continue;
            JSONObject track = f.optJSONObject("audioTrack");
            if (track != null && !track.optBoolean("audioIsDefault"))
                continue; // lewati dubbing
            if (f.optBoolean("isDrc"))
                continue;
            if (best == null || f.optInt("bitrate") > best.optInt("bitrate"))
                best = f;
        }
        return best;
    }

    private JSONObject pickVideo(JSONArray formats, int target) throws Exception {
        JSONObject best = null;
        int bestH = 0;
        for (int i = 0; i < formats.length(); i++) {
            JSONObject f = formats.getJSONObject(i);
            String mime = f.optString("mimeType");
            if (!mime.startsWith("video/mp4") || !mime.contains("avc1") || f.optString("url").isEmpty())
                continue;
            int h = Math.min(f.optInt("width"), f.optInt("height")); // benar juga untuk Shorts
            if (h > target)
                continue;
            if (best == null || h > bestH || (h == bestH && f.optInt("bitrate") > best.optInt("bitrate"))) {
                best = f;
                bestH = h;
            }
        }
        return best;
    }

    private void downloadStream(JSONObject format, File dst, int fromPct, int toPct) throws Exception {
        String url = format.getString("url");
        long total = format.optLong("contentLength", -1);
        long done = 0;
        final long chunk = 9 * 1024 * 1024;
        int lastPct = fromPct;
        byte[] buf = new byte[32768];

        try (FileOutputStream out = new FileOutputStream(dst)) {
            while (total < 0 || done < total) {
                HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
                c.setConnectTimeout(15000);
                c.setReadTimeout(30000);
                c.setRequestProperty("User-Agent", YT_UA);
                c.setRequestProperty("Range", "bytes=" + done + "-" + (done + chunk - 1));

                int code = c.getResponseCode();
                if (code != 206 && !(code == 200 && done == 0)) {
                    throw new Exception("Unduhan ditolak: HTTP " + code + " pada byte " + done);
                }
                String range = c.getHeaderField("Content-Range");
                if (total < 0 && range != null && !range.endsWith("*")) {
                    total = Long.parseLong(range.substring(range.lastIndexOf('/') + 1));
                }

                long before = done;
                try (InputStream in = c.getInputStream()) {
                    int n;
                    while ((n = in.read(buf)) > 0) {
                        out.write(buf, 0, n);
                        done += n;
                        if (total > 0) {
                            int pct = fromPct + (int) (done * (toPct - fromPct) / total);
                            if (pct >= lastPct + 2) {
                                lastPct = pct;
                                emitYt("yt_progress", pct, "Mengunduh... " + (done / (1024 * 1024)) + " MB");
                            }
                        }
                    }
                }
                if (done == before)
                    throw new Exception("Unduhan terhenti di byte " + done);
                if (code == 200 || (total < 0 && done - before < chunk))
                    break;
            }
        }
    }

    private void muxMp4(File video, File audio, File out) throws Exception {
        MediaExtractor[] ex = { new MediaExtractor(), new MediaExtractor() };
        File[] src = { video, audio };
        String[] prefix = { "video/", "audio/" };
        int[] track = new int[2];
        MediaMuxer muxer = null;
        try {
            muxer = new MediaMuxer(out.getAbsolutePath(), MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4);
            for (int k = 0; k < 2; k++) {
                ex[k].setDataSource(src[k].getAbsolutePath());
                track[k] = -1;
                for (int i = 0; i < ex[k].getTrackCount(); i++) {
                    MediaFormat f = ex[k].getTrackFormat(i);
                    if (f.getString(MediaFormat.KEY_MIME).startsWith(prefix[k])) {
                        ex[k].selectTrack(i);
                        track[k] = muxer.addTrack(f);
                        break;
                    }
                }
                if (track[k] < 0)
                    throw new Exception("Track " + prefix[k] + " tidak terbaca.");
            }
            muxer.start();

            ByteBuffer buf = ByteBuffer.allocate(8 * 1024 * 1024);
            MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
            while (true) {
                long tv = ex[0].getSampleTime();
                long ta = ex[1].getSampleTime();
                if (tv < 0 && ta < 0)
                    break;
                int k = (ta < 0 || (tv >= 0 && tv <= ta)) ? 0 : 1;
                int size = ex[k].readSampleData(buf, 0);
                if (size < 0)
                    break;
                int flags = (ex[k].getSampleFlags() & MediaExtractor.SAMPLE_FLAG_SYNC) != 0
                        ? MediaCodec.BUFFER_FLAG_KEY_FRAME
                        : 0;
                info.set(0, size, ex[k].getSampleTime(), flags);
                muxer.writeSampleData(track[k], buf, info);
                ex[k].advance();
            }
            muxer.stop();
        } finally {
            if (muxer != null)
                muxer.release();
            ex[0].release();
            ex[1].release();
        }
    }

    private void emitYt(String ev, int pct, String status) {
        try {
            JSONObject o = new JSONObject();
            o.put("pct", pct);
            o.put("status", status);
            onRustEvent(ev, o.toString());
        } catch (Exception ignored) {
        }
    }

    private boolean isWritableDir(File dir) {
        try {
            if (!dir.exists() && !dir.mkdirs())
                return false;
            File probe = new File(dir, ".framix_probe");
            try (FileOutputStream fos = new FileOutputStream(probe)) {
                fos.write(1);
            }
            probe.delete();
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    private void publishToPublicDownloads(File src) {
        if (!src.isFile() || Build.VERSION.SDK_INT < 29)
            return;
        String pub = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS).getAbsolutePath();
        if (src.getAbsolutePath().startsWith(pub))
            return;
        executor.execute(() -> {
            try {
                ContentValues cv = new ContentValues();
                cv.put(MediaStore.MediaColumns.DISPLAY_NAME, src.getName());
                cv.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/Framix");
                Uri uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, cv);
                if (uri == null)
                    return;
                try (InputStream in = new FileInputStream(src);
                        OutputStream out = getContentResolver().openOutputStream(uri)) {
                    if (out == null)
                        return;
                    byte[] buf = new byte[16384];
                    int n;
                    while ((n = in.read(buf)) > 0)
                        out.write(buf, 0, n);
                }
            } catch (Exception ignored) {
            }
        });
    }

    @Override
    public void onBackPressed() {
        webView.evaluateJavascript("window.__androidBack && window.__androidBack()", val -> {
            if (!"true".equals(val)) {
                super.onBackPressed();
            }
        });
    }
}
