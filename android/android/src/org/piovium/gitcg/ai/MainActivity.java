package org.piovium.gitcg.ai;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.text.TextUtils;
import android.util.Base64;
import android.util.Log;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.ConsoleMessage;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.JsPromptResult;
import android.webkit.JsResult;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

public final class MainActivity extends Activity {
    private static final String TAG = "YujiangpaiMd3";
    private static final String APP_HOST = "play.piovium.org";
    private static final String START_URL = "https://" + APP_HOST + "/";
    private static final String API_PREFIX = "/api/";
    private static final String GITHUB_CALLBACK_PATH = "/api/auth/github/callback";
    private static final int SURFACE = Color.rgb(255, 248, 241);
    private static final int FILE_CHOOSER_REQUEST_CODE = 1001;
    private static final Pattern ACCESS_TOKEN_PATTERN =
            Pattern.compile("token:\\s*\"([^\"]+)\"");

    private FrameLayout root;
    private FrameLayout fullscreenContainer;
    private WebView webView;
    private View fullscreenView;
    private WebChromeClient.CustomViewCallback fullscreenCallback;
    private String currentUrl = START_URL;
    private boolean oauthInProgress = false;
    private boolean clearHistoryAfterLogin = false;
    private String cachedCallbackUrl;
    private String cachedCallbackHtml;
    private ValueCallback<Uri[]> pendingFileChooser;
    private String webViewUserAgent;
    private final Object callbackLock = new Object();

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        try {
            requestWindowFeature(Window.FEATURE_NO_TITLE);
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

            root = new FrameLayout(this);
            root.setBackgroundColor(SURFACE);

            webView = new WebView(this);
            webView.setBackgroundColor(SURFACE);
            webView.setOverScrollMode(View.OVER_SCROLL_NEVER);

            root.addView(webView, new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT));

            fullscreenContainer = new FrameLayout(this);
            fullscreenContainer.setBackgroundColor(Color.BLACK);
            fullscreenContainer.setVisibility(View.GONE);
            root.addView(fullscreenContainer, new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT));

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                root.setOnApplyWindowInsetsListener((view, insets) -> {
                    Insets bars = insets.getInsets(
                            WindowInsets.Type.systemBars()
                                    | WindowInsets.Type.displayCutout()
                                    | WindowInsets.Type.ime());
                    view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
                    return insets;
                });
            }

            setContentView(root);
            configureSystemBars();
            configureWebView(webView);
            webViewUserAgent = webView.getSettings().getUserAgentString();
            webView.addJavascriptInterface(new AndroidBridge(), "AndroidBridge");
            webView.setWebViewClient(new MainWebViewClient());
            webView.setWebChromeClient(new DialogChromeClient());
            // Do not restore WebView state from an older APK/version; start clean.
            webView.loadUrl(START_URL);
        } catch (Throwable throwable) {
            CrashLog.write(this, Thread.currentThread(), throwable);
            showStartupError(throwable);
        }
    }

    private void showStartupError(Throwable throwable) {
        try {
            ScrollView scroll = new ScrollView(this);
            TextView text = new TextView(this);
            text.setPadding(36, 36, 36, 36);
            text.setTypeface(Typeface.MONOSPACE);
            text.setTextSize(12);
            text.setTextIsSelectable(true);
            text.setText("雨酱牌启动失败\n\n" + CrashLog.stackTrace(throwable, Thread.currentThread()));
            scroll.addView(text);
            setContentView(scroll);
        } catch (Throwable ignored) {
            // At this point there is nothing else safe to render.
        }
    }

    private void configureSystemBars() {
        getWindow().setStatusBarColor(Color.TRANSPARENT);
        getWindow().setNavigationBarColor(Color.TRANSPARENT);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            getWindow().setDecorFitsSystemWindows(false);
            WindowInsetsController controller = getWindow().getInsetsController();
            if (controller != null) {
                controller.setSystemBarsAppearance(
                        WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                                | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS,
                        WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                                | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS);
            }
        } else {
            int flags = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
                flags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            }
            getWindow().getDecorView().setSystemUiVisibility(flags);
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void configureWebView(WebView view) {
        WebSettings settings = view.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setSupportMultipleWindows(false);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setTextZoom(100);
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(false);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        // GitHub 的 OAuth 页面会拒绝带有 WebView 标记的 UA，去掉 "; wv"。
        String userAgent = settings.getUserAgentString();
        if (userAgent != null) {
            settings.setUserAgentString(userAgent.replace("; wv", ""));
        }

        CookieManager cookies = CookieManager.getInstance();
        cookies.setAcceptCookie(true);
        cookies.setAcceptThirdPartyCookies(view, true);
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (webView != null) {
            webView.saveState(outState);
        }
    }

    @Override
    public void onBackPressed() {
        if (fullscreenView != null) {
            if (fullscreenCallback != null) {
                fullscreenCallback.onCustomViewHidden();
            }
            return;
        }
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == FILE_CHOOSER_REQUEST_CODE) {
            ValueCallback<Uri[]> callback = pendingFileChooser;
            pendingFileChooser = null;
            if (callback != null) {
                callback.onReceiveValue(
                        WebChromeClient.FileChooserParams.parseResult(resultCode, data));
            }
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    @Override
    protected void onDestroy() {
        if (pendingFileChooser != null) {
            pendingFileChooser.onReceiveValue(null);
            pendingFileChooser = null;
        }
        exitFullscreenView(false);
        if (webView != null) {
            webView.stopLoading();
            webView.removeJavascriptInterface("AndroidBridge");
            webView.setWebChromeClient(null);
            webView.setWebViewClient(null);
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    private void showSystemBars() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            WindowInsetsController controller = getWindow().getInsetsController();
            if (controller != null) {
                controller.show(WindowInsets.Type.systemBars());
                controller.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_DEFAULT);
            }
            configureSystemBars();
        } else {
            configureSystemBars();
        }
    }

    private void hideSystemBars() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            WindowInsetsController controller = getWindow().getInsetsController();
            if (controller != null) {
                controller.hide(WindowInsets.Type.systemBars());
                controller.setSystemBarsBehavior(
                        WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            }
        } else {
            getWindow().getDecorView().setSystemUiVisibility(
                    View.SYSTEM_UI_FLAG_FULLSCREEN
                            | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                            | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
        }
    }

    private void exitFullscreenView(boolean showBars) {
        if (fullscreenView == null || fullscreenContainer == null) {
            return;
        }
        fullscreenContainer.removeAllViews();
        fullscreenContainer.setVisibility(View.GONE);
        fullscreenView = null;
        fullscreenCallback = null;
        if (webView != null) {
            webView.setVisibility(View.VISIBLE);
        }
        if (showBars) {
            showSystemBars();
        }
    }

    private final class MainWebViewClient extends WebViewClient {
        @Override
        public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
            currentUrl = url;
            Uri uri = Uri.parse(url);
            if (isGithubOAuthStart(uri)) {
                oauthInProgress = true;
            }
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            currentUrl = url;
            Uri uri = Uri.parse(url);
            if (isPlayHost(uri)) {
                String path = safePath(uri);
                if (!GITHUB_CALLBACK_PATH.equals(path)) {
                    oauthInProgress = false;
                    if (clearHistoryAfterLogin) {
                        clearHistoryAfterLogin = false;
                        view.post(view::clearHistory);
                    }
                }
            }
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            if (isPlayHost(uri)) {
                return false;
            }
            if (isGithubHost(uri.getHost())) {
                if (oauthInProgress || isGithubOAuthStart(uri)) {
                    oauthInProgress = true;
                    return false;
                }
            }
            openExternal(uri);
            return true;
        }

        @Override
        public WebResourceResponse shouldInterceptRequest(
                WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            String host = uri.getHost();
            if (!"https".equals(uri.getScheme()) || host == null) {
                return null;
            }
            if (APP_HOST.equals(host)) {
                String path = safePath(uri);
                if (GITHUB_CALLBACK_PATH.equals(path)) {
                    return handleGithubCallback(uri);
                }
                if ("/api".equals(path) || path.startsWith(API_PREFIX)) {
                    // The WebView network frequently reports Network Error on this
                    // device while the native stack works.  Serve read-only APIs
                    // natively; writes still go through the WebView/proxy.
                    if (isReadOnlyMethod(request.getMethod())) {
                        WebResourceResponse response = fetchRemote(request);
                        if (response != null) {
                            return response;
                        }
                    }
                    return null;
                }
                return serveLocalAsset(path);
            }
            // Card images, character avatars and other static Piovium assets.
            // Loading them natively also fixes the blank deck/room artwork.
            if (isRemoteContentHost(host)) {
                if ("OPTIONS".equalsIgnoreCase(request.getMethod())) {
                    // The assets manager adds X-Gi-Tcg-Assets-Manager, which
                    // triggers a CORS preflight on this device's broken
                    // WebView network.  Answer it locally; the following GET
                    // is then served by fetchRemote.
                    return preflightResponse(request);
                }
                if (isReadOnlyMethod(request.getMethod())) {
                    return fetchRemote(request);
                }
            }
            return null;
        }
    }

    private static WebResourceResponse preflightResponse(WebResourceRequest request) {
        Map<String, String> headers = new HashMap<>();
        headers.put("Access-Control-Allow-Origin", "*");
        headers.put("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS");
        String requestedHeaders = request.getRequestHeaders().get("Access-Control-Request-Headers");
        headers.put(
                "Access-Control-Allow-Headers",
                requestedHeaders != null && !requestedHeaders.isEmpty()
                        ? requestedHeaders
                        : "X-Gi-Tcg-Assets-Manager, Accept, Accept-Language, Content-Type, Origin, Referer");
        headers.put("Access-Control-Max-Age", "600");
        headers.put("Vary", "Origin");
        headers.put("Cache-Control", "no-store");
        return new WebResourceResponse(
                "text/plain",
                "utf-8",
                204,
                "No Content",
                headers,
                new ByteArrayInputStream(new byte[0]));
    }

    private static boolean isReadOnlyMethod(String method) {
        return "GET".equalsIgnoreCase(method) || "HEAD".equalsIgnoreCase(method);
    }

    private static boolean isRemoteContentHost(String host) {
        return host != null
                && (host.equals("piovium.org")
                || host.endsWith(".piovium.org")
                || host.equals("avatars.githubusercontent.com"));
    }

    /**
     * Fetch a read-only WebView resource with Android's native HTTP stack.
     * The WebView network on some devices cannot resolve Piovium hosts even
     * though Chrome and native HttpURLConnection work.  Returning the native
     * response from shouldInterceptRequest makes API GETs and images load.
     */
    private WebResourceResponse fetchRemote(WebResourceRequest request) {
        String method = request.getMethod();
        if (!isReadOnlyMethod(method)) {
            return null;
        }
        String url = request.getUrl().toString();
        HttpURLConnection connection = null;
        try {
            connection = (HttpURLConnection) new URL(url).openConnection();
            connection.setInstanceFollowRedirects(true);
            connection.setConnectTimeout(20000);
            connection.setReadTimeout(60000);
            connection.setRequestMethod(method);
            Map<String, String> requestHeaders = request.getRequestHeaders();
            boolean eventStream = false;
            for (Map.Entry<String, String> entry : requestHeaders.entrySet()) {
                String name = entry.getKey();
                String value = entry.getValue();
                if (name == null || value == null) {
                    continue;
                }
                String lower = name.toLowerCase(Locale.ROOT);
                if (lower.equals("host")
                        || lower.equals("connection")
                        || lower.equals("content-length")
                        || lower.equals("transfer-encoding")
                        || lower.equals("accept-encoding")
                        || lower.equals("cookie")
                        || lower.equals("user-agent")) {
                    continue;
                }
                if (lower.equals("accept")
                        && value.toLowerCase(Locale.ROOT).contains("text/event-stream")) {
                    eventStream = true;
                }
                connection.setRequestProperty(name, value);
            }
            connection.setRequestProperty("Accept-Encoding", "identity");
            if (webViewUserAgent != null && !webViewUserAgent.isEmpty()) {
                connection.setRequestProperty("User-Agent", webViewUserAgent);
            }
            String cookie = requestHeaders.get("Cookie");
            if (cookie == null) {
                cookie = CookieManager.getInstance().getCookie(url);
            }
            if (cookie != null && !cookie.isEmpty()) {
                connection.setRequestProperty("Cookie", cookie);
            }
            if (eventStream) {
                connection.setReadTimeout(0);
            }
            int status = connection.getResponseCode();
            String message = connection.getResponseMessage();
            InputStream body = status >= 400
                    ? connection.getErrorStream()
                    : connection.getInputStream();
            if (body == null) {
                body = new ByteArrayInputStream(new byte[0]);
            }
            String contentType = connection.getContentType();
            String mime = contentType;
            String encoding = null;
            if (mime != null) {
                int semicolon = mime.indexOf(';');
                if (semicolon >= 0) {
                    String charset = mime.substring(semicolon + 1).trim();
                    int equals = charset.indexOf('=');
                    if (equals >= 0) {
                        encoding = charset.substring(equals + 1).trim();
                    }
                    mime = mime.substring(0, semicolon).trim();
                } else {
                    mime = mime.trim();
                }
            }
            if (mime == null || mime.isEmpty()) {
                mime = "application/octet-stream";
            }
            Map<String, String> responseHeaders = new HashMap<>();
            for (Map.Entry<String, List<String>> entry :
                    connection.getHeaderFields().entrySet()) {
                String name = entry.getKey();
                if (name == null || entry.getValue() == null) {
                    continue;
                }
                String lower = name.toLowerCase(Locale.ROOT);
                if (lower.equals("set-cookie")) {
                    for (String value : entry.getValue()) {
                        CookieManager.getInstance().setCookie(url, value);
                    }
                    continue;
                }
                if (lower.equals("content-encoding")
                        || lower.equals("transfer-encoding")
                        || lower.equals("connection")
                        || lower.equals("content-length")) {
                    continue;
                }
                responseHeaders.put(name, TextUtils.join(", ", entry.getValue()));
            }
            CookieManager.getInstance().flush();
            return new WebResourceResponse(
                    mime,
                    encoding,
                    status,
                    message,
                    responseHeaders,
                    body);
        } catch (Exception error) {
            Log.w(TAG, "Native GET failed: " + url, error);
            if (connection != null) {
                connection.disconnect();
            }
            return null;
        }
    }

    private WebResourceResponse handleGithubCallback(Uri uri) {
        String error = uri.getQueryParameter("error");
        String errorDescription = uri.getQueryParameter("error_description");
        String code = uri.getQueryParameter("code");
        if (code == null || code.isEmpty()) {
            oauthInProgress = false;
            String message = errorDescription != null && !errorDescription.isEmpty()
                    ? errorDescription
                    : (error != null && !error.isEmpty()
                    ? error
                    : "GitHub authorization was cancelled.");
            return htmlResponse(callbackErrorPage(message));
        }

        String url = uri.toString();
        synchronized (callbackLock) {
            if (url.equals(cachedCallbackUrl) && cachedCallbackHtml != null) {
                return htmlResponse(cachedCallbackHtml);
            }
            String token = null;
            String failure = null;
            HttpURLConnection connection = null;
            try {
                connection = (HttpURLConnection) new URL(url).openConnection();
                connection.setConnectTimeout(20000);
                connection.setReadTimeout(20000);
                connection.setInstanceFollowRedirects(true);
                connection.setRequestMethod("GET");
                connection.setRequestProperty("Accept", "text/html");
                connection.setRequestProperty("Accept-Encoding", "identity");
                connection.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android)");
                int status = connection.getResponseCode();
                InputStream stream = status >= 400
                        ? connection.getErrorStream()
                        : connection.getInputStream();
                String body = readFully(stream);
                if (status >= 200 && status < 300) {
                    Matcher matcher = ACCESS_TOKEN_PATTERN.matcher(body);
                    if (matcher.find()) {
                        token = matcher.group(1);
                    } else {
                        failure = "登录服务返回了无法识别的结果。";
                    }
                } else {
                    failure = "登录服务返回 HTTP " + status + "。";
                }
            } catch (Exception e) {
                Log.w(TAG, "GitHub callback request failed", e);
                failure = "无法连接登录服务，请检查网络后重试。";
            } finally {
                if (connection != null) {
                    connection.disconnect();
                }
            }
            oauthInProgress = false;
            String page;
            if (token != null) {
                clearHistoryAfterLogin = true;
                page = callbackSuccessPage(token);
            } else {
                page = callbackErrorPage(failure == null ? "登录失败。" : failure);
            }
            cachedCallbackUrl = url;
            cachedCallbackHtml = page;
            return htmlResponse(page);
        }
    }

    private WebResourceResponse serveLocalAsset(String path) {
        String requestPath = path;
        if (requestPath.isEmpty()) {
            requestPath = "/";
        }
        if (requestPath.contains("..")) {
            return textResponse(404, "Not Found", "Not found");
        }
        String relative = requestPath.startsWith("/")
                ? requestPath.substring(1)
                : requestPath;
        if (relative.isEmpty()) {
            relative = "index.html";
        }
        if (relative.endsWith("/")) {
            relative += "index.html";
        }

        InputStream stream = openAsset(relative);
        if (stream == null && !hasExtension(relative)) {
            stream = openAsset("index.html");
        }
        if (stream == null) {
            return textResponse(404, "Not Found", "Not found");
        }
        String mime = mimeType(relative);
        String encoding = isText(mime) ? "utf-8" : null;
        Map<String, String> headers = new HashMap<>();
        headers.put("Cache-Control", "no-cache");
        return new WebResourceResponse(mime, encoding, 200, "OK", headers, stream);
    }

    private InputStream openAsset(String path) {
        try {
            return getAssets().open("www/" + path);
        } catch (IOException e) {
            return null;
        }
    }

    private boolean isPlayHost(Uri uri) {
        return "https".equals(uri.getScheme()) && APP_HOST.equals(uri.getHost());
    }

    private boolean isGithubHost(String host) {
        return host != null && (host.equals("github.com") || host.endsWith(".github.com"));
    }

    private boolean isGithubOAuthStart(Uri uri) {
        if (!isGithubHost(uri.getHost())) {
            return false;
        }
        if (!"/login/oauth/authorize".equals(safePath(uri))) {
            return false;
        }
        String redirect = uri.getQueryParameter("redirect_uri");
        return redirect != null && redirect.contains(APP_HOST);
    }

    private void openExternal(Uri uri) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, uri));
        } catch (ActivityNotFoundException e) {
            Log.w(TAG, "No activity for URL: " + uri);
        }
    }

    private String callbackSuccessPage(String token) {
        String quotedToken = JSONObject.quote(token);
        return "<!doctype html><html lang=\"zh-CN\"><head><meta charset=\"utf-8\">"
                + "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">"
                + "<title>登录成功</title>"
                + "<style>"
                + "html,body{height:100%;margin:0;background:#fff8f1;color:#1f1b13;"
                + "font-family:system-ui,-apple-system,'Noto Sans SC',sans-serif;}"
                + "main{min-height:100%;display:flex;flex-direction:column;align-items:center;"
                + "justify-content:center;gap:12px;padding:24px;box-sizing:border-box;}"
                + "h1{font-size:24px;font-weight:500;margin:0;}"
                + "p{font-size:14px;color:#4c4639;margin:0;}"
                + "</style></head><body><main><h1>登录成功</h1>"
                + "<p>正在返回雨酱牌…</p></main><script>"
                + "try{localStorage.setItem('accessToken', " + quotedToken + ");"
                + "window.location.replace('/');}"
                + "catch(e){document.body.innerHTML='<main><h1>登录成功但无法保存凭据</h1>"
                + "<p>'+String(e)+'</p></main>';}"
                + "</script></body></html>";
    }

    private String callbackErrorPage(String message) {
        String safeMessage = TextUtils.htmlEncode(message == null ? "登录失败。" : message);
        return "<!doctype html><html lang=\"zh-CN\"><head><meta charset=\"utf-8\">"
                + "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">"
                + "<title>登录失败</title>"
                + "<style>"
                + "html,body{height:100%;margin:0;background:#fff8f1;color:#1f1b13;"
                + "font-family:system-ui,-apple-system,'Noto Sans SC',sans-serif;}"
                + "main{min-height:100%;display:flex;flex-direction:column;align-items:center;"
                + "justify-content:center;gap:16px;padding:24px;box-sizing:border-box;text-align:center;}"
                + "h1{font-size:24px;font-weight:500;margin:0;}"
                + "p{max-width:28rem;font-size:14px;line-height:1.6;color:#4c4639;margin:0;}"
                + "a{display:inline-flex;align-items:center;justify-content:center;height:40px;"
                + "padding:0 24px;border-radius:999px;background:#745b0c;color:#fff;"
                + "text-decoration:none;font-size:14px;font-weight:500;}"
                + "</style></head><body><main><h1>GitHub 登录失败</h1>"
                + "<p>" + safeMessage + "</p><a href=\"/\">返回雨酱牌</a></main></body></html>";
    }

    private WebResourceResponse htmlResponse(String html) {
        Map<String, String> headers = new HashMap<>();
        headers.put("Cache-Control", "no-store");
        return new WebResourceResponse(
                "text/html",
                "utf-8",
                200,
                "OK",
                headers,
                new ByteArrayInputStream(html.getBytes(StandardCharsets.UTF_8)));
    }

    private static WebResourceResponse textResponse(int status, String reason, String body) {
        Map<String, String> headers = new HashMap<>();
        headers.put("Cache-Control", "no-store");
        return new WebResourceResponse(
                "text/plain",
                "utf-8",
                status,
                reason,
                headers,
                new ByteArrayInputStream(body.getBytes(StandardCharsets.UTF_8)));
    }

    private static String readFully(InputStream stream) throws IOException {
        if (stream == null) {
            return "";
        }
        try (InputStream input = stream; ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[8192];
            int read;
            while ((read = input.read(buffer)) != -1) {
                output.write(buffer, 0, read);
            }
            return output.toString(StandardCharsets.UTF_8.name());
        }
    }

    private static String safePath(Uri uri) {
        String path = uri.getPath();
        return path == null || path.isEmpty() ? "/" : path;
    }

    private static boolean hasExtension(String path) {
        int slash = path.lastIndexOf('/');
        int dot = path.lastIndexOf('.');
        return dot > slash;
    }

    private static boolean isText(String mime) {
        return mime.startsWith("text/")
                || mime.equals("application/javascript")
                || mime.equals("application/json")
                || mime.equals("image/svg+xml");
    }

    private static String mimeType(String path) {
        String lower = path.toLowerCase(Locale.ROOT);
        if (lower.endsWith(".html") || lower.endsWith(".htm")) {
            return "text/html";
        }
        if (lower.endsWith(".js") || lower.endsWith(".mjs")) {
            return "application/javascript";
        }
        if (lower.endsWith(".css")) {
            return "text/css";
        }
        if (lower.endsWith(".json") || lower.endsWith(".webmanifest")) {
            return "application/json";
        }
        if (lower.endsWith(".svg")) {
            return "image/svg+xml";
        }
        if (lower.endsWith(".png")) {
            return "image/png";
        }
        if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) {
            return "image/jpeg";
        }
        if (lower.endsWith(".webp")) {
            return "image/webp";
        }
        if (lower.endsWith(".gif")) {
            return "image/gif";
        }
        if (lower.endsWith(".ico")) {
            return "image/x-icon";
        }
        if (lower.endsWith(".wasm")) {
            return "application/wasm";
        }
        if (lower.endsWith(".woff")) {
            return "font/woff";
        }
        if (lower.endsWith(".woff2")) {
            return "font/woff2";
        }
        if (lower.endsWith(".ttf")) {
            return "font/ttf";
        }
        if (lower.endsWith(".otf")) {
            return "font/otf";
        }
        if (lower.endsWith(".mp3")) {
            return "audio/mpeg";
        }
        if (lower.endsWith(".ogg")) {
            return "audio/ogg";
        }
        if (lower.endsWith(".mp4")) {
            return "video/mp4";
        }
        return "application/octet-stream";
    }

    private boolean isTrustedPage() {
        Uri uri = Uri.parse(currentUrl == null ? "" : currentUrl);
        return "https".equals(uri.getScheme()) && APP_HOST.equals(uri.getHost());
    }

    private static String jsonError(String message) {
        try {
            JSONObject result = new JSONObject();
            result.put("error", message == null ? "native request failed" : message);
            return result.toString();
        } catch (Exception ignored) {
            return "{\"error\":\"native request failed\"}";
        }
    }

    private String nativeHttpRequest(String method, String url, String headersJson, String body) {
        HttpURLConnection connection = null;
        try {
            Uri uri = Uri.parse(url);
            String host = uri.getHost();
            if (!"https".equals(uri.getScheme()) || host == null
                    || !(APP_HOST.equals(host)
                    || host.endsWith(".piovium.org")
                    || host.equals("avatars.githubusercontent.com")
                    || host.equals("github.com")
                    || host.equals("api.github.com")
                    || host.equals("raw.githubusercontent.com"))) {
                return jsonError("unsupported host");
            }
            connection = (HttpURLConnection) new URL(url).openConnection();
            connection.setInstanceFollowRedirects(true);
            connection.setConnectTimeout(20000);
            connection.setReadTimeout(60000);
            connection.setRequestMethod(method);
            JSONObject inputHeaders = new JSONObject(
                    headersJson == null || headersJson.isEmpty() ? "{}" : headersJson);
            Iterator<String> names = inputHeaders.keys();
            while (names.hasNext()) {
                String name = names.next();
                String value = inputHeaders.optString(name, null);
                if (value == null) {
                    continue;
                }
                String lower = name.toLowerCase(Locale.ROOT);
                if (lower.equals("host")
                        || lower.equals("connection")
                        || lower.equals("content-length")
                        || lower.equals("transfer-encoding")
                        || lower.equals("accept-encoding")
                        || lower.equals("cookie")
                        || lower.equals("user-agent")
                        || lower.equals("origin")
                        || lower.equals("referer")) {
                    continue;
                }
                connection.setRequestProperty(name, value);
            }
            connection.setRequestProperty("Accept-Encoding", "identity");
            if (webViewUserAgent != null && !webViewUserAgent.isEmpty()) {
                connection.setRequestProperty("User-Agent", webViewUserAgent);
            }
            if (APP_HOST.equals(host) && safePath(uri).startsWith(API_PREFIX)) {
                connection.setRequestProperty("Origin", "https://" + APP_HOST);
                connection.setRequestProperty("Referer", "https://" + APP_HOST + "/");
            }
            String cookie = CookieManager.getInstance().getCookie(url);
            if (cookie != null && !cookie.isEmpty()) {
                connection.setRequestProperty("Cookie", cookie);
            }
            byte[] bodyBytes = body == null ? new byte[0] : body.getBytes(StandardCharsets.UTF_8);
            boolean hasBody = bodyBytes.length > 0
                    && !"GET".equalsIgnoreCase(method)
                    && !"HEAD".equalsIgnoreCase(method);
            if (hasBody) {
                connection.setDoOutput(true);
                connection.setFixedLengthStreamingMode(bodyBytes.length);
            }
            if (hasBody) {
                try (OutputStream output = connection.getOutputStream()) {
                    output.write(bodyBytes);
                }
            }
            int status = connection.getResponseCode();
            String message = connection.getResponseMessage();
            InputStream input = status >= 400
                    ? connection.getErrorStream()
                    : connection.getInputStream();
            String responseBody = input == null ? "" : readFully(input);
            JSONObject responseHeaders = new JSONObject();
            for (Map.Entry<String, List<String>> entry :
                    connection.getHeaderFields().entrySet()) {
                String name = entry.getKey();
                if (name == null || entry.getValue() == null) {
                    continue;
                }
                String lower = name.toLowerCase(Locale.ROOT);
                if (lower.equals("set-cookie")) {
                    for (String value : entry.getValue()) {
                        CookieManager.getInstance().setCookie(url, value);
                    }
                    continue;
                }
                if (lower.equals("content-encoding")
                        || lower.equals("transfer-encoding")
                        || lower.equals("connection")
                        || lower.equals("content-length")) {
                    continue;
                }
                responseHeaders.put(name, TextUtils.join(", ", entry.getValue()));
            }
            CookieManager.getInstance().flush();
            JSONObject result = new JSONObject();
            result.put("status", status);
            result.put("statusText", message == null ? "" : message);
            result.put("headers", responseHeaders);
            result.put("body", responseBody);
            return result.toString();
        } catch (Exception error) {
            Log.w(TAG, "Native request failed: " + method + " " + url, error);
            if (connection != null) {
                connection.disconnect();
            }
            return jsonError(error.getClass().getSimpleName() + ": " + error.getMessage());
        }
    }

    private final class AndroidBridge {
        @JavascriptInterface
        public String nativeRequest(String method, String url, String headersJson, String body) {
            if (!isTrustedPage()) {
                return jsonError("untrusted page");
            }
            return nativeHttpRequest(method, url, headersJson, body);
        }

        @JavascriptInterface
        public void copyText(final String text) {
            if (!isTrustedPage() || text == null) {
                return;
            }
            runOnUiThread(() -> {
                ClipboardManager clipboard = (ClipboardManager)
                        getSystemService(Context.CLIPBOARD_SERVICE);
                if (clipboard != null) {
                    clipboard.setPrimaryClip(ClipData.newPlainText("雨酱牌", text));
                }
            });
        }

        @JavascriptInterface
        public void saveBase64(final String filename, final String base64) {
            if (!isTrustedPage() || filename == null || base64 == null) {
                return;
            }
            final String safeName = sanitizeFilename(filename);
            byte[] bytes;
            try {
                bytes = Base64.decode(base64, Base64.DEFAULT);
            } catch (IllegalArgumentException e) {
                runOnUiThread(() -> Toast.makeText(
                        MainActivity.this, "下载失败：数据无效", Toast.LENGTH_SHORT).show());
                return;
            }
            String result;
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    saveToMediaStore(safeName, bytes);
                    result = "已保存到 Download/雨酱牌/" + safeName;
                } else {
                    File dir = new File(
                            getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), "雨酱牌");
                    if (!dir.exists() && !dir.mkdirs()) {
                        throw new IOException("Cannot create download directory");
                    }
                    File file = new File(dir, safeName);
                    try (OutputStream output = new FileOutputStream(file)) {
                        output.write(bytes);
                    }
                    result = "已保存到 " + file.getAbsolutePath();
                }
            } catch (Exception e) {
                Log.w(TAG, "Could not save download", e);
                result = "下载失败：" + e.getMessage();
            }
            final String message = result;
            runOnUiThread(() -> Toast.makeText(
                    MainActivity.this, message, Toast.LENGTH_LONG).show());
        }

    }

    private static String sanitizeFilename(String filename) {
        String name = filename.replace("\\", "/");
        int slash = name.lastIndexOf('/');
        if (slash >= 0) {
            name = name.substring(slash + 1);
        }
        name = name.replaceAll("[\\\\/:*?\"<>|]", "_").trim();
        if (name.isEmpty()) {
            name = "download.json";
        }
        if (name.length() > 96) {
            name = name.substring(0, 96);
        }
        return name;
    }

    private void saveToMediaStore(String filename, byte[] bytes) throws IOException {
        String mime = filename.toLowerCase(Locale.ROOT).endsWith(".json")
                ? "application/json"
                : "application/octet-stream";
        ContentValues values = new ContentValues();
        values.put(MediaStore.MediaColumns.DISPLAY_NAME, filename);
        values.put(MediaStore.MediaColumns.MIME_TYPE, mime);
        values.put(MediaStore.MediaColumns.RELATIVE_PATH,
                Environment.DIRECTORY_DOWNLOADS + "/雨酱牌");
        values.put(MediaStore.MediaColumns.IS_PENDING, 1);
        Uri collection = MediaStore.Downloads.EXTERNAL_CONTENT_URI;
        Uri uri = getContentResolver().insert(collection, values);
        if (uri == null) {
            throw new IOException("Cannot create download entry");
        }
        try (OutputStream output = getContentResolver().openOutputStream(uri)) {
            if (output == null) {
                throw new IOException("Cannot open download entry");
            }
            output.write(bytes);
        } catch (IOException e) {
            getContentResolver().delete(uri, null, null);
            throw e;
        }
        ContentValues done = new ContentValues();
        done.put(MediaStore.MediaColumns.IS_PENDING, 0);
        getContentResolver().update(uri, done, null, null);
    }

    private final class DialogChromeClient extends WebChromeClient {
        @Override
        public boolean onShowFileChooser(
                WebView view,
                ValueCallback<Uri[]> callback,
                FileChooserParams fileChooserParams) {
            if (pendingFileChooser != null) {
                pendingFileChooser.onReceiveValue(null);
            }
            pendingFileChooser = callback;
            Intent intent;
            try {
                intent = fileChooserParams.createIntent();
                intent.addCategory(Intent.CATEGORY_OPENABLE);
            } catch (Exception e) {
                intent = new Intent(Intent.ACTION_GET_CONTENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("*/*");
            }
            try {
                startActivityForResult(intent, FILE_CHOOSER_REQUEST_CODE);
            } catch (Exception e) {
                pendingFileChooser = null;
                callback.onReceiveValue(null);
                return false;
            }
            return true;
        }

        @Override
        public void onShowCustomView(View view, CustomViewCallback callback) {
            if (fullscreenView != null || fullscreenContainer == null) {
                callback.onCustomViewHidden();
                return;
            }
            fullscreenView = view;
            fullscreenCallback = callback;
            if (webView != null) {
                webView.setVisibility(View.GONE);
            }
            fullscreenContainer.removeAllViews();
            fullscreenContainer.addView(view, new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT));
            fullscreenContainer.setVisibility(View.VISIBLE);
            hideSystemBars();
        }

        @Override
        public void onHideCustomView() {
            exitFullscreenView(true);
        }

        @Override
        public boolean onConsoleMessage(ConsoleMessage message) {
            Log.d(TAG, message.message()
                    + " (" + message.sourceId() + ":" + message.lineNumber() + ")");
            return true;
        }

        @Override
        public boolean onJsAlert(
                WebView view, String url, String message, final JsResult result) {
            new AlertDialog.Builder(MainActivity.this)
                    .setMessage(message)
                    .setPositiveButton(android.R.string.ok,
                            (dialog, which) -> result.confirm())
                    .setOnCancelListener(dialog -> result.cancel())
                    .show();
            return true;
        }

        @Override
        public boolean onJsConfirm(
                WebView view, String url, String message, final JsResult result) {
            new AlertDialog.Builder(MainActivity.this)
                    .setMessage(message)
                    .setPositiveButton(android.R.string.ok,
                            (dialog, which) -> result.confirm())
                    .setNegativeButton(android.R.string.cancel,
                            (dialog, which) -> result.cancel())
                    .setOnCancelListener(dialog -> result.cancel())
                    .show();
            return true;
        }

        @Override
        public boolean onJsPrompt(
                WebView view, String url, String message, String defaultValue,
                final JsPromptResult result) {
            final EditText input = new EditText(MainActivity.this);
            input.setSingleLine(false);
            input.setMinLines(2);
            input.setMaxLines(5);
            input.setText(defaultValue == null ? "" : defaultValue);
            new AlertDialog.Builder(MainActivity.this)
                    .setTitle(message)
                    .setView(input)
                    .setPositiveButton(android.R.string.ok,
                            (dialog, which) -> result.confirm(input.getText().toString()))
                    .setNegativeButton(android.R.string.cancel,
                            (dialog, which) -> result.cancel())
                    .setOnCancelListener(dialog -> result.cancel())
                    .show();
            return true;
        }
    }
}
