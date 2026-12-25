package com.nepefy.exchange;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.BitmapFactory;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * Foreground service that keeps alerts arriving while the app is closed.
 *
 * Android WebView has no Web Push / Notification API, so the shell polls the
 * server itself and raises a native (heads-up) notification for anything new —
 * including a P2P buy/sell request opened by the counterparty. A short-lived
 * ongoing notification keeps Android from killing the poller.
 */
public class NotificationService extends Service {

    static final String EXTRA_SERVER_URL = "server_url";

    /**
     * True while the WebView app is visible: the app already shows the popup
     * and plays the sound itself, so the poller must not post a notification
     * seconds later (which would sound after the popup).
     */
    private static volatile boolean appInForeground = false;

    static void setAppInForeground(boolean inForeground) {
        appInForeground = inForeground;
    }

    private static final String TAG = "NepefyNotify";
    private static final String PREFS = "nepefy_prefs";
    private static final String KEY_AUTH_TOKEN = "auth_token";
    private static final String KEY_SERVER_URL = "server_url";
    private static final String KEY_SEEN_IDS = "notif_seen_ids";
    private static final String KEY_BASELINE_DONE = "notif_baseline_done";

    private static final String CHANNEL_ALERTS = "nepefy_alerts";
    private static final String CHANNEL_SILENT = "nepefy_silent";
    private static final String CHANNEL_SERVICE = "nepefy_service";
    private static final int SERVICE_NOTIFICATION_ID = 990001;
    private static final long POLL_INTERVAL_MS = 5000L;
    private static final int MAX_SEEN = 200;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private boolean polling = false;
    private String serverUrl = "";

    private final Runnable pollTask = new Runnable() {
        @Override
        public void run() {
            if (!polling) return;
            new Thread(NotificationService.this::pollOnce, "nepefy-notif-poll").start();
            handler.postDelayed(this, POLL_INTERVAL_MS);
        }
    };

    @Override
    public void onCreate() {
        super.onCreate();
        createChannels();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String extraUrl = intent != null ? intent.getStringExtra(EXTRA_SERVER_URL) : null;
        serverUrl = normalize(extraUrl);
        if (serverUrl.isEmpty()) {
            serverUrl = normalize(getSharedPreferences(PREFS, MODE_PRIVATE).getString(KEY_SERVER_URL, ""));
        }
        if (serverUrl.isEmpty()) {
            serverUrl = normalize(AppConfig.DEFAULT_URL);
        }

        startForeground(SERVICE_NOTIFICATION_ID, buildServiceNotification());

        if (!polling) {
            polling = true;
            handler.postDelayed(pollTask, 1500L);
        }
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        polling = false;
        handler.removeCallbacks(pollTask);
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    // ---------------- polling ----------------

    private void pollOnce() {
        String token = getSharedPreferences(PREFS, MODE_PRIVATE).getString(KEY_AUTH_TOKEN, "");
        if (token == null || token.trim().isEmpty()) return;

        HttpURLConnection conn = null;
        try {
            URL url = new URL(serverUrl + "/api/notifications");
            conn = (HttpURLConnection) url.openConnection();
            conn.setConnectTimeout(15000);
            conn.setReadTimeout(15000);
            conn.setRequestMethod("GET");
            conn.setRequestProperty("Accept", "application/json");
            conn.setRequestProperty("Authorization", "Bearer " + token.trim());
            conn.setRequestProperty("Cache-Control", "no-cache");
            if (conn.getResponseCode() != 200) return;

            StringBuilder sb = new StringBuilder();
            try (BufferedReader reader = new BufferedReader(new InputStreamReader(conn.getInputStream()))) {
                String line;
                while ((line = reader.readLine()) != null) sb.append(line);
            }

            JSONObject root = new JSONObject(sb.toString());
            JSONArray list = root.optJSONArray("notifications");
            if (list != null) handleNotifications(list);
        } catch (Exception e) {
            Log.w(TAG, "Notification poll failed", e);
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private void handleNotifications(JSONArray list) {
        SharedPreferences prefs = getSharedPreferences(PREFS, MODE_PRIVATE);
        Set<String> seen = new HashSet<>(prefs.getStringSet(KEY_SEEN_IDS, new HashSet<String>()));
        boolean baselineDone = prefs.getBoolean(KEY_BASELINE_DONE, false);

        List<JSONObject> fresh = new ArrayList<>();
        List<String> currentIds = new ArrayList<>();
        for (int i = 0; i < list.length(); i++) {
            JSONObject row = list.optJSONObject(i);
            if (row == null) continue;
            String id = row.optString("id", "");
            if (id.isEmpty()) continue;
            currentIds.add(id);
            if (!seen.contains(id)) fresh.add(row);
        }

        // The very first poll after install just records what already exists so
        // the user is not buzzed for old notifications.
        if (!baselineDone) {
            prefs.edit().putBoolean(KEY_BASELINE_DONE, true).apply();
        } else {
            for (JSONObject row : fresh) {
                // While the app is in foreground, the JS bridge posts instant
                // notifications via NepefyAndroid.showNotification; skip here
                // only when that notification ID was already shown natively.
                if (appInForeground) continue;
                showAlert(row, false);
            }
        }

        Set<String> next = new HashSet<>(seen);
        next.addAll(currentIds);
        // Keep the remembered-id set bounded so the pref cannot grow forever.
        if (next.size() > MAX_SEEN) {
            next = new HashSet<>(currentIds);
        }
        prefs.edit().putStringSet(KEY_SEEN_IDS, next).apply();
    }

    private void showAlert(JSONObject row, boolean silent) {
        String id = row.optString("id", "");
        String title = row.optString("title", "Nepefy Exchange");
        if (title.isEmpty()) title = "Nepefy Exchange";
        String message = row.optString("message", "");
        String linkTab = row.optString("link_tab", "");

        Intent intent = new Intent(this, MainActivity.class);
        intent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        intent.putExtra("notification_id", id);
        if (!linkTab.isEmpty()) intent.putExtra("link_tab", linkTab);

        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) flags |= PendingIntent.FLAG_IMMUTABLE;
        int requestCode = id.isEmpty() ? (int) (System.currentTimeMillis() & 0x7fffffff) : (id.hashCode() & 0x7fffffff);
        PendingIntent pending = PendingIntent.getActivity(this, requestCode, intent, flags);

        Notification notification;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            notification = new Notification.Builder(this, silent ? CHANNEL_SILENT : CHANNEL_ALERTS)
                    .setContentTitle(title)
                    .setContentText(message)
                    .setStyle(new Notification.BigTextStyle().bigText(message))
                    .setSmallIcon(R.drawable.ic_stat_nepefy)
                    .setLargeIcon(BitmapFactory.decodeResource(getResources(), R.mipmap.ic_launcher))
                    .setColor(0xFFF0B90B)
                    .setAutoCancel(true)
                    .setContentIntent(pending)
                    .build();
        } else {
            Notification.Builder builder = new Notification.Builder(this)
                    .setContentTitle(title)
                    .setContentText(message)
                    .setStyle(new Notification.BigTextStyle().bigText(message))
                    .setSmallIcon(R.drawable.ic_stat_nepefy)
                    .setLargeIcon(BitmapFactory.decodeResource(getResources(), R.mipmap.ic_launcher))
                    .setColor(0xFFF0B90B)
                    .setAutoCancel(true)
                    .setContentIntent(pending);
            if (silent) {
                builder.setPriority(Notification.PRIORITY_LOW);
            } else {
                builder.setDefaults(Notification.DEFAULT_ALL);
            }
            notification = builder.build();
        }

        NotificationManager manager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager != null) manager.notify(requestCode, notification);
    }

    // ---------------- notifications setup ----------------

    private void createChannels() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager manager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager == null) return;

        NotificationChannel alerts = new NotificationChannel(
                CHANNEL_ALERTS, "Trade & P2P alerts", NotificationManager.IMPORTANCE_HIGH);
        alerts.setDescription("P2P buy/sell requests and account alerts");
        alerts.enableVibration(true);
        manager.createNotificationChannel(alerts);

        // Every P2P event after the new-order popup (payment sent, accept,
        // release, chat, ...) is shown here so it never rings the device.
        NotificationChannel silent = new NotificationChannel(
                CHANNEL_SILENT, "P2P updates (silent)", NotificationManager.IMPORTANCE_LOW);
        silent.setDescription("Order updates that do not play a sound");
        silent.enableVibration(false);
        silent.setShowBadge(false);
        manager.createNotificationChannel(silent);

        NotificationChannel service = new NotificationChannel(
                CHANNEL_SERVICE, "Background alerts service", NotificationManager.IMPORTANCE_LOW);
        service.setDescription("Keeps Nepefy alerts arriving while the app is closed");
        service.setShowBadge(false);
        manager.createNotificationChannel(service);
    }

    private Notification buildServiceNotification() {
        Intent intent = new Intent(this, MainActivity.class);
        intent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) flags |= PendingIntent.FLAG_IMMUTABLE;
        PendingIntent pending = PendingIntent.getActivity(this, 0, intent, flags);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            return new Notification.Builder(this, CHANNEL_SERVICE)
                    .setContentTitle("P2P alerts active")
                    .setContentText("Keeping Nepefy trade alerts ready")
                    .setSmallIcon(R.drawable.ic_stat_nepefy)
                    .setOngoing(true)
                    .setContentIntent(pending)
                    .build();
        }
        return new Notification.Builder(this)
                .setContentTitle("P2P alerts active")
                .setContentText("Keeping Nepefy trade alerts ready")
                .setSmallIcon(R.drawable.ic_stat_nepefy)
                .setOngoing(true)
                .setContentIntent(pending)
                .build();
    }

    static void postNativeNotification(Context context, String id, String title, String message, String linkTab) {
        if (context == null) return;
        SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        Set<String> seen = new HashSet<>(prefs.getStringSet(KEY_SEEN_IDS, new HashSet<String>()));
        if (id != null && !id.isEmpty()) {
            if (seen.contains(id)) return;
            seen.add(id);
            if (seen.size() > MAX_SEEN) {
                seen = new HashSet<>();
                seen.add(id);
            }
            prefs.edit().putStringSet(KEY_SEEN_IDS, seen).apply();
        }
        String safeTitle = (title == null || title.trim().isEmpty()) ? "Nepefy Exchange" : title.trim();
        String safeMessage = message == null ? "" : message;
        String safeLink = linkTab == null ? "" : linkTab.trim();

        Intent intent = new Intent(context, MainActivity.class);
        intent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        if (id != null && !id.isEmpty()) intent.putExtra("notification_id", id);
        if (!safeLink.isEmpty()) intent.putExtra("link_tab", safeLink);

        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) flags |= PendingIntent.FLAG_IMMUTABLE;
        int requestCode = (id == null || id.isEmpty())
                ? (int) (System.currentTimeMillis() & 0x7fffffff)
                : (id.hashCode() & 0x7fffffff);
        PendingIntent pending = PendingIntent.getActivity(context, requestCode, intent, flags);

        NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager == null) return;

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel alerts = new NotificationChannel(
                    CHANNEL_ALERTS, "Trade & P2P alerts", NotificationManager.IMPORTANCE_HIGH);
            alerts.setDescription("Send, receive, P2P, subscription and account alerts");
            alerts.enableVibration(true);
            manager.createNotificationChannel(alerts);

            Notification notification = new Notification.Builder(context, CHANNEL_ALERTS)
                    .setContentTitle(safeTitle)
                    .setContentText(safeMessage)
                    .setStyle(new Notification.BigTextStyle().bigText(safeMessage))
                    .setSmallIcon(R.drawable.ic_stat_nepefy)
                    .setLargeIcon(BitmapFactory.decodeResource(context.getResources(), R.mipmap.ic_launcher))
                    .setColor(0xFFF0B90B)
                    .setAutoCancel(true)
                    .setContentIntent(pending)
                    .build();
            manager.notify(requestCode, notification);
        } else {
            Notification notification = new Notification.Builder(context)
                    .setContentTitle(safeTitle)
                    .setContentText(safeMessage)
                    .setStyle(new Notification.BigTextStyle().bigText(safeMessage))
                    .setSmallIcon(R.drawable.ic_stat_nepefy)
                    .setLargeIcon(BitmapFactory.decodeResource(context.getResources(), R.mipmap.ic_launcher))
                    .setColor(0xFFF0B90B)
                    .setAutoCancel(true)
                    .setDefaults(Notification.DEFAULT_ALL)
                    .setContentIntent(pending)
                    .build();
            manager.notify(requestCode, notification);
        }
    }

    /**
     * All trade, send, receive, P2P, and subscription alerts ring on Android
     * just like on desktop.
     */
    private static boolean isSilentP2PAlert(JSONObject row) {
        return false;
    }

    private static String normalize(String raw) {
        String value = raw == null ? "" : raw.trim();
        while (value.endsWith("/")) value = value.substring(0, value.length() - 1);
        return value;
    }
}
