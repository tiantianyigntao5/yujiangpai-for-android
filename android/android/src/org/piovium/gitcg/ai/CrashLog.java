package org.piovium.gitcg.ai;

import android.content.ContentValues;
import android.content.Context;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.io.PrintWriter;
import java.io.StringWriter;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/** Write uncaught startup exceptions where the DSH shell can read them. */
final class CrashLog {
    private CrashLog() {
    }

    static String stackTrace(Throwable throwable, Thread thread) {
        StringWriter writer = new StringWriter();
        PrintWriter printer = new PrintWriter(writer);
        printer.println("App: org.piovium.gitcg.ai");
        printer.println("Time: " + new SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.US).format(new Date()));
        printer.println("Thread: " + (thread == null ? "-" : thread.getName()));
        printer.println("Device: " + Build.MANUFACTURER + " " + Build.MODEL
                + " / Android " + Build.VERSION.RELEASE + " (API " + Build.VERSION.SDK_INT + ")");
        if (throwable != null) {
            throwable.printStackTrace(printer);
        }
        printer.flush();
        return writer.toString();
    }

    static void write(Context context, Thread thread, Throwable throwable) {
        try {
            String content = stackTrace(throwable, thread);
            String timestamp = new SimpleDateFormat("yyyyMMdd-HHmmss", Locale.US).format(new Date());
            String filename = "crash-" + timestamp + ".txt";
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                try {
                    ContentValues values = new ContentValues();
                    values.put(MediaStore.MediaColumns.DISPLAY_NAME, filename);
                    values.put(MediaStore.MediaColumns.MIME_TYPE, "text/plain");
                    values.put(MediaStore.MediaColumns.RELATIVE_PATH,
                            Environment.DIRECTORY_DOWNLOADS + "/DSH-Go");
                    values.put(MediaStore.MediaColumns.IS_PENDING, 1);
                    Uri uri = context.getContentResolver().insert(
                            MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                    if (uri != null) {
                        try (OutputStream output = context.getContentResolver().openOutputStream(uri)) {
                            if (output != null) {
                                output.write(content.getBytes(StandardCharsets.UTF_8));
                            }
                        }
                        ContentValues done = new ContentValues();
                        done.put(MediaStore.MediaColumns.IS_PENDING, 0);
                        context.getContentResolver().update(uri, done, null, null);
                    }
                } catch (Throwable ignored) {
                    // Fall through to the app-specific directory below.
                }
            }
            File dir = new File(context.getExternalFilesDir(null), "crashes");
            if (dir != null && (dir.exists() || dir.mkdirs())) {
                File file = new File(dir, filename);
                try (FileOutputStream output = new FileOutputStream(file)) {
                    output.write(content.getBytes(StandardCharsets.UTF_8));
                }
            }
        } catch (Throwable ignored) {
            // Never let diagnostics make a crash worse.
        }
    }
}
