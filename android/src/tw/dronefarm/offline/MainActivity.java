package tw.dronefarm.offline;

import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.net.Uri;
import android.os.Bundle;
import android.provider.Settings;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.util.Arrays;
import java.util.List;
import java.util.concurrent.atomic.AtomicBoolean;
import org.json.JSONObject;

/** 顯示 assets 裡的遊戲頁面,並幫它檢查、下載和安裝新版。頁面只能連到帳號和同步用的 Firebase。 */
public class MainActivity extends Activity {
    private static final List<String> CLOUD = Arrays.asList("identitytoolkit.googleapis.com", "securetoken.googleapis.com", "firestore.googleapis.com"); // 登入之後才會用到
    private WebView web;
    private final Runnable rest = () -> web.onPause();
    private static final String PAGE = "file:///android_asset/index.html";
    private final AtomicBoolean checking = new AtomicBoolean(), installing = new AtomicBoolean(); // 分開記,檢查到一半也能開始安裝
    private boolean waitAllow;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        web.setBackgroundColor(0xFFF4F8F6);
        web.setOverScrollMode(WebView.OVER_SCROLL_NEVER);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true); // 存檔
        s.setTextZoom(100);
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) { // 其他網址一律擋下。workers.dev 是 AI 顧問的轉接站,確切網址由頁面的 CSP 限制
                Uri u = r.getUrl();
                boolean ok = u.toString().startsWith(PAGE) || "https".equals(u.getScheme()) && u.getHost() != null && (CLOUD.contains(u.getHost()) || u.getHost().endsWith(".workers.dev")) || "data".equals(u.getScheme()) || "blob".equals(u.getScheme());
                return ok ? null : new WebResourceResponse("text/plain", "utf-8", 403, "Blocked", null, new ByteArrayInputStream(new byte[0]));
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                return !r.getUrl().toString().startsWith(PAGE);
            }
        });
        web.addJavascriptInterface(new Updater(), "Updater");
        setContentView(web);
        web.loadUrl(PAGE);
    }

    /** 遊戲頁面可以使用的功能。結果用 window.onUpdater(種類, 內容) 傳回去。 */
    private class Updater {
        @JavascriptInterface
        public void check() {
            run(checking, () -> tell("info", Net.latest()));
        }

        @JavascriptInterface
        public void install(String name, String sha256, double size) {
            run(installing, () -> {
                // 先確認手機允許這個遊戲安裝應用程式。有些手機改完這個設定會關掉遊戲,所以要在下載之前問
                if (!getPackageManager().canRequestPackageInstalls()) {
                    tell("allow", "");
                    return;
                }
                File f = ApkProvider.file(MainActivity.this);
                if (!Net.have(f, sha256, (long) size)) Net.apk(name, sha256, (long) size, f, p -> tell("progress", String.valueOf(p)));
                PackageInfo a = getPackageManager().getPackageArchiveInfo(f.getPath(), 0);
                PackageInfo me = getPackageManager().getPackageInfo(getPackageName(), 0);
                if (a == null || !getPackageName().equals(a.packageName) || a.versionCode <= me.versionCode) {
                    f.delete();
                    throw new Exception("unexpected package");
                }
                // 由系統的安裝程式接手。它會再確認新版和舊版是同一個簽章
                runOnUiThread(() -> {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW).setDataAndType(ApkProvider.URI, ApkProvider.MIME).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK));
                        tell("ready", "");
                    } catch (RuntimeException e) {
                        tell("error", "installer: " + e);
                    }
                });
            });
        }

        /** 打開手機的「安裝不明應用程式」設定。回到遊戲時,已經允許的話會接著更新。 */
        @JavascriptInterface
        public void allow() {
            runOnUiThread(() -> {
                try {
                    waitAllow = true;
                    startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getPackageName())));
                } catch (RuntimeException e) {
                    waitAllow = false;
                    tell("error", "settings: " + e);
                }
            });
        }

        /** 改用手機的瀏覽器下載,檔案會放在「下載」資料夾。 */
        @JavascriptInterface
        public void browser(String name) {
            runOnUiThread(() -> {
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(Net.apkUrl(name))).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                } catch (Exception e) {
                    tell("error", "browser: " + e);
                }
            });
        }
    }

    private interface Job { void go() throws Exception; }

    private void run(AtomicBoolean busy, Job j) {
        if (!busy.compareAndSet(false, true)) return;
        new Thread(() -> {
            try {
                j.go();
            } catch (Exception e) {
                tell(busy == checking ? "offline" : "error", String.valueOf(e));
            } finally {
                busy.set(false);
            }
        }).start();
    }

    private void tell(String kind, String text) {
        runOnUiThread(() -> {
            if (!isDestroyed()) web.evaluateJavascript("window.onUpdater && onUpdater(" + JSONObject.quote(kind) + "," + JSONObject.quote(text) + ")", null);
        });
    }

    @Override
    protected void onPause() {
        // 留幾秒給頁面把進度存到雲端,再讓它休息
        web.evaluateJavascript("window.onHide && onHide()", null);
        web.postDelayed(rest, 5000);
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.removeCallbacks(rest);
        web.onResume();
        web.evaluateJavascript("window.onShow && onShow()", null);
        if (waitAllow) {
            waitAllow = false;
            if (getPackageManager().canRequestPackageInstalls()) tell("allowed", "");
        }
    }

    @Override
    protected void onDestroy() {
        web.removeCallbacks(rest);
        web.destroy();
        super.onDestroy();
    }

    /** 返回鍵:先關閉面板、回到農田,最後才離開遊戲。 */
    @Override
    public void onBackPressed() {
        web.evaluateJavascript("window.onBack ? onBack() : false", r -> {
            if (!"true".equals(r)) moveTaskToBack(true);
        });
    }
}
