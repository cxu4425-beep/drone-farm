package tw.dronefarm.offline;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;

/** 檢查和下載新版。只會連到這個遊戲在 GitHub 的發布頁,不會送出任何資料。沒有用到 Android 的功能,可以在電腦上測試。 */
final class Net {
    static final String BASE = "https://github.com/cxu4425-beep/drone-farm/releases/";
    private static final int MAX_INFO = 256 * 1024, MAX_APK = 64 * 1024 * 1024;

    interface Progress { void at(int percent); }

    /** 最新版的說明檔(version.json)。 */
    static String latest() throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        copy(BASE + "latest/download/version.json", out, MAX_INFO, 0, null);
        return out.toString("UTF-8");
    }

    /** 下載指定版本並核對 SHA-256。內容不對就刪掉檔案並丟出例外。 */
    static void apk(String name, String sha256, long size, File to, Progress p) throws Exception {
        if (!name.matches("[0-9]+(\\.[0-9]+){1,3}") || !sha256.matches("[0-9a-f]{64}")) throw new IOException("bad version info");
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        boolean ok = false;
        try (OutputStream file = new FileOutputStream(to)) {
            copy(BASE + "download/v" + name + "/drone-farm.apk", new OutputStream() {
                @Override public void write(int b) throws IOException { file.write(b); md.update((byte) b); }
                @Override public void write(byte[] b, int off, int len) throws IOException { file.write(b, off, len); md.update(b, off, len); }
            }, MAX_APK, size, p);
            ok = true;
        } finally {
            if (!ok) to.delete();
        }
        StringBuilder hex = new StringBuilder();
        for (byte b : md.digest()) hex.append(String.format("%02x", b));
        if (!hex.toString().equals(sha256)) { to.delete(); throw new IOException("checksum mismatch"); }
    }

    private static void copy(String url, OutputStream out, int max, long size, Progress p) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(8000);
        c.setReadTimeout(15000);
        c.setUseCaches(false);
        c.setRequestProperty("User-Agent", "drone-farm");
        try {
            if (c.getResponseCode() != 200) throw new IOException("HTTP " + c.getResponseCode());
            if (!"https".equals(c.getURL().getProtocol())) throw new IOException("not https");
            byte[] buf = new byte[16384];
            long done = 0;
            int last = -1;
            try (InputStream in = c.getInputStream()) {
                for (int n; (n = in.read(buf)) > 0; ) {
                    if ((done += n) > max) throw new IOException("too large");
                    out.write(buf, 0, n);
                    int now = size > 0 ? (int) Math.min(100, done * 100 / size) : 0;
                    if (p != null && now != last) p.at(last = now);
                }
            }
        } finally {
            c.disconnect();
        }
    }

    private Net() { }
}
