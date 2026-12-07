package com.bilim.mod;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.widget.RemoteViews;

public class BilimWidgetProvider extends AppWidgetProvider {
    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        updateAllWidgets(context);
    }

    public static void updateAllWidgets(Context context) {
        try {
            AppWidgetManager awm = AppWidgetManager.getInstance(context);
            int[] ids = awm.getAppWidgetIds(new ComponentName(context, BilimWidgetProvider.class));
            if (ids == null || ids.length == 0) return;

            SharedPreferences sp = context.getSharedPreferences("bos_widget", Context.MODE_PRIVATE);
            String title = sp.getString("title", "BilimOS • Уроки");
            String sub = sp.getString("sub", "Открой BilimOS для расписания");
            String next = sp.getString("next", "made by @Amircheki");
            String avg = sp.getString("avg", "—");

            Intent intent = new Intent(context, MainActivity.class);
            int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
            PendingIntent pi = PendingIntent.getActivity(context, 0, intent, flags);

            RemoteViews rv = new RemoteViews(context.getPackageName(), R.layout.widget_bilimos);
            rv.setTextViewText(R.id.w_title, title);
            rv.setTextViewText(R.id.w_sub, sub);
            rv.setTextViewText(R.id.w_next, next);
            rv.setTextViewText(R.id.w_avg, avg);
            rv.setOnClickPendingIntent(R.id.w_root, pi);

            awm.updateAppWidget(ids, rv);
        } catch (Exception ignored) {}
    }
}
