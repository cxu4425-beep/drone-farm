package tw.dronefarm.offline;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import java.io.File;
import java.io.FileNotFoundException;

/** 把下載好的安裝檔交給系統的安裝程式。永遠只提供這一個檔案,而且只能讀。 */
public class ApkProvider extends ContentProvider {
    static final Uri URI = Uri.parse("content://tw.dronefarm.offline.apk/drone-farm.apk");
    static final String MIME = "application/vnd.android.package-archive";

    static File file(Context c) {
        return new File(c.getCacheDir(), "drone-farm.apk");
    }

    @Override
    public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        if (!URI.equals(uri) || !"r".equals(mode)) throw new FileNotFoundException();
        return ParcelFileDescriptor.open(file(getContext()), ParcelFileDescriptor.MODE_READ_ONLY);
    }

    @Override
    public Cursor query(Uri uri, String[] cols, String sel, String[] args, String sort) {
        String[] want = cols != null ? cols : new String[] { OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE };
        MatrixCursor m = new MatrixCursor(want, 1);
        Object[] row = new Object[want.length];
        for (int i = 0; i < want.length; i++) {
            if (OpenableColumns.DISPLAY_NAME.equals(want[i])) row[i] = "drone-farm.apk";
            else if (OpenableColumns.SIZE.equals(want[i])) row[i] = file(getContext()).length();
        }
        m.addRow(row);
        return m;
    }

    @Override public boolean onCreate() { return true; }
    @Override public String getType(Uri uri) { return MIME; }
    @Override public Uri insert(Uri uri, ContentValues v) { throw new UnsupportedOperationException(); }
    @Override public int delete(Uri uri, String s, String[] a) { throw new UnsupportedOperationException(); }
    @Override public int update(Uri uri, ContentValues v, String s, String[] a) { throw new UnsupportedOperationException(); }
}
