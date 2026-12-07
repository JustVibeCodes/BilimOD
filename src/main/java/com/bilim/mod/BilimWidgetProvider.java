package com.bilim.mod;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.*;
import android.graphics.Color;
import android.os.Build;
import android.widget.RemoteViews;

public class BilimWidgetProvider extends AppWidgetProvider {
    @Override public void onUpdate(Context ctx, AppWidgetManager awm, int[] ids) {
        updateAllWidgets(ctx);
    }

    public static void updateAllWidgets(Context ctx) {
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

            int bgRes = R.drawable.w_bg_oled;
            int bgFallback = Color.parseColor("#090A0F");
            boolean light = false;

            if ("midnight".equals(style)) {
                bgRes = R.drawable.w_bg_midnight;
                bgFallback = Color.parseColor("#0B152C");
            } else if ("nothing".equals(style)) {
                bgRes = R.drawable.w_bg_nothing;
                bgFallback = Color.BLACK;
                accent = "#D71921";
            } else if ("light".equals(style)) {
                bgRes = R.drawable.w_bg_light;
                bgFallback = Color.parseColor("#F6F8FC");
                light = true;
            }

            int acCol;
            try { acCol = Color.parseColor(accent); } catch (Exception e) { acCol = Color.parseColor("#3B82F6"); }
            int txCol = light ? Color.parseColor("#0F172A") : Color.parseColor("#F5F5F7");
            int muCol = light ? Color.parseColor("#64748B") : Color.parseColor("#8E8E93");

            Intent it = new Intent(ctx, MainActivity.class);
            it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            int fl = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
            PendingIntent pi = PendingIntent.getActivity(ctx, 0, it, fl);

            RemoteViews rv = new RemoteViews(ctx.getPackageName(), R.layout.widget_bilimos);
            try { rv.setInt(R.id.w_root, "setBackgroundResource", bgRes); }
            catch (Exception e) { rv.setInt(R.id.w_root, "setBackgroundColor", bgFallback); }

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
