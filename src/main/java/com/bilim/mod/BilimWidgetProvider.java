package com.bilim.mod;

import android.app.*;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.*;
import android.graphics.*;
import android.os.*;
import android.view.View;
import android.widget.RemoteViews;
import org.json.*;
import java.util.*;

public class BilimWidgetProvider extends AppWidgetProvider {
    private static final String[] DAYS = {"ВС", "ПН", "ВТ", "СР", "ЧТ", "ПТ", "СБ"};
    private static final String ACT_TICK = "com.bilim.mod.WIDGET_TICK";

    @Override public void onReceive(Context ctx, Intent intent) {
        super.onReceive(ctx, intent);
        if (intent != null && ACT_TICK.equals(intent.getAction())) updateAll(ctx);
    }

    @Override public void onUpdate(Context ctx, AppWidgetManager awm, int[] ids) { updateAll(ctx); }
    @Override public void onAppWidgetOptionsChanged(Context ctx, AppWidgetManager awm, int id, Bundle opt) { updateAll(ctx); }
    @Override public void onDisabled(Context ctx) {
        try {
            AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
            if (am != null) am.cancel(tickPi(ctx));
        } catch (Exception ignored) {}
    }

    public static void updateAllWidgets(Context ctx) { updateAll(ctx); }

    private static PendingIntent tickPi(Context ctx) {
        Intent i = new Intent(ctx, BilimWidgetProvider.class).setAction(ACT_TICK);
        return PendingIntent.getBroadcast(ctx, 404, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static void scheduleTick(Context ctx, long delayMs) {
        try {
            AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
            if (am == null) return;
            long trig = System.currentTimeMillis() + Math.max(60_000L, Math.min(delayMs, 30 * 60_000L));
            am.setAndAllowWhileIdle(AlarmManager.RTC, trig, tickPi(ctx));
        } catch (Exception ignored) {}
    }

    private static int toMin(String hm) {
        try {
            String[] p = hm.split(":");
            return Integer.parseInt(p[0].trim()) * 60 + Integer.parseInt(p[1].trim());
        } catch (Exception e) { return -1; }
    }

    private static Bitmap drawBg(String style, int dpW, int dpH) {
        int w = Math.max(200, Math.min(360, (int) (Math.max(180, dpW) * 1.25f)));
        int h = Math.max(85, Math.min(180, (int) (Math.max(70, dpH) * 1.25f)));
        Bitmap bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(bmp);
        float strokeW = "nothing".equals(style) ? 3.0f : 1.8f;
        RectF r = new RectF(strokeW, strokeW, w - strokeW, h - strokeW);
        float rad = Math.min(32f, h * 0.24f);

        Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG);
        Paint stroke = new Paint(Paint.ANTI_ALIAS_FLAG);
        stroke.setStyle(Paint.Style.STROKE);
        stroke.setStrokeWidth(strokeW);

        if ("midnight".equals(style)) {
            fill.setShader(new LinearGradient(0, 0, w, h, Color.parseColor("#F50B152C"), Color.parseColor("#F5152952"), Shader.TileMode.CLAMP));
            stroke.setColor(Color.parseColor("#4D60A5FA"));
        } else if ("emerald".equals(style)) {
            fill.setShader(new LinearGradient(0, 0, w, h, Color.parseColor("#F5071712"), Color.parseColor("#F50F3025"), Shader.TileMode.CLAMP));
            stroke.setColor(Color.parseColor("#4D34D399"));
        } else if ("nothing".equals(style)) {
            fill.setColor(Color.parseColor("#FA000000"));
            stroke.setColor(Color.parseColor("#D71921"));
        } else if ("light".equals(style)) {
            fill.setColor(Color.parseColor("#FAF6F8FC"));
            stroke.setColor(Color.parseColor("#240F172A"));
        } else {
            fill.setColor(Color.parseColor("#F50B0C11"));
            stroke.setColor(Color.parseColor("#2BFFFFFF"));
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
            String ttStr = sp.getString("ttJson", "{}");
            String avg = sp.getString("avg", "—");
            int c5 = sp.getInt("c5", 0);
            int c4 = sp.getInt("c4", 0);
            String gpa = sp.getString("gpa", "—");
            String qLabel = sp.getString("qLabel", "BILIMOS");
            String style = sp.getString("style", "oled");
            String accent = sp.getString("accent", "#3B82F6");
            boolean showAvg = sp.getBoolean("showAvg", true);

            Calendar cal = Calendar.getInstance(TimeZone.getTimeZone("GMT+05:00"));
            int dw = cal.get(Calendar.DAY_OF_WEEK) - 1;
            int nowM = cal.get(Calendar.HOUR_OF_DAY) * 60 + cal.get(Calendar.MINUTE);
            long nextRefreshMs = 20 * 60_000L;

            String badge = "BILIMOS • " + qLabel;
            String main = (c5 + c4 > 0) ? ("Пятёрок: " + c5 + " • Четвёрок: " + c4) : "Расписание не загружено";
            String sub = (c5 + c4 > 0) ? ("GPA " + gpa + " • Нажми чтобы открыть") : "Открой BilimOS → Уроки";
            String time = "";

            try {
                JSONObject tt = new JSONObject(ttStr);
                JSONArray today = (dw >= 1 && dw <= 6) ? tt.optJSONArray(String.valueOf(dw)) : null;
                boolean found = false;

                if (today != null && today.length() > 0) {
                    for (int i = 0; i < today.length(); i++) {
                        JSONObject l = today.getJSONObject(i);
                        int st = toMin(l.optString("st", ""));
                        int en = toMin(l.optString("en", ""));
                        if (st < 0 || en < 0) continue;
                        String nm = l.optString("nm", "Урок");
                        String rm = l.optString("rm", "");

                        if (nowM >= st && nowM < en) {
                            int lf = en - nowM;
                            nextRefreshMs = Math.min(lf, 5) * 60_000L;
                            badge = "ИДЁТ • " + l.optString("st") + "–" + l.optString("en");
                            main = nm + (rm.isEmpty() ? "" : " (каб. " + rm + ")");
                            time = "ост. " + lf + "м";
                            StringBuilder sb = new StringBuilder();
                            for (int j = i + 1; j < Math.min(today.length(), i + 4); j++) {
                                JSONObject nx = today.getJSONObject(j);
                                if (sb.length() > 0) sb.append(" → ");
                                sb.append(nx.optString("nm")).append(" (").append(nx.optString("st")).append(")");
                            }
                            sub = sb.length() > 0 ? ("Далее: " + sb) : "Последний урок на сегодня";
                            found = true;
                            break;
                        } else if (nowM < st) {
                            int lf = st - nowM;
                            nextRefreshMs = Math.min(lf, 5) * 60_000L;
                            badge = (i == 0 ? "СКОРО 1-Й УРОК" : "ПЕРЕМЕНА") + " • " + DAYS[dw];
                            main = nm + " (" + l.optString("st") + ")";
                            time = "через " + lf + "м";
                            StringBuilder sb = new StringBuilder();
                            if (!rm.isEmpty()) sb.append("Каб. ").append(rm);
                            for (int j = i + 1; j < Math.min(today.length(), i + 3); j++) {
                                if (sb.length() > 0) sb.append(" • ");
                                sb.append(today.getJSONObject(j).optString("nm"));
                            }
                            sub = sb.length() > 0 ? sb.toString() : "Подготовься к уроку";
                            found = true;
                            break;
                        }
                    }
                }
                if (!found) {
                    for (int step = 1; step <= 7; step++) {
                        int cand = (dw + step) % 7;
                        if (cand == 0) continue;
                        JSONArray nxt = tt.optJSONArray(String.valueOf(cand));
                        if (nxt != null && nxt.length() > 0) {
                            JSONObject f = nxt.getJSONObject(0);
                            String dayLbl = (step == 1) ? ("ЗАВТРА (" + DAYS[cand] + ")") : ("ДАЛЕЕ (" + DAYS[cand] + ")");
                            badge = dayLbl + " • " + nxt.length() + " УР.";
                            main = "1. " + f.optString("nm") + " (" + f.optString("st") + ")";
                            StringBuilder sb = new StringBuilder();
                            for (int j = 1; j < Math.min(nxt.length(), 5); j++) {
                                if (sb.length() > 0) sb.append(" • ");
                                sb.append(j + 1).append(". ").append(nxt.getJSONObject(j).optString("nm"));
                            }
                            sub = sb.length() > 0 ? sb.toString() : "Нажми чтобы открыть BilimOS";
                            break;
                        }
                    }
                }
            } catch (Exception ignored) {}

            boolean light = "light".equals(style);
            if ("nothing".equals(style)) accent = "#D71921";
            else if ("emerald".equals(style)) accent = "#10B981";
            int acCol;
            try { acCol = Color.parseColor(accent); } catch (Exception e) { acCol = Color.parseColor("#3B82F6"); }
            int txCol = light ? Color.parseColor("#0F172A") : Color.parseColor("#F5F5F7");
            int muCol = light ? Color.parseColor("#64748B") : Color.parseColor("#94A3B8");

            Intent it = new Intent(ctx, MainActivity.class);
            it.setAction(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER);
            it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            PendingIntent pi = PendingIntent.getActivity(ctx, 0, it, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

            for (int id : ids) {
                Bundle opt = awm.getAppWidgetOptions(id);
                int wDp = opt != null ? opt.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 260) : 260;
                int hDp = opt != null ? opt.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 90) : 90;

                RemoteViews rv = new RemoteViews(ctx.getPackageName(), R.layout.widget_bilimos);
                rv.setImageViewBitmap(R.id.w_bg, drawBg(style, wDp, hDp));
                rv.setTextViewText(R.id.w_badge, badge);
                rv.setTextColor(R.id.w_badge, acCol);
                rv.setTextViewText(R.id.w_main, main);
                rv.setTextColor(R.id.w_main, txCol);
                rv.setTextViewText(R.id.w_sub, sub);
                rv.setTextColor(R.id.w_sub, muCol);
                rv.setTextViewText(R.id.w_time, time);
                rv.setTextColor(R.id.w_time, acCol);
                rv.setViewVisibility(R.id.w_avg, showAvg ? View.VISIBLE : View.GONE);
                rv.setTextViewText(R.id.w_avg, avg);
                rv.setOnClickPendingIntent(R.id.w_root, pi);
                awm.updateAppWidget(id, rv);
            }
            scheduleTick(ctx, nextRefreshMs);
        } catch (Exception ignored) {}
    }
}
