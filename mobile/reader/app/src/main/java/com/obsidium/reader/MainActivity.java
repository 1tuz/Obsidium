package com.obsidium.reader;

import android.app.Activity;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Bundle;
import android.os.Build;
import android.view.WindowInsets;
import android.provider.OpenableColumns;
import android.util.Base64;
import java.util.Locale;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import java.io.ByteArrayInputStream;
import org.json.JSONObject;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public final class MainActivity extends Activity {
    private static final int PICK_DOCUMENT = 1;
    private static final int MAX_BYTES = 10 * 1024 * 1024;
    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private WebView web;
    private int generation;
    private boolean ready;
    private Uri pendingUri;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setBlockNetworkLoads(false);
        web.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (!"https".equals(uri.getScheme()) && !"http".equals(uri.getScheme())) return null;
                String path = uri.getPath();
                if ("https".equals(uri.getScheme()) && "appassets.androidplatform.net".equals(uri.getHost()) && path != null && path.matches("/(index\\.html|reader\\.js|reader\\.css|palettes\\.css)")) {
                    String type = path.endsWith(".html") ? "text/html" : path.endsWith(".js") ? "text/javascript" : "text/css";
                    try { return new WebResourceResponse(type, "UTF-8", getAssets().open(path.substring(1))); }
                    catch (java.io.IOException error) { return new WebResourceResponse("text/plain", "UTF-8", new ByteArrayInputStream(new byte[0])); }
                }
                return new WebResourceResponse("text/plain", "UTF-8", 403, "Forbidden", java.util.Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
            }
            @Override public void onPageFinished(WebView view, String url) {
                ready = true;
                restoreReaderSettings();
                if (pendingUri != null) {
                    Uri uri = pendingUri;
                    pendingUri = null;
                    openUri(uri);
                }
            }
            @Override public boolean shouldOverrideUrlLoading(WebView view, android.webkit.WebResourceRequest request) {
                if (!request.isForMainFrame()) return false;
                Uri uri = request.getUrl();
                if ("obsidium-reader".equals(uri.getScheme())) {
                    if ("open".equals(uri.getHost())) openPicker();
                    if ("save".equals(uri.getHost())) {
                        String key = uri.getQueryParameter("key");
                        String value = uri.getQueryParameter("value");
                        boolean validMode = "mode".equals(key) && ("system".equals(value) || "light".equals(value) || "dark".equals(value));
                        boolean validPalette = "palette".equals(key) && value != null && value.matches("[a-z0-9-]{1,80}");
                        if (validMode || validPalette) getPreferences(MODE_PRIVATE).edit().putString(key, value).apply();
                    }
                }
                return true;
            }
        });
        setContentView(web);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            findViewById(android.R.id.content).setOnApplyWindowInsetsListener((view, insets) -> {
                android.graphics.Insets bars = insets.getInsets(WindowInsets.Type.systemBars());
                view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
                return insets;
            });
            findViewById(android.R.id.content).requestApplyInsets();
        }
        if (Intent.ACTION_VIEW.equals(getIntent().getAction())) pendingUri = getIntent().getData();
        web.loadUrl("https://appassets.androidplatform.net/index.html");
    }

    @Override protected void onResume() {
        super.onResume();
        if (ready) restoreReaderSettings();
    }

    private void restoreReaderSettings() {
        String palette = getPreferences(MODE_PRIVATE).getString("palette", "obsidium");
        String mode = getPreferences(MODE_PRIVATE).getString("mode", "system");
        web.evaluateJavascript("window.restoreSettings(" + JSONObject.quote(palette) + "," + JSONObject.quote(mode) + ")", null);
    }

    private void openPicker() {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("*/*");
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        startActivityForResult(intent, PICK_DOCUMENT);
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        if (Intent.ACTION_VIEW.equals(intent.getAction()) && intent.getData() != null) {
            if (ready) openUri(intent.getData());
            else pendingUri = intent.getData();
        }
    }

    @Override protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != PICK_DOCUMENT || resultCode != RESULT_OK || data == null || data.getData() == null) return;
        openUri(data.getData());
    }

    private void openUri(Uri uri) {
        int current = ++generation;
        executor.execute(() -> readDocument(uri, current));
    }

    private void readDocument(Uri uri, int current) {
        try {
            String name = fileName(uri);
            if (name.toLowerCase(Locale.ROOT).endsWith(".pdf") || "application/pdf".equals(getContentResolver().getType(uri))) {
                runOnUiThread(() -> {
                    if (current != generation || isFinishing()) return;
                    Intent intent = new Intent(this, PdfActivity.class);
                    intent.setData(uri);
                    intent.putExtra("palette", getPreferences(MODE_PRIVATE).getString("palette", "obsidium"));
                    intent.putExtra("mode", getPreferences(MODE_PRIVATE).getString("mode", "system"));
                    intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    startActivity(intent);
                });
                return;
            }
            try (InputStream input = getContentResolver().openInputStream(uri); ByteArrayOutputStream output = new ByteArrayOutputStream()) {
                if (input == null) throw new IllegalStateException("Файл недоступен");
                byte[] buffer = new byte[8192];
                int count;
                while ((count = input.read(buffer)) != -1) {
                    if (output.size() + count > MAX_BYTES) throw new IllegalStateException("Размер файла превышает 10 МБ");
                    output.write(buffer, 0, count);
                }
                byte[] bytes = output.toByteArray();
                String lower = name.toLowerCase(Locale.ROOT);
                boolean book = lower.endsWith(".epub") || lower.endsWith(".mobi") || lower.endsWith(".azw3") || lower.endsWith(".fb2") || lower.endsWith(".fb2.zip") || lower.endsWith(".fbz") || lower.endsWith(".cbz");
                if (!book) for (byte value : bytes) if (value == 0) throw new IllegalStateException("Формат файла пока не поддерживается");
                String content = book ? Base64.encodeToString(bytes, Base64.NO_WRAP) : new String(bytes, StandardCharsets.UTF_8);
                String method = book ? "showBook" : "showDocument";
                runOnUiThread(() -> {
                    if (current == generation && !isFinishing()) web.evaluateJavascript("window." + method + "(" + JSONObject.quote(name) + "," + JSONObject.quote(content) + ")", null);
                });
            }
        } catch (Exception error) {
            runOnUiThread(() -> {
                if (current == generation && !isFinishing()) web.evaluateJavascript("window.showError(" + JSONObject.quote("Не удалось открыть файл: " + error.getMessage()) + ")", null);
            });
        }
    }

    private String fileName(Uri uri) {
        try (Cursor cursor = getContentResolver().query(uri, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (cursor != null && cursor.moveToFirst() && cursor.getString(0) != null) return cursor.getString(0);
        }
        return "Документ";
    }

    @Override protected void onDestroy() {
        generation++;
        executor.shutdownNow();
        web.destroy();
        super.onDestroy();
    }
}
