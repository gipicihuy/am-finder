package com.givy.amfinder;

import android.content.Context;
import android.view.View;
import android.webkit.WebView;

public class BackgroundWebView extends WebView {
    private volatile boolean keepVisible = false;

    public BackgroundWebView(Context context) {
        super(context);
    }

    public void setKeepVisible(boolean on) {
        keepVisible = on;
    }

    @Override
    protected void onWindowVisibilityChanged(int visibility) {
        if (keepVisible && visibility != View.VISIBLE) {
            super.onWindowVisibilityChanged(View.VISIBLE);
            return;
        }
        super.onWindowVisibilityChanged(visibility);
    }
}
