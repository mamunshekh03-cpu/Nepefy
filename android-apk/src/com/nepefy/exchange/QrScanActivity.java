package com.nepefy.exchange;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.hardware.Camera;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.SurfaceHolder;
import android.view.SurfaceView;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.TextView;
import android.widget.Toast;

import com.google.zxing.BinaryBitmap;
import com.google.zxing.DecodeHintType;
import com.google.zxing.MultiFormatReader;
import com.google.zxing.PlanarYUVLuminanceSource;
import com.google.zxing.Result;
import com.google.zxing.common.HybridBinarizer;

import java.util.EnumMap;
import java.util.List;
import java.util.Map;

// নেটিভ ক্যামেরা দিয়ে লাইভ QR স্ক্যান (ZXing)। WebView-এর getUserMedia HTTP LAN-এ কাজ করে না,
// তাই APK-তে এই অ্যাক্টিভিটি ব্যবহৃত হয়।
public class QrScanActivity extends Activity implements Camera.PreviewCallback, SurfaceHolder.Callback {

    public static final String EXTRA_RESULT = "qr_result";
    private static final String BACKGROUND = "#111319";
    private static final String ACCENT = "#F0B90B";

    private Camera camera;
    private SurfaceView surfaceView;
    private SurfaceHolder surfaceHolder;
    private final MultiFormatReader reader = new MultiFormatReader();
    private final Handler uiHandler = new Handler(Looper.getMainLooper());
    private boolean hasSurface = false;
    private boolean decoding = false;
    private boolean finished = false;
    private int cameraId = -1;
    private FrameLayout frameOverlay;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        requestWindowFeature(Window.FEATURE_NO_TITLE);

        Map<DecodeHintType, Object> hints = new EnumMap<>(DecodeHintType.class);
        hints.put(DecodeHintType.POSSIBLE_FORMATS, java.util.Collections.singletonList(com.google.zxing.BarcodeFormat.QR_CODE));
        hints.put(DecodeHintType.TRY_HARDER, Boolean.TRUE);
        reader.setHints(hints);

        Window window = getWindow();
        window.setStatusBarColor(Color.parseColor(BACKGROUND));
        window.setNavigationBarColor(Color.parseColor(BACKGROUND));

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor(BACKGROUND));

        surfaceView = new SurfaceView(this);
        root.addView(surfaceView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT));

        // স্ক্যান ফ্রেম ওভারলে
        frameOverlay = new FrameLayout(this);
        FrameLayout.LayoutParams overlayParams = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT);
        root.addView(frameOverlay, overlayParams);

        // কেন্দ্রীয় স্ক্যান বক্স
        View box = new View(this);
        int boxSize = (int) (getResources().getDisplayMetrics().density * 220);
        FrameLayout.LayoutParams boxParams = new FrameLayout.LayoutParams(boxSize, boxSize);
        boxParams.gravity = android.view.Gravity.CENTER;
        box.setBackgroundResource(0);
        box.setBackgroundColor(Color.TRANSPARENT);
        frameOverlay.addView(box, boxParams);

        // টপ হেডার
        TextView header = new TextView(this);
        header.setText("Scan QR Code");
        header.setTextColor(Color.parseColor("#E2E2EA"));
        header.setTextSize(16);
        header.setTypeface(null, android.graphics.Typeface.BOLD);
        FrameLayout.LayoutParams headerParams = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        headerParams.gravity = android.view.Gravity.TOP | android.view.Gravity.CENTER_HORIZONTAL;
        headerParams.topMargin = (int) (getResources().getDisplayMetrics().density * 28);
        frameOverlay.addView(header, headerParams);

        // হিন্ট টেক্সট
        TextView hint = new TextView(this);
        hint.setText("Point your camera at the QR code on the device you want to sign in.");
        hint.setTextColor(Color.parseColor("#9B8F79"));
        hint.setTextSize(12);
        hint.setGravity(android.view.Gravity.CENTER);
        FrameLayout.LayoutParams hintParams = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        hintParams.gravity = android.view.Gravity.BOTTOM | android.view.Gravity.CENTER_HORIZONTAL;
        hintParams.bottomMargin = (int) (getResources().getDisplayMetrics().density * 72);
        hintParams.leftMargin = (int) (getResources().getDisplayMetrics().density * 32);
        hintParams.rightMargin = (int) (getResources().getDisplayMetrics().density * 32);
        frameOverlay.addView(hint, hintParams);

        // ক্লোজ বাটন
        ImageView close = new ImageView(this);
        close.setImageResource(android.R.drawable.ic_menu_close_clear_cancel);
        close.setColorFilter(Color.parseColor("#E2E2EA"));
        close.setPadding(16, 16, 16, 16);
        FrameLayout.LayoutParams closeParams = new FrameLayout.LayoutParams(
                (int) (getResources().getDisplayMetrics().density * 44),
                (int) (getResources().getDisplayMetrics().density * 44));
        closeParams.gravity = android.view.Gravity.TOP | android.view.Gravity.START;
        closeParams.topMargin = (int) (getResources().getDisplayMetrics().density * 16);
        closeParams.leftMargin = (int) (getResources().getDisplayMetrics().density * 12);
        frameOverlay.addView(close, closeParams);
        close.setOnClickListener(v -> finishCancelled());

        setContentView(root);

        surfaceHolder = surfaceView.getHolder();
        surfaceHolder.addCallback(this);
    }

    @Override
    public void surfaceCreated(SurfaceHolder holder) {
        hasSurface = true;
        openCamera();
    }

    @Override
    public void surfaceChanged(SurfaceHolder holder, int format, int width, int height) {
        // no-op
    }

    @Override
    public void surfaceDestroyed(SurfaceHolder holder) {
        hasSurface = false;
    }

    private void openCamera() {
        if (camera != null) return;
        try {
            cameraId = findBackCamera();
            if (cameraId < 0) {
                Toast.makeText(this, "No back camera available", Toast.LENGTH_LONG).show();
                finishCancelled();
                return;
            }
            camera = Camera.open(cameraId);
            Camera.Parameters params = camera.getParameters();
            List<Camera.Size> sizes = params.getSupportedPreviewSizes();
            if (sizes != null && !sizes.isEmpty()) {
                Camera.Size best = pickOptimalPreviewSize(sizes, 1280, 720);
                if (best != null) {
                    params.setPreviewSize(best.width, best.height);
                }
            }
            List<String> focusModes = params.getSupportedFocusModes();
            if (focusModes != null && focusModes.contains(Camera.Parameters.FOCUS_MODE_CONTINUOUS_PICTURE)) {
                params.setFocusMode(Camera.Parameters.FOCUS_MODE_CONTINUOUS_PICTURE);
            } else if (focusModes != null && focusModes.contains(Camera.Parameters.FOCUS_MODE_AUTO)) {
                params.setFocusMode(Camera.Parameters.FOCUS_MODE_AUTO);
            }
            camera.setParameters(params);
            camera.setDisplayOrientation(90);
            camera.setPreviewDisplay(surfaceHolder);
            camera.setPreviewCallback(this);
            camera.startPreview();
        } catch (Exception e) {
            Toast.makeText(this, "Unable to access camera", Toast.LENGTH_LONG).show();
            finishCancelled();
        }
    }

    private int findBackCamera() {
        int count = Camera.getNumberOfCameras();
        Camera.CameraInfo info = new Camera.CameraInfo();
        for (int i = 0; i < count; i++) {
            Camera.getCameraInfo(i, info);
            if (info.facing == Camera.CameraInfo.CAMERA_FACING_BACK) {
                return i;
            }
        }
        return count > 0 ? 0 : -1;
    }

    private Camera.Size pickOptimalPreviewSize(List<Camera.Size> sizes, int targetWidth, int targetHeight) {
        Camera.Size best = null;
        double targetRatio = (double) targetHeight / targetWidth;
        double minDiff = Double.MAX_VALUE;
        for (Camera.Size size : sizes) {
            double ratio = (double) size.width / size.height;
            double diff = Math.abs(ratio - targetRatio);
            if (diff < minDiff) {
                minDiff = diff;
                best = size;
            }
        }
        if (best == null) best = sizes.get(0);
        return best;
    }

    @Override
    public void onPreviewFrame(byte[] data, Camera cam) {
        if (finished || decoding || data == null) return;
        Camera.Size size;
        try {
            size = cam.getParameters().getPreviewSize();
        } catch (Exception e) {
            return;
        }
        decoding = true;
        new Thread(() -> {
            try {
                PlanarYUVLuminanceSource source = new PlanarYUVLuminanceSource(
                        data, size.width, size.height, 0, 0, size.width, size.height, false);
                BinaryBitmap bitmap = new BinaryBitmap(new HybridBinarizer(source));
                Result result = reader.decode(bitmap);
                if (result != null) {
                    final String text = result.getText();
                    uiHandler.post(() -> onQrDetected(text));
                }
            } catch (Exception ignored) {
                // decode ব্যর্থ হলে পরবর্তী ফ্রেমে আবার চেষ্টা করবে।
            } finally {
                uiHandler.post(() -> decoding = false);
            }
        }).start();
    }

    private void onQrDetected(String text) {
        if (finished) return;
        finished = true;
        releaseCamera();
        Intent result = new Intent();
        result.putExtra(EXTRA_RESULT, text);
        setResult(RESULT_OK, result);
        finish();
    }

    private void finishCancelled() {
        if (finished) return;
        finished = true;
        releaseCamera();
        setResult(RESULT_CANCELED);
        finish();
    }

    private void releaseCamera() {
        if (camera != null) {
            try {
                camera.setPreviewCallback(null);
                camera.stopPreview();
            } catch (Exception ignored) {
            }
            try {
                camera.release();
            } catch (Exception ignored) {
            }
            camera = null;
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (hasSurface) openCamera();
    }

    @Override
    protected void onPause() {
        releaseCamera();
        super.onPause();
    }

    @Override
    public void onBackPressed() {
        finishCancelled();
    }

    @Override
    protected void onDestroy() {
        releaseCamera();
        super.onDestroy();
    }
}
