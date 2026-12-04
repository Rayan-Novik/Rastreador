package com.rastreador.gps;

import android.Manifest;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.graphics.Matrix;
import android.media.ExifInterface;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.View;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;

import com.google.android.material.textfield.TextInputEditText;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.InputStream;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;

public class CatracaFacialActivity extends AppCompatActivity {

    private static final int REQ_CAMERA_PERMISSION = 3001;
    private static final int REQ_TAKE_PHOTO = 3002;
    private static final int REQ_PICK_GALLERY = 3003;

    private static final MediaType JSON_TYPE = MediaType.parse("application/json; charset=utf-8");

    private SharedPreferences gpsPrefs;
    private OkHttpClient httpClient;
    private ExecutorService executor;

    private TextView tvHubBadge;
    private TextView tvPeripheralsInfo;
    private TextInputEditText etCatracaServerUrl;
    private ImageView ivFacePreview;
    private TextView tvPhotoHint;
    private TextInputEditText etClientName;
    private TextInputEditText etClientDoc;
    private TextInputEditText etClientNotes;

    private LinearLayout layoutVisor;
    private TextView tvVisorTitle;
    private TextView tvVisorDetail;

    private File currentPhotoFile;
    private String capturedBase64Jpeg = "";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_catraca_facial);

        gpsPrefs = getSharedPreferences("gps_prefs", MODE_PRIVATE);
        executor = Executors.newSingleThreadExecutor();
        httpClient = new OkHttpClient.Builder()
                .connectTimeout(12, TimeUnit.SECONDS)
                .readTimeout(25, TimeUnit.SECONDS)
                .writeTimeout(25, TimeUnit.SECONDS)
                .build();

        bindViews();

        String savedUrl = gpsPrefs.getString("server_url", "http://169.58.140.109:6548");
        etCatracaServerUrl.setText(savedUrl);

        setupListeners();
        refreshServerStatus();
    }

    private void bindViews() {
        tvHubBadge = findViewById(R.id.tvHubBadge);
        tvPeripheralsInfo = findViewById(R.id.tvPeripheralsInfo);
        etCatracaServerUrl = findViewById(R.id.etCatracaServerUrl);
        ivFacePreview = findViewById(R.id.ivFacePreview);
        tvPhotoHint = findViewById(R.id.tvPhotoHint);
        etClientName = findViewById(R.id.etClientName);
        etClientDoc = findViewById(R.id.etClientDoc);
        etClientNotes = findViewById(R.id.etClientNotes);

        layoutVisor = findViewById(R.id.layoutVisor);
        tvVisorTitle = findViewById(R.id.tvVisorTitle);
        tvVisorDetail = findViewById(R.id.tvVisorDetail);
    }

    private void setupListeners() {
        findViewById(R.id.btnBack).setOnClickListener(v -> finish());
        findViewById(R.id.btnRefreshStatus).setOnClickListener(v -> {
            saveServerUrl();
            refreshServerStatus();
        });
        findViewById(R.id.btnTakePhoto).setOnClickListener(v -> requestCameraAndCapture());
        findViewById(R.id.btnPickGallery).setOnClickListener(v -> openGalleryPicker());
        findViewById(R.id.btnRegisterFace).setOnClickListener(v -> sendFaceToWebServer());
    }

    private String getServerBaseUrl() {
        String raw = etCatracaServerUrl.getText() != null
                ? etCatracaServerUrl.getText().toString().trim()
                : "http://169.58.140.109:6548";
        if (raw.isEmpty()) {
            raw = "http://169.58.140.109:6548";
        }
        if (!raw.startsWith("http://") && !raw.startsWith("https://")) {
            raw = "http://" + raw;
        }
        while (raw.endsWith("/")) {
            raw = raw.substring(0, raw.length() - 1);
        }
        return raw;
    }

    private void saveServerUrl() {
        gpsPrefs.edit().putString("server_url", getServerBaseUrl()).apply();
    }

    private void setVisor(String mode, String title, String detail) {
        runOnUiThread(() -> {
            tvVisorTitle.setText(title);
            tvVisorDetail.setText(detail);
            if ("ok".equals(mode)) {
                layoutVisor.setBackgroundColor(Color.parseColor("#064E3B"));
                tvVisorTitle.setTextColor(Color.parseColor("#34D399"));
                tvVisorDetail.setTextColor(Color.parseColor("#E2E8F0"));
            } else if ("error".equals(mode)) {
                layoutVisor.setBackgroundColor(Color.parseColor("#7F1D1D"));
                tvVisorTitle.setTextColor(Color.parseColor("#FCA5A5"));
                tvVisorDetail.setTextColor(Color.parseColor("#FEE2E2"));
            } else {
                layoutVisor.setBackgroundColor(Color.parseColor("#0B1120"));
                tvVisorTitle.setTextColor(Color.parseColor("#F8FAFC"));
                tvVisorDetail.setTextColor(Color.parseColor("#94A3B8"));
            }
        });
    }

    private void showToast(final String message) {
        runOnUiThread(() -> Toast.makeText(CatracaFacialActivity.this, message, Toast.LENGTH_LONG).show());
    }

    // --- CÂMERA NATIVA E GALERIA ---

    private void requestCameraAndCapture() {
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            ActivityCompat.requestPermissions(this, new String[]{Manifest.permission.CAMERA}, REQ_CAMERA_PERMISSION);
            return;
        }
        launchCameraIntent();
    }

    private void launchCameraIntent() {
        try {
            File cacheDir = new File(getCacheDir(), "faces");
            if (!cacheDir.exists()) {
                //noinspection ResultOfMethodCallIgnored
                cacheDir.mkdirs();
            }
            currentPhotoFile = new File(cacheDir, "face_capture_" + System.currentTimeMillis() + ".jpg");
            Uri photoUri = FileProvider.getUriForFile(
                    this,
                    getPackageName() + ".fileprovider",
                    currentPhotoFile
            );

            Intent takeIntent = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
            takeIntent.putExtra(MediaStore.EXTRA_OUTPUT, photoUri);
            takeIntent.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            startActivityForResult(takeIntent, REQ_TAKE_PHOTO);
        } catch (Exception e) {
            showToast("Erro ao abrir camera: " + e.getMessage());
        }
    }

    private void openGalleryPicker() {
        try {
            Intent pickIntent = new Intent(Intent.ACTION_GET_CONTENT);
            pickIntent.setType("image/*");
            startActivityForResult(Intent.createChooser(pickIntent, "Selecionar foto do rosto"), REQ_PICK_GALLERY);
        } catch (Exception e) {
            showToast("Erro ao abrir galeria: " + e.getMessage());
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, @NonNull String[] permissions, @NonNull int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQ_CAMERA_PERMISSION) {
            if (grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
                launchCameraIntent();
            } else {
                showToast("Permissao de camera necessaria para tirar a foto.");
            }
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, @Nullable Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (resultCode != RESULT_OK) {
            return;
        }

        if (requestCode == REQ_TAKE_PHOTO && currentPhotoFile != null && currentPhotoFile.exists()) {
            processCapturedFile(currentPhotoFile);
        } else if (requestCode == REQ_PICK_GALLERY && data != null && data.getData() != null) {
            processGalleryUri(data.getData());
        }
    }

    private void processCapturedFile(File file) {
        executor.execute(() -> {
            try {
                Bitmap raw = BitmapFactory.decodeFile(file.getAbsolutePath());
                if (raw == null) {
                    showToast("Nao foi possivel ler a foto capturada.");
                    return;
                }
                Bitmap rotated = applyExifRotationFromFile(raw, file.getAbsolutePath());
                finalizeBitmapForUpload(rotated);
            } catch (Exception e) {
                showToast("Erro ao processar foto: " + e.getMessage());
            }
        });
    }

    private void processGalleryUri(Uri uri) {
        executor.execute(() -> {
            try (InputStream is = getContentResolver().openInputStream(uri)) {
                Bitmap raw = BitmapFactory.decodeStream(is);
                if (raw == null) {
                    showToast("Nao foi possivel abrir a imagem selecionada.");
                    return;
                }
                Bitmap rotated = applyExifRotationFromUri(raw, uri);
                finalizeBitmapForUpload(rotated);
            } catch (Exception e) {
                showToast("Erro ao carregar imagem: " + e.getMessage());
            }
        });
    }

    private Bitmap applyExifRotationFromFile(Bitmap src, String filePath) {
        try {
            ExifInterface exif = new ExifInterface(filePath);
            int orientation = exif.getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL);
            return rotateBitmap(src, orientation);
        } catch (Exception ignored) {
            return src;
        }
    }

    private Bitmap applyExifRotationFromUri(Bitmap src, Uri uri) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            try (InputStream is = getContentResolver().openInputStream(uri)) {
                if (is != null) {
                    ExifInterface exif = new ExifInterface(is);
                    int orientation = exif.getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL);
                    return rotateBitmap(src, orientation);
                }
            } catch (Exception ignored) {
            }
        }
        return src;
    }

    private Bitmap rotateBitmap(Bitmap src, int orientation) {
        int degrees = 0;
        if (orientation == ExifInterface.ORIENTATION_ROTATE_90) degrees = 90;
        else if (orientation == ExifInterface.ORIENTATION_ROTATE_180) degrees = 180;
        else if (orientation == ExifInterface.ORIENTATION_ROTATE_270) degrees = 270;

        if (degrees == 0) return src;

        Matrix matrix = new Matrix();
        matrix.postRotate(degrees);
        Bitmap rotated = Bitmap.createBitmap(src, 0, 0, src.getWidth(), src.getHeight(), matrix, true);
        if (rotated != src) {
            src.recycle();
        }
        return rotated;
    }

    private void finalizeBitmapForUpload(Bitmap bitmap) {
        int maxDim = 1024;
        int w = bitmap.getWidth();
        int h = bitmap.getHeight();
        Bitmap scaled = bitmap;

        if (w > maxDim || h > maxDim) {
            float ratio = Math.min((float) maxDim / w, (float) maxDim / h);
            int nw = Math.round(w * ratio);
            int nh = Math.round(h * ratio);
            scaled = Bitmap.createScaledBitmap(bitmap, nw, nh, true);
            if (scaled != bitmap) {
                bitmap.recycle();
            }
        }

        ByteArrayOutputStream baos = new ByteArrayOutputStream();
        scaled.compress(Bitmap.CompressFormat.JPEG, 86, baos);
        byte[] jpegBytes = baos.toByteArray();
        capturedBase64Jpeg = "data:image/jpeg;base64," + Base64.encodeToString(jpegBytes, Base64.NO_WRAP);

        final Bitmap previewBmp = scaled;
        final int kb = Math.max(1, jpegBytes.length / 1024);
        runOnUiThread(() -> {
            ivFacePreview.setImageBitmap(previewBmp);
            ivFacePreview.setVisibility(View.VISIBLE);
            tvPhotoHint.setVisibility(View.GONE);
            setVisor("neutral", "FOTO PRONTA (" + kb + " KB)",
                    "Toque em ENVIAR ROSTO PARA O PAINEL WEB para exibir no navegador.");
        });
    }

    // --- COMUNICAÇÃO COM O SERVIDOR DO SIMPLES PROJETO ---

    private void refreshServerStatus() {
        final String baseUrl = getServerBaseUrl();
        runOnUiThread(() -> {
            tvHubBadge.setText("STATUS: CONECTANDO...");
            tvHubBadge.setTextColor(Color.parseColor("#94A3B8"));
        });

        executor.execute(() -> {
            try {
                Request req = new Request.Builder()
                        .url(baseUrl + "/api/faces")
                        .get()
                        .build();

                try (Response resp = httpClient.newCall(req).execute()) {
                    if (!resp.isSuccessful() || resp.body() == null) {
                        throw new Exception("HTTP " + resp.code());
                    }
                    JSONObject json = new JSONObject(resp.body().string());
                    final int count = json.optInt("count", 0);

                    runOnUiThread(() -> {
                        tvHubBadge.setText("STATUS: ONLINE (" + baseUrl + ")");
                        tvHubBadge.setTextColor(Color.parseColor("#22C55E"));
                        tvPeripheralsInfo.setText("Rostos salvos no painel web: " + count);
                    });
                }
            } catch (Exception e) {
                runOnUiThread(() -> {
                    tvHubBadge.setText("STATUS: SEM CONEXAO COM O SERVIDOR");
                    tvHubBadge.setTextColor(Color.parseColor("#F43F5E"));
                    tvPeripheralsInfo.setText("Erro: " + e.getMessage());
                });
            }
        });
    }

    private void sendFaceToWebServer() {
        if (capturedBase64Jpeg == null || capturedBase64Jpeg.isEmpty()) {
            showToast("Tire uma foto pela camera ou escolha uma imagem primeiro.");
            return;
        }
        saveServerUrl();
        final String baseUrl = getServerBaseUrl();
        final String name = etClientName.getText() != null ? etClientName.getText().toString().trim() : "";
        final String doc = etClientDoc.getText() != null ? etClientDoc.getText().toString().trim() : "";
        final String notes = etClientNotes.getText() != null ? etClientNotes.getText().toString().trim() : "";
        final String deviceId = gpsPrefs.getString("device_id", "apk_android");
        final String deviceName = gpsPrefs.getString("device_name", "Celular APK");

        setVisor("neutral", "ENVIANDO FOTO...", "Transmitindo rosto para " + baseUrl + "...");

        executor.execute(() -> {
            try {
                JSONObject body = new JSONObject();
                body.put("deviceId", deviceId);
                body.put("deviceName", deviceName);
                body.put("name", name);
                body.put("document", doc);
                body.put("notes", notes);
                body.put("image_base64", capturedBase64Jpeg);

                RequestBody reqBody = RequestBody.create(body.toString(), JSON_TYPE);
                Request req = new Request.Builder()
                        .url(baseUrl + "/api/faces")
                        .post(reqBody)
                        .build();

                try (Response resp = httpClient.newCall(req).execute()) {
                    String respStr = resp.body() != null ? resp.body().string() : "{}";
                    JSONObject json = new JSONObject(respStr);
                    boolean ok = json.optBoolean("success", false);
                    String msg = json.optString("message", json.optString("error", "Erro desconhecido"));

                    if (!ok) {
                        setVisor("error", "FALHA NO ENVIO", msg);
                        showToast(msg);
                        return;
                    }

                    JSONObject face = json.optJSONObject("face");
                    String savedName = face != null ? face.optString("name", name) : name;

                    runOnUiThread(() -> {
                        etClientName.setText("");
                        etClientDoc.setText("");
                        etClientNotes.setText("");
                    });

                    setVisor("ok", "ROSTO ENVIADO COM SUCESSO",
                            "Pessoa: " + savedName + "\nJa disponivel em tempo real no painel web (" + baseUrl + ").");
                    showToast("Rosto enviado! Ja aparece no painel web.");
                    refreshServerStatus();
                }
            } catch (Exception e) {
                setVisor("error", "ERRO DE CONEXAO", e.getMessage());
                showToast("Falha ao enviar: " + e.getMessage());
            }
        });
    }

    @Override
    protected void onDestroy() {
        super.onDestroy();
        if (executor != null) {
            executor.shutdownNow();
        }
    }
}
