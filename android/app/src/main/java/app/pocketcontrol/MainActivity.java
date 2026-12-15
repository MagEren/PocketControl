package app.pocketcontrol;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.ProgressDialog;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.os.Build;
import android.net.Uri;
import android.provider.Settings;
import android.view.Gravity;
import android.view.View;
import android.view.Window;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import androidx.core.content.FileProvider;
import com.google.mlkit.vision.barcode.common.Barcode;
import com.google.mlkit.vision.codescanner.GmsBarcodeScannerOptions;
import com.google.mlkit.vision.codescanner.GmsBarcodeScanning;

import org.json.JSONObject;

import java.net.HttpURLConnection;
import java.net.URL;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.security.MessageDigest;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.net.SocketTimeoutException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

public class MainActivity extends Activity {
    private static final int BG = Color.rgb(17, 20, 17);
    private static final int PANEL = Color.rgb(25, 30, 26);
    private static final int GREEN = Color.rgb(184, 243, 123);
    private static final int TEXT = Color.rgb(240, 243, 238);
    private static final int MUTED = Color.rgb(145, 156, 146);
    private static final String PREFS = "pocketcontrol.mobile";
    private static final String SERVER_KEY = "server_url";
    private static final int REQUEST_INSTALL_PERMISSION = 74;

    private SharedPreferences preferences;
    private FrameLayout root;
    private WebView webView;
    private ProgressBar progress;
    private File pendingUpdateApk;
    private TextView setupMessage;
    private Button setupDiscoverButton;
    private boolean discoveryRunning;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        preferences = getSharedPreferences(PREFS, MODE_PRIVATE);
        Window window = getWindow();
        window.setStatusBarColor(BG);
        window.setNavigationBarColor(BG);
        window.getDecorView().setSystemUiVisibility(0);
        String saved = preferences.getString(SERVER_KEY, null);
        if (saved == null) showSetup(null);
        else {
            showSetup("Bilgisayar aranıyor…");
            reconnectSavedOrDiscover(saved);
        }
    }

    private int dp(float value) { return (int) (value * getResources().getDisplayMetrics().density + 0.5f); }

    private GradientDrawable rounded(int color, int stroke, int radius) {
        GradientDrawable shape = new GradientDrawable();
        shape.setColor(color);
        shape.setCornerRadius(dp(radius));
        if (stroke != 0) shape.setStroke(dp(1), stroke);
        return shape;
    }

    private TextView text(String value, int size, int color, boolean bold) {
        TextView view = new TextView(this);
        view.setText(value);
        view.setTextSize(size);
        view.setTextColor(color);
        if (bold) view.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        return view;
    }

    private Button button(String label) {
        Button button = new Button(this);
        button.setText(label);
        button.setTextSize(14);
        button.setTextColor(BG);
        button.setAllCaps(false);
        button.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        button.setBackground(rounded(GREEN, 0, 8));
        button.setPadding(dp(16), dp(8), dp(16), dp(8));
        return button;
    }

    private void showSetup(String error) {
        if (webView != null) { webView.stopLoading(); webView.destroy(); webView = null; }
        root = new FrameLayout(this);
        root.setBackgroundColor(BG);
        LinearLayout page = new LinearLayout(this);
        page.setOrientation(LinearLayout.VERTICAL);
        page.setPadding(dp(24), dp(30), dp(24), dp(24));

        TextView mark = text("▦  pocketcontrol", 18, TEXT, true);
        page.addView(mark, new LinearLayout.LayoutParams(-1, -2));
        TextView eyebrow = text("ANDROID · YEREL BAĞLANTI", 10, GREEN, true);
        eyebrow.setLetterSpacing(.12f);
        LinearLayout.LayoutParams eyebrowParams = new LinearLayout.LayoutParams(-1, -2);
        eyebrowParams.topMargin = dp(34);
        page.addView(eyebrow, eyebrowParams);
        TextView title = text("Kontrol panelin\ncebine gelsin.", 30, TEXT, true);
        title.setLineSpacing(dp(2), 1f);
        LinearLayout.LayoutParams titleParams = new LinearLayout.LayoutParams(-1, -2);
        titleParams.topMargin = dp(12);
        page.addView(title, titleParams);
        TextView description = text("QR kodunu tarayarak bilgisayara bağlan veya aynı Wi-Fi ağında otomatik aramayı dene.", 14, MUTED, false);
        description.setLineSpacing(dp(4), 1f);
        LinearLayout.LayoutParams descriptionParams = new LinearLayout.LayoutParams(-1, -2);
        descriptionParams.topMargin = dp(12);
        page.addView(description, descriptionParams);

        Button discover = button("Bilgisayarı bul ve bağlan");
        LinearLayout.LayoutParams discoverParams = new LinearLayout.LayoutParams(-1, dp(52));
        discoverParams.topMargin = dp(24);
        page.addView(discover, discoverParams);
        setupDiscoverButton = discover;

        Button scanQr = new Button(this);
        scanQr.setText("QR kodu tara"); scanQr.setTextSize(13); scanQr.setTextColor(GREEN); scanQr.setAllCaps(false);
        scanQr.setBackground(rounded(PANEL, Color.rgb(57, 67, 59), 8));
        LinearLayout.LayoutParams scanParams = new LinearLayout.LayoutParams(-1, dp(48));
        scanParams.topMargin = dp(9);
        page.addView(scanQr, scanParams);

        Button updateButton = new Button(this);
        updateButton.setText("Güncellemeleri denetle"); updateButton.setTextSize(12); updateButton.setTextColor(GREEN); updateButton.setAllCaps(false);
        updateButton.setBackgroundColor(Color.TRANSPARENT);
        LinearLayout.LayoutParams updateParams = new LinearLayout.LayoutParams(-1, dp(44));
        updateParams.topMargin = dp(4);
        page.addView(updateButton, updateParams);

        Button manualToggle = new Button(this);
        manualToggle.setText("Adresle elle bağlan"); manualToggle.setTextSize(12); manualToggle.setTextColor(MUTED); manualToggle.setAllCaps(false);
        manualToggle.setBackgroundColor(Color.TRANSPARENT);
        LinearLayout.LayoutParams manualToggleParams = new LinearLayout.LayoutParams(-1, dp(42));
        manualToggleParams.topMargin = dp(4);
        page.addView(manualToggle, manualToggleParams);
        LinearLayout manual = new LinearLayout(this);
        manual.setOrientation(LinearLayout.VERTICAL);
        manual.setVisibility(View.GONE);
        page.addView(manual, new LinearLayout.LayoutParams(-1, -2));

        TextView fieldLabel = text("BİLGİSAYAR ADRESİ", 10, MUTED, true);
        LinearLayout.LayoutParams fieldLabelParams = new LinearLayout.LayoutParams(-1, -2);
        fieldLabelParams.topMargin = dp(12);
        manual.addView(fieldLabel, fieldLabelParams);
        EditText address = new EditText(this);
        address.setSingleLine(true);
        address.setText(preferences.getString(SERVER_KEY, ""));
        address.setTextSize(15);
        address.setTextColor(TEXT);
        address.setHintTextColor(Color.rgb(103, 114, 105));
        address.setHint("http://192.168.1.20:4173");
        address.setInputType(android.text.InputType.TYPE_CLASS_TEXT | android.text.InputType.TYPE_TEXT_VARIATION_URI);
        address.setImeOptions(android.view.inputmethod.EditorInfo.IME_ACTION_GO);
        address.setPadding(dp(14), dp(12), dp(14), dp(12));
        address.setBackground(rounded(PANEL, Color.rgb(57, 67, 59), 7));
        LinearLayout.LayoutParams addressParams = new LinearLayout.LayoutParams(-1, dp(52));
        addressParams.topMargin = dp(9);
        manual.addView(address, addressParams);

        TextView help = text("Örnek: http://192.168.1.105:4173", 11, MUTED, false);
        help.setLineSpacing(dp(3), 1f);
        LinearLayout.LayoutParams helpParams = new LinearLayout.LayoutParams(-1, -2);
        helpParams.topMargin = dp(10);
        manual.addView(help, helpParams);
        TextView message = text(error == null ? "" : error, 12, Color.rgb(255, 160, 145), false);
        LinearLayout.LayoutParams messageParams = new LinearLayout.LayoutParams(-1, -2);
        messageParams.topMargin = dp(10);
        page.addView(message, messageParams);
        setupMessage = message;
        updateButton.setOnClickListener(v -> checkForUpdateFromSetup(updateButton, address, message));
        Button connect = button("Bağlantıyı dene");
        LinearLayout.LayoutParams connectParams = new LinearLayout.LayoutParams(-1, dp(52));
        connectParams.topMargin = dp(16);
        manual.addView(connect, connectParams);
        manualToggle.setOnClickListener(v -> {
            boolean open = manual.getVisibility() != View.VISIBLE;
            manual.setVisibility(open ? View.VISIBLE : View.GONE);
            manualToggle.setText(open ? "Elle bağlantıyı kapat" : "Adresle elle bağlan");
        });
        discover.setOnClickListener(v -> findAndConnect(discover, message));
        connect.setOnClickListener(v -> connectToAddress(address.getText().toString(), connect, message));
        scanQr.setOnClickListener(v -> scanConnectionQr(scanQr, address, connect, message));

        TextView footer = text("PocketControl bilgisayarda açık olmalı. Windows güvenlik duvarı yerel ağ izni isteyebilir.", 10, Color.rgb(93, 104, 95), false);
        footer.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams footerParams = new LinearLayout.LayoutParams(-1, -2);
        footerParams.topMargin = dp(24);
        page.addView(footer, footerParams);

        root.addView(page, new FrameLayout.LayoutParams(-1, -1));
        setContentView(root);
        if (error == null) findAndConnect(discover, message);
    }

    private static final class DiscoveredServer {
        final String name;
        final String base;
        DiscoveredServer(String name, String base) { this.name = name; this.base = base; }
    }

    private void reconnectSavedOrDiscover(String saved) {
        new Thread(() -> {
            String result = checkServer(saved) == null ? saved : null;
            List<DiscoveredServer> servers = result == null ? discoverServers() : new ArrayList<>();
            String updateBase = result != null ? result : (servers.size() == 1 ? servers.get(0).base : null);
            JSONObject availableUpdate = updateBase == null ? null : findNewerUpdate(updateBase);
            final String connected = result;
            runOnUiThread(() -> {
                if (connected != null) {
                    preferences.edit().putString(SERVER_KEY, connected).apply(); showDashboard(connected);
                } else if (!servers.isEmpty()) selectDiscoveredServer(servers);
                else if (setupMessage != null) setupMessage.setText("Bilgisayar bulunamadı. PocketControl’ün bilgisayarda açık ve Windows güvenlik duvarında izinli olduğundan emin ol.");
                if (availableUpdate != null) showUpdateAvailable(updateBase, availableUpdate);
            });
        }).start();
    }

    private void findAndConnect(Button button, TextView message) {
        if (discoveryRunning) return;
        discoveryRunning = true; button.setEnabled(false); button.setText("Aynı Wi-Fi aranıyor…"); message.setText("Bilgisayardaki PocketControl açık olmalı.");
        new Thread(() -> {
            List<DiscoveredServer> servers = discoverServers();
            String updateBase = servers.size() == 1 ? servers.get(0).base : null;
            JSONObject availableUpdate = updateBase == null ? null : findNewerUpdate(updateBase);
            runOnUiThread(() -> {
                discoveryRunning = false; button.setEnabled(true); button.setText("Yeniden ara");
                if (servers.isEmpty()) {
                    message.setText("Bilgisayar bulunamadı. PocketControl’ü bilgisayarda açıp aynı Wi-Fi ağına bağlanın. Olmazsa Windows güvenlik duvarında yerel ağ izni verin.");
                } else selectDiscoveredServer(servers);
                if (availableUpdate != null) showUpdateAvailable(updateBase, availableUpdate);
            });
        }).start();
    }

    private List<DiscoveredServer> discoverServers() {
        Map<String, DiscoveredServer> found = new LinkedHashMap<>();
        try (DatagramSocket socket = new DatagramSocket()) {
            socket.setBroadcast(true); socket.setSoTimeout(650);
            byte[] query = "POCKETCONTROL_DISCOVER_V1".getBytes(java.nio.charset.StandardCharsets.UTF_8);
            InetAddress broadcast = InetAddress.getByName("255.255.255.255");
            for (int attempt = 0; attempt < 4; attempt++) {
                socket.send(new DatagramPacket(query, query.length, broadcast, 4174));
                long deadline = System.currentTimeMillis() + 650;
                while (System.currentTimeMillis() < deadline) {
                    byte[] data = new byte[1024]; DatagramPacket packet = new DatagramPacket(data, data.length);
                    socket.setSoTimeout((int) Math.max(100, deadline - System.currentTimeMillis()));
                    try { socket.receive(packet); } catch (SocketTimeoutException timeout) { break; }
                    try {
                        JSONObject reply = new JSONObject(new String(packet.getData(), packet.getOffset(), packet.getLength(), java.nio.charset.StandardCharsets.UTF_8));
                        if (!"pocketcontrol".equals(reply.optString("service")) || reply.optInt("version") != 1) continue;
                        String host = packet.getAddress().getHostAddress(); int port = reply.optInt("port", 4173);
                        String base = "http://" + host + ":" + port;
                        if (checkServer(base) == null) found.putIfAbsent(host + ":" + port, new DiscoveredServer(reply.optString("name", "PocketControl bilgisayarı"), base));
                    } catch (Exception ignored) { }
                }
                if (!found.isEmpty()) break;
            }
        } catch (Exception ignored) { }
        return new ArrayList<>(found.values());
    }

    private void selectDiscoveredServer(List<DiscoveredServer> servers) {
        if (servers.size() == 1) { connectToDiscoveredServer(servers.get(0)); return; }
        String[] names = new String[servers.size()];
        for (int i = 0; i < servers.size(); i++) names[i] = servers.get(i).name + "  ·  " + servers.get(i).base.replace("http://", "");
        new AlertDialog.Builder(this).setTitle("Bilgisayarını seç").setItems(names, (dialog, which) -> connectToDiscoveredServer(servers.get(which))).setNegativeButton("İptal", null).show();
    }

    private void connectToDiscoveredServer(DiscoveredServer server) {
        preferences.edit().putString(SERVER_KEY, server.base).apply();
        android.widget.Toast.makeText(this, server.name + " bağlandı.", android.widget.Toast.LENGTH_SHORT).show();
        showDashboard(server.base);
    }

    private String normalizeAddress(String value) {
        String address = value == null ? "" : value.trim().replaceAll("/+$", "");
        if (address.isEmpty()) return null;
        if (!address.matches("(?i)^https?://.*")) address = "http://" + address;
        if (!address.matches("(?i)^http://[^/:]+(?::\\d+)?$") && !address.matches("(?i)^https://[^/:]+(?::\\d+)?$")) return null;
        if (!address.matches("(?i)^https?://[^/:]+:\\d+$")) address += ":4173";
        return address;
    }

    private void connectToAddress(String value, Button connect, TextView message) {
        String url = normalizeAddress(value);
        if (url == null) { message.setText("QR kodunda veya adreste geçerli PocketControl bağlantısı bulunamadı."); return; }
        connect.setEnabled(false);
        connect.setText("Bilgisayara bağlanıyor…");
        message.setText("");
        new Thread(() -> {
            String result = checkServer(url);
            runOnUiThread(() -> {
                connect.setEnabled(true);
                connect.setText("Bağlantıyı dene");
                if (result == null) {
                    preferences.edit().putString(SERVER_KEY, url).apply();
                    showDashboard(url);
                } else message.setText(result);
            });
        }).start();
    }

    private void scanConnectionQr(Button scan, EditText address, Button connect, TextView message) {
        GmsBarcodeScannerOptions options = new GmsBarcodeScannerOptions.Builder()
            .setBarcodeFormats(Barcode.FORMAT_QR_CODE)
            .build();
        scan.setEnabled(false);
        GmsBarcodeScanning.getClient(this, options).startScan()
            .addOnSuccessListener(this, barcode -> {
                scan.setEnabled(true);
                String value = barcode.getRawValue();
                if (normalizeAddress(value) == null) { message.setText("Bu QR kod bir PocketControl bağlantı adresi içermiyor."); return; }
                address.setText(value);
                connectToAddress(value, connect, message);
            })
            .addOnCanceledListener(this, () -> scan.setEnabled(true))
            .addOnFailureListener(this, error -> {
                scan.setEnabled(true);
                message.setText("QR tarayıcı açılamadı. Google Play Hizmetlerinin güncel ve kullanılabilir olduğundan emin ol.");
            });
    }

    private String checkServer(String base) {
        HttpURLConnection connection = null;
        try {
            connection = (HttpURLConnection) new URL(base + "/api/status").openConnection();
            connection.setConnectTimeout(4500);
            connection.setReadTimeout(4500);
            connection.setRequestMethod("GET");
            if (connection.getResponseCode() != 200) return "PocketControl yanıt vermedi. Bilgisayarda node server.js çalışıyor mu?";
            InputStream stream = connection.getInputStream();
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            byte[] buffer = new byte[1024];
            int count;
            while ((count = stream.read(buffer)) != -1) bytes.write(buffer, 0, count);
            stream.close();
            String body = new String(bytes.toByteArray(), java.nio.charset.StandardCharsets.UTF_8);
            new JSONObject(body);
            return null;
        } catch (Exception e) {
            return "Bağlanılamadı. Aynı Wi-Fi ağında olduğunuzu ve bilgisayarda PocketControl’ın açık olduğunu kontrol et.";
        } finally { if (connection != null) connection.disconnect(); }
    }

    private void showDashboard(String base) {
        root = new FrameLayout(this);
        root.setBackgroundColor(BG);
        LinearLayout page = new LinearLayout(this);
        page.setOrientation(LinearLayout.VERTICAL);
        page.setBackgroundColor(BG);

        LinearLayout top = new LinearLayout(this);
        top.setGravity(Gravity.CENTER_VERTICAL);
        top.setPadding(dp(16), 0, dp(10), 0);
        top.setBackgroundColor(BG);
        TextView title = text("▦  pocketcontrol", 15, TEXT, true);
        top.addView(title, new LinearLayout.LayoutParams(0, dp(52), 1));
        Button update = new Button(this);
        update.setText("Güncellemeler"); update.setTextSize(11); update.setTextColor(GREEN); update.setAllCaps(false);
        update.setBackgroundColor(Color.TRANSPARENT);
        top.addView(update, new LinearLayout.LayoutParams(dp(78), dp(48)));
        update.setOnClickListener(v -> checkForUpdate(base));
        Button settings = new Button(this);
        settings.setText("⚙"); settings.setTextSize(18); settings.setTextColor(MUTED); settings.setAllCaps(false);
        settings.setBackgroundColor(Color.TRANSPARENT);
        top.addView(settings, new LinearLayout.LayoutParams(dp(48), dp(48)));
        settings.setOnClickListener(v -> showSetup(null));
        page.addView(top, new LinearLayout.LayoutParams(-1, dp(52)));

        progress = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progress.setIndeterminate(true);
        progress.setProgressTintList(android.content.res.ColorStateList.valueOf(GREEN));
        progress.setBackgroundColor(BG);
        page.addView(progress, new LinearLayout.LayoutParams(-1, dp(2)));
        webView = new WebView(this);
        webView.setBackgroundColor(BG);
        WebSettings settingsWeb = webView.getSettings();
        settingsWeb.setJavaScriptEnabled(true);
        settingsWeb.setDomStorageEnabled(true);
        settingsWeb.setDatabaseEnabled(true);
        settingsWeb.setLoadWithOverviewMode(true);
        settingsWeb.setUseWideViewPort(true);
        settingsWeb.setSupportZoom(false);
        settingsWeb.setAllowFileAccess(false);
        settingsWeb.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        webView.setWebChromeClient(new WebChromeClient());
        webView.setWebViewClient(new WebViewClient() {
            @Override public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) { progress.setVisibility(View.VISIBLE); }
            @Override public void onPageFinished(WebView view, String url) {
                progress.setVisibility(View.GONE);
                view.evaluateJavascript("(function(){var bar=document.querySelector('.topbar');if(bar)bar.style.display='none';})()", null);
            }
            @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) {
                    progress.setVisibility(View.GONE);
                    new AlertDialog.Builder(MainActivity.this).setTitle("PocketControl’a ulaşılamadı")
                        .setMessage("Bilgisayarın açık, PocketControl sunucusunun çalışır ve telefonun aynı Wi-Fi ağında olduğundan emin ol.")
                        .setNegativeButton("Bilgisayarı bul", (dialog, which) -> showSetup(null))
                        .setNeutralButton("Adres ayarları", (dialog, which) -> { showSetup("Bilgisayar otomatik bulunamazsa kayıtlı adresi deneyebilirsin."); })
                        .setPositiveButton("Yeniden dene", (dialog, which) -> webView.loadUrl(base)).show();
                }
            }
        });
        page.addView(webView, new LinearLayout.LayoutParams(-1, 0, 1));
        root.addView(page, new FrameLayout.LayoutParams(-1, -1));
        setContentView(root);
        webView.loadUrl(base);
    }

    private void checkForUpdate(String base) {
        ProgressDialog loading = ProgressDialog.show(this, "", "Güncelleme denetleniyor…", true, false);
        new Thread(() -> {
            try {
                JSONObject update = fetchUpdateManifest(base);
                runOnUiThread(() -> {
                    loading.dismiss();
                    showUpdateResult(base, update);
                });
            } catch (Exception error) {
                runOnUiThread(() -> { loading.dismiss(); android.widget.Toast.makeText(this, error.getMessage(), android.widget.Toast.LENGTH_LONG).show(); });
            }
        }).start();
    }

    private void checkForUpdateFromSetup(Button button, EditText address, TextView message) {
        if (!button.isEnabled()) return;
        String enteredAddress = address.getText().toString().trim();
        String savedAddress = preferences.getString(SERVER_KEY, null);
        button.setEnabled(false); button.setText("Denetleniyor…");
        new Thread(() -> {
            String base = null;
            try {
                if (!enteredAddress.isEmpty()) {
                    base = normalizeAddress(enteredAddress);
                    if (base == null) throw new Exception("Bilgisayar adresi geçersiz. Örnek: http://192.168.1.105:4173");
                    if (checkServer(base) != null) base = null;
                }
                if (base == null && savedAddress != null && checkServer(savedAddress) == null) base = savedAddress;
                if (base == null) {
                    List<DiscoveredServer> servers = discoverServers();
                    if (servers.isEmpty()) throw new Exception("Bilgisayar bulunamadı. Bilgisayarında PocketControl açık olmalı; adresini elle girip yeniden dene.");
                    base = servers.get(0).base;
                }
                JSONObject update = fetchUpdateManifest(base);
                String updateBase = base;
                runOnUiThread(() -> {
                    button.setEnabled(true); button.setText("Güncellemeleri denetle");
                    message.setText(""); showUpdateResult(updateBase, update);
                });
            } catch (Exception error) {
                runOnUiThread(() -> {
                    button.setEnabled(true); button.setText("Güncellemeleri denetle");
                    message.setText(error.getMessage());
                    android.widget.Toast.makeText(this, error.getMessage(), android.widget.Toast.LENGTH_LONG).show();
                });
            }
        }).start();
    }

    private JSONObject fetchUpdateManifest(String base) throws Exception {
        HttpURLConnection connection = null;
        try {
            connection = (HttpURLConnection) new URL(base.replaceAll("/+$", "") + "/api/mobile/update").openConnection();
            connection.setConnectTimeout(6000); connection.setReadTimeout(6000);
            if (connection.getResponseCode() != 200) throw new Exception("Güncelleme bilgisi alınamadı. Bilgisayardaki PocketControl’ı güncelleyin.");
            JSONObject update = new JSONObject(readText(connection.getInputStream()));
            if (!update.optBoolean("available")) throw new Exception("Bu bilgisayarda henüz Android güncellemesi yok.");
            return update;
        } finally { if (connection != null) connection.disconnect(); }
    }

    private void showUpdateResult(String base, JSONObject update) {
        String latestName = update.optString("versionName", "");
        if (update.optLong("versionCode", 0) <= getInstalledVersionCode()) {
            android.widget.Toast.makeText(this, "Uygulama güncel (" + latestName + ").", android.widget.Toast.LENGTH_LONG).show();
            return;
        }
        showUpdateAvailable(base, update);
    }

    private void showUpdateAvailable(String base, JSONObject update) {
        if (isFinishing()) return;
        String latestName = update.optString("versionName", "");
        new AlertDialog.Builder(this).setTitle("Güncelleme bulundu")
            .setMessage("PocketControl " + latestName + " sürümü indirilecek. Android yükleme için onay isteyecek.")
            .setNegativeButton("Daha sonra", null)
            .setPositiveButton("İndir ve yükle", (dialog, which) -> downloadUpdate(base, update))
            .show();
    }

    private JSONObject findNewerUpdate(String base) {
        try {
            JSONObject update = fetchUpdateManifest(base);
            return update.optLong("versionCode", 0) > getInstalledVersionCode() ? update : null;
        } catch (Exception ignored) { return null; }
    }

    private long getInstalledVersionCode() {
        try {
            PackageInfo info = getPackageManager().getPackageInfo(getPackageName(), 0);
            return Build.VERSION.SDK_INT >= 28 ? info.getLongVersionCode() : info.versionCode;
        } catch (PackageManager.NameNotFoundException error) { return 0; }
    }

    private void downloadUpdate(String base, JSONObject update) {
        ProgressDialog loading = ProgressDialog.show(this, "", "Güncelleme indiriliyor…", true, false);
        new Thread(() -> {
            HttpURLConnection connection = null;
            try {
                String downloadPath = update.getString("downloadUrl");
                String downloadUrl = base.replaceAll("/+$", "") + downloadPath;
                connection = (HttpURLConnection) new URL(downloadUrl).openConnection();
                connection.setConnectTimeout(10000); connection.setReadTimeout(20000);
                if (connection.getResponseCode() != 200) throw new Exception("Güncelleme dosyası indirilemedi.");
                File updateDir = new File(getCacheDir(), "updates");
                if (!updateDir.exists() && !updateDir.mkdirs()) throw new Exception("Güncelleme klasörü oluşturulamadı.");
                File apk = new File(updateDir, "PocketControl-update.apk");
                MessageDigest digest = MessageDigest.getInstance("SHA-256");
                try (InputStream input = connection.getInputStream(); FileOutputStream output = new FileOutputStream(apk)) {
                    byte[] buffer = new byte[8192]; int count;
                    while ((count = input.read(buffer)) != -1) { output.write(buffer, 0, count); digest.update(buffer, 0, count); }
                }
                StringBuilder actualHash = new StringBuilder();
                for (byte value : digest.digest()) actualHash.append(String.format(java.util.Locale.ROOT, "%02x", value));
                if (!actualHash.toString().equalsIgnoreCase(update.getString("sha256"))) {
                    apk.delete(); throw new Exception("İndirilen güncellemenin doğrulaması başarısız oldu.");
                }
                runOnUiThread(() -> { loading.dismiss(); installUpdate(apk); });
            } catch (Exception error) {
                runOnUiThread(() -> { loading.dismiss(); android.widget.Toast.makeText(this, error.getMessage(), android.widget.Toast.LENGTH_LONG).show(); });
            } finally { if (connection != null) connection.disconnect(); }
        }).start();
    }

    private void installUpdate(File apk) {
        if (Build.VERSION.SDK_INT >= 26 && !getPackageManager().canRequestPackageInstalls()) {
            pendingUpdateApk = apk;
            new AlertDialog.Builder(this).setTitle("Yükleme izni gerekli")
                .setMessage("PocketControl güncellemesini kurabilmek için bu uygulamaya bilinmeyen uygulamaları yükleme izni verin.")
                .setNegativeButton("İptal", (dialog, which) -> pendingUpdateApk = null)
                .setPositiveButton("Ayarlara git", (dialog, which) -> {
                    Intent settingsIntent = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getPackageName()));
                    startActivityForResult(settingsIntent, REQUEST_INSTALL_PERMISSION);
                }).show();
            return;
        }
        launchInstaller(apk);
    }

    private void launchInstaller(File apk) {
        try {
            Uri apkUri = FileProvider.getUriForFile(this, getPackageName() + ".provider", apk);
            Intent install = new Intent(Intent.ACTION_INSTALL_PACKAGE);
            install.setDataAndType(apkUri, "application/vnd.android.package-archive");
            install.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            startActivity(install);
        } catch (Exception error) {
            android.widget.Toast.makeText(this, "Android yükleme ekranı açılamadı: " + error.getMessage(), android.widget.Toast.LENGTH_LONG).show();
        }
    }

    private String readText(InputStream stream) throws Exception {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        byte[] buffer = new byte[2048]; int count;
        while ((count = stream.read(buffer)) != -1) bytes.write(buffer, 0, count);
        stream.close();
        return new String(bytes.toByteArray(), java.nio.charset.StandardCharsets.UTF_8);
    }

    @Override protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQUEST_INSTALL_PERMISSION && pendingUpdateApk != null) {
            File apk = pendingUpdateApk; pendingUpdateApk = null;
            if (Build.VERSION.SDK_INT < 26 || getPackageManager().canRequestPackageInstalls()) launchInstaller(apk);
            else android.widget.Toast.makeText(this, "Yükleme izni verilmedi.", android.widget.Toast.LENGTH_LONG).show();
        }
    }

    @Override public void onBackPressed() {
        if (webView != null && webView.canGoBack()) webView.goBack();
        else super.onBackPressed();
    }

    @Override protected void onDestroy() {
        if (webView != null) { webView.stopLoading(); webView.destroy(); webView = null; }
        super.onDestroy();
    }
}
