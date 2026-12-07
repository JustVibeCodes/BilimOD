package com.bilim.mod;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.*;
import android.graphics.*;
import android.os.Build;
import android.widget.RemoteViews;

public class BilimWidgetProvider extends AppWidgetProvider {
    @Override public void onUpdate(Context ctx, AppWidgetManager awm, int[] ids) {
        updateAll(ctx);
    }

    public static void updateAllWidgets(Context ctx) {
        updateAll(ctx);
    }

    private static Bitmap drawBg(String style) {
        int w = 420, h = 160;
        Bitmap bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(bmp);
        RectF r = new RectF(2f, 2f, w - 2f, h - 2f);
        float rad = 34f;

        Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG);
        Paint stroke = new Paint(Paint.ANTI_ALIAS_FLAG);
        stroke.setStyle(Paint.Style.STROKE);
        stroke.setStrokeWidth(2.5f);

        if ("midnight".equals(style)) {
            fill.setShader(new LinearGradient(0, 0, w, h,
                Color.parseColor("#F20B152C"), Color.parseColor("#F214264C"), Shader.TileMode.CLAMP));
            stroke.setColor(Color.parseColor("#4060A5FA"));
        } else if ("nothing".equals(style)) {
            fill.setColor(Color.parseColor("#F5000000"));
            stroke.setColor(Color.parseColor("#D71921"));
            stroke.setStrokeWidth(3.5f);
        } else if ("light".equals(style)) {
            fill.setColor(Color.parseColor("#F5F6F8FC"));
            stroke.setColor(Color.parseColor("#1F0F172A"));
        } else {
            fill.setColor(Color.parseColor("#F2090A0F"));
            stroke.setColor(Color.parseColor("#26FFFFFF"));
        }

        c.drawRoundRect(r, rad, rad, fill);
        c.drawRoundRect(r, rad, rad, stroke);
        return bmp;
    }

    public static void updateAll(Context ctx) {
        try {
            AppWidgetManager awm = AppWidgetManager.getInstance(ctx);
            int[] ids = awm.getAppWidgetIds(new ComponentName(ctx, BilimWidgetProvider.class));
            if (ids == null || ids.length == 0) return;

            SharedPreferences sp = ctx.getSharedPreferences("bos_widget", Context.MODE_PRIVATE);
            String badge = sp.getString("badge", "BILIMOS");
            String main = sp.getString("main", "Открой BilimOS");
            String sub = sp.getString("sub", "@amirchekih");
            String time = sp.getString("time", "");
            String avg = sp.getString("avg", "—");
            String style = sp.getString("style", "oled");
            String accent = sp.getString("accent", "#3B82F6");

            boolean light = "light".equals(style);
            if ("nothing".equals(style)) accent = "#D71921";

            int acCol;
            try { acCol = Color.parseColor(accent); } catch (Exception e) { acCol = Color.parseColor("#3B82F6"); }
            int txCol = light ? Color.parseColor("#0F172A") : Color.parseColor("#F5F5F7");
            int muCol = light ? Color.parseColor("#64748B") : Color.parseColor("#8E8E93");

            Intent it = new Intent(ctx, MainActivity.class);
            it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            int fl = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
            PendingIntent pi = PendingIntent.getActivity(ctx, 0, it, fl);

            RemoteViews rv = new RemoteViews(ctx.getPackageName(), R.layout.widget_bilimos);
            rv.setImageViewBitmap(R.id.w_bg, drawBg(style));
            rv.setTextViewText(R.id.w_badge, badge);
            rv.setTextColor(R.id.w_badge, acCol);
            rv.setTextViewText(R.id.w_main, main);
            rv.setTextColor(R.id.w_main, txCol);
            rv.setTextViewText(R.id.w_sub, sub);
            rv.setTextColor(R.id.w_sub, muCol);
            rv.setTextViewText(R.id.w_time, time);
            rv.setTextColor(R.id.w_time, acCol);
            rv.setTextViewText(R.id.w_avg, avg);
            rv.setOnClickPendingIntent(R.id.w_root, pi);

            awm.updateAppWidget(ids, rv);
        } catch (Exception ignored) {}
    }
}
