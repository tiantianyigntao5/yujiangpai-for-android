package org.piovium.gitcg.ai;

import android.app.Application;

/** Installs a crash logger before the activity is created. */
public final class CrashApplication extends Application {
    @Override
    public void onCreate() {
        final Thread.UncaughtExceptionHandler previous =
                Thread.getDefaultUncaughtExceptionHandler();
        Thread.setDefaultUncaughtExceptionHandler((thread, throwable) -> {
            try {
                CrashLog.write(getApplicationContext(), thread, throwable);
            } catch (Throwable ignored) {
                // ignore
            }
            if (previous != null) {
                previous.uncaughtException(thread, throwable);
            } else {
                android.os.Process.killProcess(android.os.Process.myPid());
                System.exit(10);
            }
        });
        super.onCreate();
    }
}
