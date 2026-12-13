package com.booktape.app;

import android.graphics.Color;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import android.webkit.JavascriptInterface;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private static final int DARK_BG = Color.parseColor("#121212");
    private static final int LIGHT_BG = Color.parseColor("#F4F3EF");

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        Window window = getWindow();
        WindowCompat.setDecorFitsSystemWindows(window, false);
        applySystemBarAppearance(false);

        View content = findViewById(android.R.id.content);
        if (content != null) {
            content.setBackgroundColor(DARK_BG);
            ViewCompat.setOnApplyWindowInsetsListener(content, (view, windowInsets) -> {
                Insets bars = windowInsets.getInsets(
                    WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
                );
                Insets ime = windowInsets.getInsets(WindowInsetsCompat.Type.ime());
                view.setPadding(
                    bars.left,
                    bars.top,
                    bars.right,
                    Math.max(bars.bottom, ime.bottom)
                );
                return WindowInsetsCompat.CONSUMED;
            });
            ViewCompat.requestApplyInsets(content);
        }

        if (getBridge() != null && getBridge().getWebView() != null) {
            getBridge().getWebView().addJavascriptInterface(new NativeThemeBridge(), "BookTapeNative");
        }
    }

    private void applySystemBarAppearance(boolean isLight) {
        int color = isLight ? LIGHT_BG : DARK_BG;
        Window window = getWindow();
        window.getDecorView().setBackgroundColor(color);
        View content = findViewById(android.R.id.content);
        if (content != null) {
            content.setBackgroundColor(color);
        }
        WindowInsetsControllerCompat controller =
            WindowCompat.getInsetsController(window, window.getDecorView());
        if (controller != null) {
            controller.setAppearanceLightStatusBars(isLight);
            controller.setAppearanceLightNavigationBars(isLight);
        }
    }

    private final class NativeThemeBridge {
        @JavascriptInterface
        public void setLightTheme(final boolean isLight) {
            runOnUiThread(() -> applySystemBarAppearance(isLight));
        }
    }
}
