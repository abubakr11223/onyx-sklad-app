package uz.onyx.sklad;

import android.app.DownloadManager;
import android.content.Context;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.webkit.CookieManager;
import android.webkit.URLUtil;
import android.widget.Toast;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Плагины самого приложения регистрируются до super.onCreate (Capacitor).
        registerPlugin(OnyxPushPlugin.class);
        super.onCreate(savedInstanceState);
        // Файлы (Excel-отчёты, архив текстур, документы поставки): WebView сам
        // ничего не скачивает — отдаём ссылку системному загрузчику вместе с
        // cookie сессии. Файл попадает в «Загрузки», готовность — в уведомлении.
        getBridge()
            .getWebView()
            .setDownloadListener((url, userAgent, contentDisposition, mimeType, contentLength) -> {
                if (url == null || !(url.startsWith("https://") || url.startsWith("http://"))) {
                    return;
                }
                try {
                    String name = URLUtil.guessFileName(url, contentDisposition, mimeType);
                    DownloadManager.Request request = new DownloadManager.Request(Uri.parse(url));
                    String cookies = CookieManager.getInstance().getCookie(url);
                    if (cookies != null) {
                        request.addRequestHeader("Cookie", cookies);
                    }
                    if (userAgent != null) {
                        request.addRequestHeader("User-Agent", userAgent);
                    }
                    if (mimeType != null && !mimeType.isEmpty()) {
                        request.setMimeType(mimeType);
                    }
                    request.setTitle(name);
                    request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                        request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name);
                    } else {
                        // До Android 10 общая папка требует разрешения — кладём в папку приложения.
                        request.setDestinationInExternalFilesDir(this, Environment.DIRECTORY_DOWNLOADS, name);
                    }
                    DownloadManager manager = (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
                    if (manager != null) {
                        manager.enqueue(request);
                        Toast.makeText(this, name, Toast.LENGTH_SHORT).show();
                    }
                } catch (Exception e) {
                    Toast.makeText(this, "Не удалось скачать файл", Toast.LENGTH_SHORT).show();
                }
            });
    }
}
