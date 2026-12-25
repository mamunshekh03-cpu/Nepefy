package com.nepefy.exchange;

import android.app.Activity;
import android.Manifest;
import android.app.AlertDialog;
import android.app.DownloadManager;
import android.content.ActivityNotFoundException;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.res.ColorStateList;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.text.InputType;
import android.util.Log;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.JsPromptResult;
import android.webkit.JsResult;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.ProgressBar;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.HashMap;
import java.util.Map;

public class MainActivity extends Activity {

    private static final String PREFS = "nepefy_prefs";
    private static final String KEY_SERVER_URL = "server_url";
    private static final String KEY_WEB_VERSION = "web_version";
    private static final String KEY_LAST_APK_VERSION_CODE = "last_apk_version_code";
    // Domains that must migrate to the current baked default on app update.
    private static final String[] RETIRED_SERVER_HOSTS = {
            "nepefy-exchange-7ipl.onrender.com",
            "nepefy-exchange-dzl5.onrender.com",
            "nepefy-exchange-aue6.onrender.com",
            "nepefy-exchange-trjc.onrender.com",
            "nepefy-exchange-0rsp.onrender.com",
            "nepefy-exchange-0jeq.onrender.com",
            "nepefy-exchange.onrender.com"
    };
    private static final String KEY_AUTH_TOKEN = "auth_token";
    private static final long WEB_VERSION_POLL_MS = 30000L;
    private static final int FILE_CHOOSER_REQUEST = 4101;
    private static final int QR_SCAN_REQUEST = 4102;
    private static final int CAMERA_PERMISSION_REQUEST = 1001;
    private static final int NOTIFICATION_PERMISSION_REQUEST = 1002;
    private static final String TAG = "NepefyWeb";
    private static final String BACKGROUND = "#000000";
    private static final String ACCENT = "#F0B90B";

    private WebView webView;
    private ProgressBar progressBar;
    private ValueCallback<Uri[]> filePathCallback;
    private String serverUrl;
    private boolean serverDialogOpen = false;
    private boolean pendingScanAfterPermission = false;
    private boolean pendingStartAlerts = false;
    private String pendingNotificationLink = null;
    private boolean updateCheckDone = false;
    private boolean webUpdateReloadPending = false;
    private int blankReloadAttempts = 0;
    private long updateDownloadId = -1;
    private BroadcastReceiver downloadReceiver;
    private String knownWebVersion = "";
    private boolean versionPolling = false;
    private final Handler versionHandler = new Handler(Looper.getMainLooper());
    private final Runnable versionPollTask = new Runnable() {
        @Override
        public void run() {
            if (!versionPolling) return;
            checkForWebVersion();
            versionHandler.postDelayed(this, WEB_VERSION_POLL_MS);
        }
    };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        SharedPreferences prefs = getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        serverUrl = normalizeUrl(prefs.getString(KEY_SERVER_URL, AppConfig.DEFAULT_URL));
        if (serverUrl.isEmpty() || isRetiredServerUrl(serverUrl)) {
            // Old Render domain (suspended) - move the install to the new one.
            serverUrl = AppConfig.DEFAULT_URL;
            prefs.edit().putString(KEY_SERVER_URL, serverUrl).putString(KEY_WEB_VERSION, "").apply();
        }
        knownWebVersion = prefs.getString(KEY_WEB_VERSION, "");

        Window window = getWindow();
        window.setStatusBarColor(Color.parseColor(BACKGROUND));
        window.setNavigationBarColor(Color.parseColor(BACKGROUND));

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor(BACKGROUND));

        webView = new WebView(this);
        webView.setBackgroundColor(Color.parseColor(BACKGROUND));
        root.addView(webView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT));

        progressBar = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progressBar.setMax(100);
        progressBar.setIndeterminate(false);
        progressBar.setVisibility(View.GONE);
        progressBar.setProgressTintList(ColorStateList.valueOf(Color.parseColor(ACCENT)));
        progressBar.setBackgroundColor(Color.TRANSPARENT);
        FrameLayout.LayoutParams progressParams = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(3), Gravity.TOP);
        root.addView(progressBar, progressParams);

        setContentView(root);

        configureWebView();
        webView.addJavascriptInterface(new NepefyAndroidBridge(), "NepefyAndroid");

        // After an APK update, clear the WebView cache so the fresh build never
        // boots a stale HTML shell referencing removed hashed JS/CSS chunks.
        int lastApkVersionCode = prefs.getInt(KEY_LAST_APK_VERSION_CODE, -1);
        String entryUrl = appEntryUrl();
        if (lastApkVersionCode != AppConfig.VERSION_CODE) {
            prefs.edit()
                    .putInt(KEY_LAST_APK_VERSION_CODE, AppConfig.VERSION_CODE)
                    .putString(KEY_WEB_VERSION, "")
                    .apply();
            knownWebVersion = "";
            try {
                webView.getSettings().setCacheMode(WebSettings.LOAD_NO_CACHE);
                webView.clearCache(true);
            } catch (Exception ignored) {
            }
            entryUrl = entryUrl + "?v=" + System.currentTimeMillis();
        }

        // The installed app always opens on the login screen - never the public
        // marketing landing page.
        webView.loadUrl(entryUrl);
        handleNotificationIntent(getIntent());
    }

    @SuppressWarnings("deprecation")
    private void configureWebView() {
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setJavaScriptCanOpenWindowsAutomatically(true);
        settings.setSupportMultipleWindows(false);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setSupportZoom(false);
        settings.setTextZoom(100);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        settings.setUserAgentString(settings.getUserAgentString() + " NepefyAndroid/" + AppConfig.VERSION_NAME);

        CookieManager cookies = CookieManager.getInstance();
        cookies.setAcceptCookie(true);
        cookies.setAcceptThirdPartyCookies(webView, true);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.KITKAT) {
            WebView.setWebContentsDebuggingEnabled(true);
        }

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return handleUri(request.getUrl());
            }

            @Override
            @SuppressWarnings("deprecation")
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return handleUri(Uri.parse(url));
            }

            @Override
            public void onPageStarted(WebView view, String url, Bitmap favicon) {
                progressBar.setVisibility(View.VISIBLE);
                progressBar.setProgress(0);
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                progressBar.setVisibility(View.GONE);
                try {
                    view.getSettings().setCacheMode(WebSettings.LOAD_DEFAULT);
                } catch (Exception ignored) {
                }
                scheduleBlankCheck();
                if (!updateCheckDone) {
                    updateCheckDone = true;
                    checkForAppUpdate(false);
                }
                if (pendingNotificationLink != null) {
                    webView.postDelayed(MainActivity.this::notifyWebPendingLink, 700);
                }
            }

            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                // The WebView renderer died (usually low memory): the view is
                // unusable and stays blank forever unless it is recreated.
                Log.w(TAG, "WebView render process gone");
                if (webView != null) {
                    ViewGroup parent = (ViewGroup) webView.getParent();
                    if (parent != null) parent.removeView(webView);
                    webView.destroy();
                    webView = null;
                }
                recreate();
                return true;
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) {
                    Log.w(TAG, "Main frame load error: " + error.getDescription());
                    progressBar.setVisibility(View.GONE);
                    showServerDialog();
                }
            }

            @Override
            public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse errorResponse) {
                if (request.isForMainFrame() && errorResponse != null && errorResponse.getStatusCode() >= 400) {
                    Log.w(TAG, "Main frame HTTP error: " + errorResponse.getStatusCode());
                    progressBar.setVisibility(View.GONE);
                    showServerDialog();
                }
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public Bitmap getDefaultVideoPoster() {
                // Prevent Android WebView from showing its default broken/robot
                // icon bitmap on black screens or uninitialized video elements.
                Bitmap poster = Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888);
                poster.eraseColor(Color.parseColor(BACKGROUND));
                return poster;
            }

            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                // HTTPS origin-এ WebView getUserMedia-র পারমিশন গ্রান্ট।
                runOnUiThread(() -> {
                    String[] resources = request.getResources();
                    if (resources == null || resources.length == 0) {
                        request.deny();
                        return;
                    }
                    Map<String, Boolean> granted = new HashMap<>();
                    for (String r : resources) {
                        granted.put(r, true);
                    }
                    request.grant(granted.keySet().toArray(new String[0]));
                });
            }

            @Override
            public void onProgressChanged(WebView view, int newProgress) {
                progressBar.setProgress(newProgress);
                progressBar.setVisibility(newProgress >= 100 ? View.GONE : View.VISIBLE);
            }

            @Override
            public boolean onShowFileChooser(
                    WebView view,
                    ValueCallback<Uri[]> callback,
                    FileChooserParams params) {
                if (filePathCallback != null) {
                    filePathCallback.onReceiveValue(null);
                }
                filePathCallback = callback;

                Intent intent;
                try {
                    intent = params.createIntent();
                } catch (Exception e) {
                    intent = new Intent(Intent.ACTION_GET_CONTENT);
                    intent.addCategory(Intent.CATEGORY_OPENABLE);
                    intent.setType("*/*");
                }

                try {
                    startActivityForResult(Intent.createChooser(intent, "Select file"), FILE_CHOOSER_REQUEST);
                } catch (ActivityNotFoundException e) {
                    filePathCallback = null;
                    Toast.makeText(MainActivity.this, "No file picker available", Toast.LENGTH_SHORT).show();
                    return false;
                }
                return true;
            }

            @Override
            public boolean onJsAlert(WebView view, String url, String message, final JsResult result) {
                new AlertDialog.Builder(MainActivity.this)
                        .setMessage(message)
                        .setPositiveButton(android.R.string.ok, (dialog, which) -> result.confirm())
                        .setOnCancelListener(dialog -> result.cancel())
                        .show();
                return true;
            }

            @Override
            public boolean onJsConfirm(WebView view, String url, String message, final JsResult result) {
                new AlertDialog.Builder(MainActivity.this)
                        .setMessage(message)
                        .setPositiveButton(android.R.string.ok, (dialog, which) -> result.confirm())
                        .setNegativeButton(android.R.string.cancel, (dialog, which) -> result.cancel())
                        .setOnCancelListener(dialog -> result.cancel())
                        .show();
                return true;
            }

            @Override
            public boolean onJsPrompt(
                    WebView view,
                    String url,
                    String message,
                    String defaultValue,
                    final JsPromptResult result) {
                final EditText input = new EditText(MainActivity.this);
                input.setInputType(InputType.TYPE_CLASS_TEXT);
                input.setText(defaultValue == null ? "" : defaultValue);
                new AlertDialog.Builder(MainActivity.this)
                        .setMessage(message)
                        .setView(input)
                        .setPositiveButton(android.R.string.ok,
                                (dialog, which) -> result.confirm(input.getText().toString()))
                        .setNegativeButton(android.R.string.cancel, (dialog, which) -> result.cancel())
                        .setOnCancelListener(dialog -> result.cancel())
                        .show();
                return true;
            }

            @Override
            public void onConsoleMessage(String message, int lineNumber, String sourceID) {
                Log.d(TAG, sourceID + ":" + lineNumber + " " + message);
            }
        });

        webView.setDownloadListener((url, userAgent, contentDisposition, mimetype, contentLength) -> {
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
            } catch (Exception e) {
                Toast.makeText(MainActivity.this, "Unable to open download", Toast.LENGTH_SHORT).show();
            }
        });
    }

    private boolean handleUri(Uri uri) {
        if (uri == null) {
            return false;
        }
        String scheme = uri.getScheme();
        if (scheme != null && (scheme.equalsIgnoreCase("http") || scheme.equalsIgnoreCase("https"))) {
            String host = uri.getHost();
            String appHost = Uri.parse(serverUrl).getHost();
            boolean internal = host != null
                    && appHost != null
                    && (host.equalsIgnoreCase(appHost)
                    || host.toLowerCase().endsWith("." + appHost.toLowerCase()));
            if (internal) {
                return false;
            }
            openExternal(uri);
            return true;
        }
        openExternal(uri);
        return true;
    }

    private void openExternal(Uri uri) {
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, uri);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(intent);
        } catch (Exception e) {
            Log.w(TAG, "Unable to open external link: " + uri);
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == QR_SCAN_REQUEST) {
            if (resultCode == RESULT_OK && data != null) {
                String text = data.getStringExtra(QrScanActivity.EXTRA_RESULT);
                if (text != null && !text.isEmpty()) {
                    runJs("window.__nepefyQrResult && window.__nepefyQrResult(" + jsString(text) + ")");
                } else {
                    runJs("window.__nepefyQrError && window.__nepefyQrError('No QR code detected.')");
                }
            } else {
                runJs("window.__nepefyQrError && window.__nepefyQrError('QR scan cancelled.')");
            }
            return;
        }
        if (requestCode == FILE_CHOOSER_REQUEST) {
            if (filePathCallback != null) {
                Uri[] results = null;
                if (resultCode == RESULT_OK) {
                    results = WebChromeClient.FileChooserParams.parseResult(resultCode, data);
                }
                filePathCallback.onReceiveValue(results);
                filePathCallback = null;
            }
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == CAMERA_PERMISSION_REQUEST) {
            boolean granted = grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED;
            if (granted && pendingScanAfterPermission) {
                pendingScanAfterPermission = false;
                launchQrScanner();
            } else if (!granted) {
                pendingScanAfterPermission = false;
                runJs("window.__nepefyQrError && window.__nepefyQrError('Camera permission is required to scan a QR code.')");
            }
        }
        if (requestCode == NOTIFICATION_PERMISSION_REQUEST) {
            pendingStartAlerts = false;
            boolean granted = grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED;
            if (granted) {
                startBackgroundAlertsForCurrentUser(false);
            }
        }
    }

    // ---------------- Background trade/P2P alerts (native poller) ----------------

    private boolean canPostNotifications() {
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU
                || checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED;
    }

    private void startBackgroundAlertsForCurrentUser(boolean allowPermissionPrompt) {
        SharedPreferences prefs = getSharedPreferences(PREFS, MODE_PRIVATE);
        String token = prefs.getString(KEY_AUTH_TOKEN, "");
        if (token == null || token.trim().isEmpty()) {
            return;
        }
        if (!canPostNotifications()) {
            if (allowPermissionPrompt && !pendingStartAlerts) {
                pendingStartAlerts = true;
                requestPermissions(
                        new String[]{Manifest.permission.POST_NOTIFICATIONS},
                        NOTIFICATION_PERMISSION_REQUEST);
            }
            return;
        }
        Intent serviceIntent = new Intent(this, NotificationService.class);
        serviceIntent.putExtra(NotificationService.EXTRA_SERVER_URL, serverUrl);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            startForegroundService(serviceIntent);
        } else {
            startService(serviceIntent);
        }
    }

    private void stopBackgroundAlerts() {
        try {
            stopService(new Intent(this, NotificationService.class));
        } catch (Exception e) {
            Log.w(TAG, "Unable to stop notification service", e);
        }
    }

    private void handleNotificationIntent(Intent intent) {
        if (intent == null) return;
        String linkTab = intent.getStringExtra("link_tab");
        if (linkTab == null || linkTab.trim().isEmpty()) return;
        pendingNotificationLink = linkTab.trim();
        intent.removeExtra("link_tab");
        webView.postDelayed(MainActivity.this::notifyWebPendingLink, 900);
    }

    private void notifyWebPendingLink() {
        if (pendingNotificationLink == null) return;
        runJs("window.__nepefyFlushPendingLink && window.__nepefyFlushPendingLink()");
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleNotificationIntent(intent);
    }

    private void runJs(String script) {
        if (webView == null) return;
        webView.evaluateJavascript(script, null);
    }

    private static String jsString(String value) {
        if (value == null) return "null";
        StringBuilder sb = new StringBuilder("\"");
        for (int i = 0; i < value.length(); i++) {
            char c = value.charAt(i);
            switch (c) {
                case '\\': sb.append("\\\\"); break;
                case '"': sb.append("\\\""); break;
                case '\n': sb.append("\\n"); break;
                case '\r': sb.append("\\r"); break;
                case '\t': sb.append("\\t"); break;
                default:
                    if (c < 0x20) {
                        sb.append(String.format("\\u%04x", (int) c));
                    } else {
                        sb.append(c);
                    }
            }
        }
        return sb.append("\"").toString();
    }

    private void launchQrScanner() {
        try {
            Intent intent = new Intent(this, QrScanActivity.class);
            startActivityForResult(intent, QR_SCAN_REQUEST);
        } catch (Exception e) {
            Log.w(TAG, "Failed to launch QR scanner", e);
            runJs("window.__nepefyQrError && window.__nepefyQrError('Unable to open camera.')");
        }
    }

    private boolean hasCameraPermission() {
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.M
                || checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED;
    }

    // JS থেকে কল হবে — নেটিভ ক্যামেরা দিয়ে QR স্ক্যান।
    public class NepefyAndroidBridge {
        @JavascriptInterface
        public boolean isApp() {
            return true;
        }

        @JavascriptInterface
        public String getAppVersion() {
            return AppConfig.VERSION_NAME;
        }

        @JavascriptInterface
        public int getAppVersionCode() {
            return AppConfig.VERSION_CODE;
        }

        @JavascriptInterface
        public void scanQr() {
            runOnUiThread(() -> {
                if (hasCameraPermission()) {
                    launchQrScanner();
                } else {
                    pendingScanAfterPermission = true;
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                        requestPermissions(new String[]{Manifest.permission.CAMERA}, CAMERA_PERMISSION_REQUEST);
                    }
                }
            });
        }

        @JavascriptInterface
        public void checkForUpdate() {
            checkForAppUpdate(true);
        }

        @JavascriptInterface
        public void reload() {
            runOnUiThread(() -> {
                if (webView != null) {
                    updateCheckDone = false;
                    webView.reload();
                }
            });
        }

        /**
         * Called by the web page once it has unregistered its service worker and
         * deleted every cache entry. Only then is it safe to reload: reloading
         * earlier can leave the old worker in control, serving a stale shell that
         * points at JS chunks the new deploy already deleted (blank screen).
         */
        @JavascriptInterface
        public void onWebUpdateCleanupDone() {
            runOnUiThread(MainActivity.this::reloadForWebUpdate);
        }

        /**
         * Called by the web app after login. Android WebView has no Web Push, so
         * the JWT is handed to a native foreground poller that raises heads-up
         * notifications (P2P trade requests etc.) while the app is closed.
         */
        @JavascriptInterface
        public void startBackgroundAlerts(final String token) {
            if (token == null || token.trim().isEmpty()) {
                return;
            }
            final String cleanToken = token.trim();
            getSharedPreferences(PREFS, MODE_PRIVATE)
                    .edit()
                    .putString(KEY_AUTH_TOKEN, cleanToken)
                    .putString(KEY_SERVER_URL, serverUrl)
                    .apply();
            runOnUiThread(() -> startBackgroundAlertsForCurrentUser(true));
        }

        @JavascriptInterface
        public void stopBackgroundAlerts() {
            getSharedPreferences(PREFS, MODE_PRIVATE)
                    .edit()
                    .remove(KEY_AUTH_TOKEN)
                    .apply();
            runOnUiThread(MainActivity.this::stopBackgroundAlerts);
        }

        /** Link from a tapped native notification, consumed once by the web app. */
        @JavascriptInterface
        public String consumePendingLinkTab() {
            String link = pendingNotificationLink;
            pendingNotificationLink = null;
            return link == null ? "" : link;
        }

        /** Post an instant high-priority Android notification from the live WebSocket. */
        @JavascriptInterface
        public void showNotification(final String id, final String title, final String message, final String linkTab) {
            if (!canPostNotifications()) return;
            runOnUiThread(() -> NotificationService.postNativeNotification(
                    MainActivity.this, id, title, message, linkTab));
        }
    }

    // ---------------- Web bundle auto-update ----------------
    // The shell polls /api/public/app-version. Whenever the PC/server ships a new
    // web build the fingerprint changes, so the WebView clears its cache and
    // reloads the live site on its own — no manual refresh, no new APK.

    private void startWebVersionPolling() {
        if (versionPolling) return;
        versionPolling = true;
        versionHandler.removeCallbacks(versionPollTask);
        versionHandler.postDelayed(versionPollTask, 3000);
    }

    private void stopWebVersionPolling() {
        versionPolling = false;
        versionHandler.removeCallbacks(versionPollTask);
    }

    private void checkForWebVersion() {
        final String base = serverUrl;
        if (base == null || base.isEmpty()) return;
        new Thread(() -> {
            HttpURLConnection conn = null;
            try {
                URL url = new URL(base + "/api/public/app-version");
                conn = (HttpURLConnection) url.openConnection();
                // Free-tier hosting sleeps when idle; the first request after
                // idle can take tens of seconds while the instance wakes. A
                // 6s timeout silently skipped that poll and delayed the update
                // by another whole poll cycle, so allow 20s (background thread).
                conn.setConnectTimeout(20000);
                conn.setReadTimeout(20000);
                conn.setRequestMethod("GET");
                conn.setRequestProperty("Accept", "application/json");
                conn.setRequestProperty("Cache-Control", "no-cache");
                if (conn.getResponseCode() != 200) return;

                StringBuilder sb = new StringBuilder();
                try (BufferedReader reader = new BufferedReader(
                        new InputStreamReader(conn.getInputStream()))) {
                    String line;
                    while ((line = reader.readLine()) != null) sb.append(line);
                }

                JSONObject root = new JSONObject(sb.toString());
                final String version = root.optString("version", "").trim();
                if (version.isEmpty()) return;
                runOnUiThread(() -> handleWebVersion(version));
            } catch (Exception e) {
                Log.w(TAG, "Web version check failed", e);
            } finally {
                if (conn != null) conn.disconnect();
            }
        }).start();
    }

    private void handleWebVersion(String version) {
        if (isFinishing() || webView == null) return;
        if (knownWebVersion == null || knownWebVersion.isEmpty()) {
            // First sighting on this device — just remember it, the page is already fresh.
            knownWebVersion = version;
            persistWebVersion(version);
            return;
        }
        if (version.equals(knownWebVersion)) return;
        knownWebVersion = version;
        persistWebVersion(version);
        applyWebUpdate();
    }

    private void persistWebVersion(String version) {
        getSharedPreferences(PREFS, MODE_PRIVATE)
                .edit()
                .putString(KEY_WEB_VERSION, version)
                .apply();
    }

    private void applyWebUpdate() {
        if (webView == null || isFinishing()) return;
        toastOnUi("Updating to the latest version...");
        webUpdateReloadPending = true;
        // Drop the service worker + its caches so the reload cannot serve a stale
        // shell. The page calls back through the JS bridge when the cleanup has
        // actually finished; reloading on a fixed 500 ms timer raced it and could
        // leave the old worker in control of a shell whose JS chunks are gone.
        String script = "(function(){try{"
                + "var done=function(){try{NepefyAndroid.onWebUpdateCleanupDone();}catch(e){}};"
                + "var tasks=[];"
                + "try{if(navigator.serviceWorker){tasks.push(navigator.serviceWorker.getRegistrations()"
                + ".then(function(rs){return Promise.all(rs.map(function(r){return r.unregister();}));}));}}catch(e){}"
                + "try{if(window.caches){tasks.push(caches.keys()"
                + ".then(function(ks){return Promise.all(ks.map(function(k){return caches.delete(k);}));}));}}catch(e){}"
                + "Promise.all(tasks).then(done, done);"
                + "}catch(e){try{NepefyAndroid.onWebUpdateCleanupDone();}catch(_){}}"
                + "return 'started';})()";
        webView.evaluateJavascript(script, null);
        // Safety net: if the page is already broken and cannot run the script,
        // still try one clean reload instead of waiting forever.
        versionHandler.postDelayed(() -> {
            if (webUpdateReloadPending) reloadForWebUpdate();
        }, 4000);
    }

    private void reloadForWebUpdate() {
        if (!webUpdateReloadPending || webView == null || isFinishing()) return;
        webUpdateReloadPending = false;
        versionHandler.postDelayed(() -> {
            if (webView == null) return;
            try {
                webView.getSettings().setCacheMode(WebSettings.LOAD_NO_CACHE);
                webView.clearCache(true);
            } catch (Exception ignored) {
            }
            updateCheckDone = false;
            blankReloadAttempts = 0;
            // The query string bypasses any navigation fallback still cached by
            // a service worker that has not shut down yet.
            webView.loadUrl(appEntryUrl() + "?v=" + System.currentTimeMillis());
        }, 150);
    }

    /**
     * A WebView can finish loading while React never mounts (deleted chunk,
     * renderer crash, broken cache). Without this check the user is left on a
     * permanently blank screen; recover once automatically, then offer the
     * server URL dialog.
     */
    private void scheduleBlankCheck() {
        final WebView view = webView;
        if (view == null) return;
        versionHandler.postDelayed(() -> {
            if (webView != view || isFinishing()) return;
            view.evaluateJavascript(
                    "(function(){try{var r=document.getElementById('root');"
                            + "return r&&r.children.length?'ok':'blank';}catch(e){return 'blank';}})()",
                    value -> {
                        String result = value == null ? "" : value.replace("\"", "");
                        if (!"blank".equals(result)) {
                            blankReloadAttempts = 0;
                            return;
                        }
                        handleBlankPage();
                    });
        }, 5000);
    }

    private void handleBlankPage() {
        if (webView == null || isFinishing()) return;
        if (blankReloadAttempts < 1) {
            blankReloadAttempts++;
            Log.w(TAG, "Blank page detected - forcing a clean reload");
            try {
                webView.getSettings().setCacheMode(WebSettings.LOAD_NO_CACHE);
                webView.clearCache(true);
            } catch (Exception ignored) {
            }
            webView.loadUrl(appEntryUrl() + "?r=" + System.currentTimeMillis());
            return;
        }
        Log.w(TAG, "Blank page persists - offering server URL");
        showServerDialog();
    }

    // ---------------- OTA App Update ----------------

    private void checkForAppUpdate(final boolean manual) {
        new Thread(() -> {
            HttpURLConnection conn = null;
            try {
                URL url = new URL(serverUrl + "/api/public/settings");
                conn = (HttpURLConnection) url.openConnection();
                conn.setConnectTimeout(8000);
                conn.setReadTimeout(8000);
                conn.setRequestMethod("GET");
                conn.setRequestProperty("Accept", "application/json");

                int code = conn.getResponseCode();
                if (code != 200) {
                    if (manual) toastOnUi("Unable to reach server for update check.");
                    return;
                }

                StringBuilder sb = new StringBuilder();
                try (BufferedReader reader = new BufferedReader(
                        new InputStreamReader(conn.getInputStream()))) {
                    String line;
                    while ((line = reader.readLine()) != null) sb.append(line);
                }

                JSONObject root = new JSONObject(sb.toString());
                JSONObject settings = root.optJSONObject("settings");
                if (settings == null) return;

                String serverVersion = settings.optString("androidApkVersion", "").trim();
                String apkUrl = settings.optString("androidApkUrl", "").trim();
                boolean available = settings.optBoolean("androidApkAvailable", false);

                if (serverVersion.isEmpty()) return;

                if (isNewerVersion(serverVersion, AppConfig.VERSION_NAME)) {
                    final String downloadUrl = !apkUrl.isEmpty()
                            ? apkUrl
                            : (available ? serverUrl + "/downloads/nepefy.apk" : "");
                    if (downloadUrl.isEmpty()) {
                        if (manual) toastOnUi("Update available but no APK download URL is configured.");
                        return;
                    }
                    final String ver = serverVersion;
                    runOnUiThread(() -> showUpdateDialog(ver, downloadUrl));
                } else if (manual) {
                    toastOnUi("You are on the latest version (" + AppConfig.VERSION_NAME + ").");
                }
            } catch (Exception e) {
                Log.w(TAG, "Update check failed", e);
                if (manual) toastOnUi("Update check failed. Please try again.");
            } finally {
                if (conn != null) conn.disconnect();
            }
        }).start();
    }

    private static boolean isNewerVersion(String server, String current) {
        int[] s = safeSplit(server);
        int[] c = safeSplit(current);
        int len = Math.max(s.length, c.length);
        for (int i = 0; i < len; i++) {
            int sv = i < s.length ? s[i] : 0;
            int cv = i < c.length ? c[i] : 0;
            if (sv > cv) return true;
            if (sv < cv) return false;
        }
        return false;
    }

    private static int[] safeSplit(String ver) {
        if (ver == null) return new int[0];
        String[] parts = ver.trim().split("\\.");
        int[] out = new int[parts.length];
        for (int i = 0; i < parts.length; i++) {
            try {
                out[i] = Integer.parseInt(parts[i].replaceAll("[^0-9]", ""));
            } catch (Exception e) {
                out[i] = 0;
            }
        }
        return out;
    }

    private void showUpdateDialog(final String serverVersion, final String apkUrl) {
        if (isFinishing()) return;
        new AlertDialog.Builder(this)
                .setTitle("Update Available")
                .setMessage("A new version " + serverVersion + " is available.\n"
                        + "Current version: " + AppConfig.VERSION_NAME + "\n\n"
                        + "Download and install now?")
                .setPositiveButton("Update", (d, w) -> downloadAndInstall(apkUrl))
                .setNegativeButton("Later", null)
                .show();
    }

    @SuppressWarnings("deprecation")
    private void downloadAndInstall(String apkUrl) {
        try {
            DownloadManager.Request request = new DownloadManager.Request(Uri.parse(apkUrl));
            request.setTitle("Nepefy Exchange Update");
            request.setDescription("Downloading version " + AppConfig.VERSION_NAME);
            request.setMimeType("application/vnd.android.package-archive");
            request.setDestinationInExternalFilesDir(this,
                    Environment.DIRECTORY_DOWNLOADS, "nepefy-update.apk");
            request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);

            DownloadManager dm = (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
            updateDownloadId = dm.enqueue(request);

            if (downloadReceiver == null) {
                downloadReceiver = new BroadcastReceiver() {
                    @Override
                    public void onReceive(Context context, Intent intent) {
                        long id = intent.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1);
                        if (id != updateDownloadId) return;
                        Uri apkUri = dm.getUriForDownloadedFile(updateDownloadId);
                        if (apkUri != null) {
                            installApk(apkUri);
                        } else {
                            toastOnUi("APK download failed.");
                        }
                    }
                };
                IntentFilter filter = new IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    registerReceiver(downloadReceiver, filter, Context.RECEIVER_NOT_EXPORTED);
                } else {
                    registerReceiver(downloadReceiver, filter);
                }
            }
            Toast.makeText(this, "Downloading update...", Toast.LENGTH_LONG).show();
        } catch (Exception e) {
            Log.w(TAG, "Download failed", e);
            toastOnUi("Failed to start download.");
        }
    }

    private void installApk(Uri apkUri) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                if (!getPackageManager().canRequestPackageInstalls()) {
                    new AlertDialog.Builder(this)
                            .setTitle("Permission required")
                            .setMessage("Allow Nepefy to install app updates, then try again.")
                            .setPositiveButton("Open settings", (d, w) -> {
                                Intent intent = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                                        Uri.parse("package:" + getPackageName()));
                                startActivity(intent);
                            })
                            .setNegativeButton(android.R.string.cancel, null)
                            .show();
                    return;
                }
            }
            Intent intent = new Intent(Intent.ACTION_VIEW);
            intent.setDataAndType(apkUri, "application/vnd.android.package-archive");
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(intent);
        } catch (Exception e) {
            Log.w(TAG, "Install intent failed", e);
            toastOnUi("Unable to open installer.");
        }
    }

    private void toastOnUi(final String msg) {
        runOnUiThread(() -> Toast.makeText(MainActivity.this, msg, Toast.LENGTH_LONG).show());
    }

    private void showServerDialog() {
        if (serverDialogOpen || isFinishing()) {
            return;
        }
        serverDialogOpen = true;

        final EditText input = new EditText(this);
        input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        input.setText(serverUrl);
        input.setSelectAllOnFocus(true);

        AlertDialog dialog = new AlertDialog.Builder(this)
                .setTitle("Nepefy server")
                .setMessage("Enter the server URL.\n\nSame Wi-Fi default: " + AppConfig.DEFAULT_URL)
                .setView(input)
                .setPositiveButton("Open", (d, which) -> {
                    String normalized = normalizeUrl(input.getText().toString());
                    if (normalized.isEmpty()) {
                        Toast.makeText(this, "Please enter a valid http:// or https:// URL", Toast.LENGTH_LONG).show();
                        return;
                    }
                    serverUrl = normalized;
                    knownWebVersion = "";
                    getSharedPreferences(PREFS, MODE_PRIVATE)
                            .edit()
                            .putString(KEY_SERVER_URL, serverUrl)
                            .putString(KEY_WEB_VERSION, "")
                            .apply();
                    startBackgroundAlertsForCurrentUser(false);
                    webView.loadUrl(appEntryUrl());
                })
                .setNeutralButton("Use default", (d, which) -> {
                    serverUrl = AppConfig.DEFAULT_URL;
                    knownWebVersion = "";
                    getSharedPreferences(PREFS, MODE_PRIVATE)
                            .edit()
                            .putString(KEY_SERVER_URL, serverUrl)
                            .putString(KEY_WEB_VERSION, "")
                            .apply();
                    startBackgroundAlertsForCurrentUser(false);
                    webView.loadUrl(appEntryUrl());
                })
                .setNegativeButton(android.R.string.cancel, null)
                .create();
        dialog.setOnDismissListener(d -> serverDialogOpen = false);
        dialog.show();
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        String current = webView != null ? webView.getUrl() : null;
        if (current != null && isLoginPath(current)) {
            // Never let a hardware back press walk the WebView back to the
            // public marketing landing page from the sign-in screen.
            moveTaskToBack(true);
            return;
        }
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
            return;
        }
        new AlertDialog.Builder(this)
                .setTitle("Nepefy Exchange")
                .setMessage("Exit the app, or change the server URL?")
                .setPositiveButton("Exit", (dialog, which) -> finish())
                .setNeutralButton("Server URL", (dialog, which) -> showServerDialog())
                .setNegativeButton(android.R.string.cancel, null)
                .show();
    }

    /** The app always boots on the sign-in screen, never on the landing page. */
    private String appEntryUrl() {
        if (serverUrl == null || serverUrl.isEmpty()) return serverUrl;
        return serverUrl + "/login";
    }

    private static boolean isLoginPath(String url) {
        try {
            String path = new URL(url).getPath();
            if (path == null) return false;
            path = path.toLowerCase();
            return path.equals("/login") || path.endsWith("/login");
        } catch (Exception e) {
            return false;
        }
    }

    @Override
    protected void onPause() {
        super.onPause();
        NotificationService.setAppInForeground(false);
        stopWebVersionPolling();
        if (webView != null) {
            webView.onPause();
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        NotificationService.setAppInForeground(true);
        if (webView != null) {
            webView.onResume();
        }
        // Re-check on every foreground so an update shipped while the app was
        // backgrounded is applied as soon as the user returns.
        startWebVersionPolling();
        startBackgroundAlertsForCurrentUser(false);
    }

    @Override
    protected void onDestroy() {
        stopWebVersionPolling();
        if (downloadReceiver != null) {
            try {
                unregisterReceiver(downloadReceiver);
            } catch (Exception ignored) {
            }
            downloadReceiver = null;
        }
        if (webView != null) {
            webView.stopLoading();
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private static boolean isRetiredServerUrl(String url) {
        String value = url == null ? "" : url.toLowerCase();
        for (String host : RETIRED_SERVER_HOSTS) {
            if (value.contains(host)) return true;
        }
        return false;
    }

    private static String normalizeUrl(String raw) {
        String value = raw == null ? "" : raw.trim();
        if (value.isEmpty()) {
            return "";
        }
        if (!value.startsWith("http://") && !value.startsWith("https://")) {
            value = "http://" + value;
        }
        while (value.endsWith("/")) {
            value = value.substring(0, value.length() - 1);
        }
        try {
            URL url = new URL(value);
            String protocol = url.getProtocol();
            if (!"http".equalsIgnoreCase(protocol) && !"https".equalsIgnoreCase(protocol)) {
                return "";
            }
            if (url.getHost() == null || url.getHost().isEmpty()) {
                return "";
            }
            return value;
        } catch (Exception e) {
            return "";
        }
    }
}
