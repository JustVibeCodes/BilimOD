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

    private static int withAlpha(int color, int alpha) {
        return Color.argb(Math.max(0, Math.min(255, alpha)), Color.red(color), Color.green(color), Color.blue(color));
    }

    private static Bitmap drawBg(String style, int acCol, int dpW, int dpH, float progress) {
        int w = Math.max(260, Math.min(480, (int) (Math.max(180, dpW) * 1.65f)));
        int h = Math.max(115, Math.min(220, (int) (Math.max(70, dpH) * 1.65f)));
        Bitmap bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(bmp);
        float strokeW = "nothing".equals(style) ? 2.6f : 1.6f;
        RectF r = new RectF(strokeW, strokeW, w - strokeW, h - strokeW);
        float rad = Math.min(40f, h * 0.27f);

        Path clip = new Path();
        clip.addRoundRect(r, rad, rad, Path.Direction.CW);

        Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG);
        Paint glow = new Paint(Paint.ANTI_ALIAS_FLAG);
        Paint glow2 = new Paint(Paint.ANTI_ALIAS_FLAG);
        Paint sheen = new Paint(Paint.ANTI_ALIAS_FLAG);
        Paint stroke = new Paint(Paint.ANTI_ALIAS_FLAG);
        stroke.setStyle(Paint.Style.STROKE);
        stroke.setStrokeWidth(strokeW);

        boolean isLight = "light".equals(style);
        if ("midnight".equals(style)) {
            fill.setShader(new LinearGradient(0, 0, w, h, Color.parseColor("#CC0A1530"), Color.parseColor("#E00B1C3D"), Shader.TileMode.CLAMP));
            glow.setShader(new RadialGradient(w * 0.14f, h * 0.12f, w * 0.54f, withAlpha(acCol, 64), Color.TRANSPARENT, Shader.TileMode.CLAMP));
            glow2.setShader(new RadialGradient(w * 0.88f, h * 0.88f, w * 0.42f, Color.parseColor("#2A818CF8"), Color.TRANSPARENT, Shader.TileMode.CLAMP));
            stroke.setShader(new LinearGradient(0, 0, 0, h, Color.parseColor("#6693C5FD"), Color.parseColor("#1A60A5FA"), Shader.TileMode.CLAMP));
        } else if ("emerald".equals(style)) {
            fill.setShader(new LinearGradient(0, 0, w, h, Color.parseColor("#CC061716"), Color.parseColor("#E00A2420"), Shader.TileMode.CLAMP));
            glow.setShader(new RadialGradient(w * 0.14f, h * 0.12f, w * 0.54f, Color.parseColor("#422DD4BF"), Color.TRANSPARENT, Shader.TileMode.CLAMP));
            glow2.setShader(new RadialGradient(w * 0.86f, h * 0.85f, w * 0.42f, Color.parseColor("#2AA78BFA"), Color.TRANSPARENT, Shader.TileMode.CLAMP));
            stroke.setShader(new LinearGradient(0, 0, 0, h, Color.parseColor("#665EEAD4"), Color.parseColor("#1A10B981"), Shader.TileMode.CLAMP));
        } else if ("nothing".equals(style)) {
            fill.setColor(Color.parseColor("#EE040407"));
            glow.setShader(new RadialGradient(w * 0.88f, h * 0.15f, w * 0.44f, Color.parseColor("#35FF2E4C"), Color.TRANSPARENT, Shader.TileMode.CLAMP));
            glow2.setColor(Color.TRANSPARENT);
            stroke.setColor(Color.parseColor("#CCFF2E4C"));
        } else if (isLight) {
            fill.setShader(new LinearGradient(0, 0, w, h, Color.parseColor("#E8F8FAFC"), Color.parseColor("#DCEEF2F9"), Shader.TileMode.CLAMP));
            glow.setShader(new RadialGradient(w * 0.15f, h * 0.15f, w * 0.5f, withAlpha(acCol, 28), Color.TRANSPARENT, Shader.TileMode.CLAMP));
            glow2.setColor(Color.TRANSPARENT);
            stroke.setColor(Color.parseColor("#2E0F172A"));
        } else if ("oled".equals(style)) {
            fill.setShader(new LinearGradient(0, 0, w, h, Color.parseColor("#EE080A10"), Color.parseColor("#F5030407"), Shader.TileMode.CLAMP));
            glow.setShader(new RadialGradient(w * 0.12f, h * 0.10f, w * 0.46f, withAlpha(acCol, 38), Color.TRANSPARENT, Shader.TileMode.CLAMP));
            glow2.setColor(Color.TRANSPARENT);
            stroke.setShader(new LinearGradient(0, 0, 0, h, Color.parseColor("#47FFFFFF"), Color.parseColor("#14FFFFFF"), Shader.TileMode.CLAMP));
        } else {
            // Default: Prism Translucent Dark Bento Glass ("glass")
            fill.setShader(new LinearGradient(0, 0, w, h, Color.parseColor("#BF0E1422"), Color.parseColor("#D806080F"), Shader.TileMode.CLAMP));
            glow.setShader(new RadialGradient(w * 0.14f, h * 0.08f, w * 0.58f, withAlpha(acCol, 60), Color.TRANSPARENT, Shader.TileMode.CLAMP));
            glow2.setShader(new RadialGradient(w * 0.90f, h * 0.86f, w * 0.44f, Color.parseColor("#26818CF8"), Color.TRANSPARENT, Shader.TileMode.CLAMP));
            stroke.setShader(new LinearGradient(0, 0, 0, h, Color.parseColor("#66FFFFFF"), Color.parseColor("#1AFFFFFF"), Shader.TileMode.CLAMP));
        }

        c.save();
        c.clipPath(clip);
        c.drawRect(r, fill);
        c.drawRect(r, glow);
        c.drawRect(r, glow2);
        if (!isLight) {
            sheen.setShader(new LinearGradient(0, 0, 0, h * 0.46f, Color.parseColor("#18FFFFFF"), Color.TRANSPARENT, Shader.TileMode.CLAMP));
            c.drawRect(r.left, r.top, r.right, r.top + h * 0.46f, sheen);
        }
        // Subtle live lesson progress bar along bottom edge when a lesson is active
        if (progress > 0f && progress <= 1f) {
            float barH = 5.5f;
            float barY = r.bottom - barH;
            Paint track = new Paint(Paint.ANTI_ALIAS_FLAG);
            track.setColor(isLight ? Color.parseColor("#1A0F172A") : Color.parseColor("#1FFFFFFF"));
            c.drawRect(r.left, barY, r.right, r.bottom, track);

            Paint prog = new Paint(Paint.ANTI_ALIAS_FLAG);
            float fillW = r.left + (r.width() * progress);
            prog.setShader(new LinearGradient(r.left, barY, Math.max(r.left + 8f, fillW), barY, Color.parseColor("#34D399"), acCol, Shader.TileMode.CLAMP));
            c.drawRect(r.left, barY, fillW, r.bottom, prog);
        }
        c.restore();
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
            String style = sp.getString("style", "glass");
            String accent = sp.getString("accent", "#38BDF8");
            boolean showAvg = sp.getBoolean("showAvg", true);

            Calendar cal = Calendar.getInstance(TimeZone.getTimeZone("GMT+05:00"));
            int dw = cal.get(Calendar.DAY_OF_WEEK) - 1;
            int nowM = cal.get(Calendar.HOUR_OF_DAY) * 60 + cal.get(Calendar.MINUTE);
            long nextRefreshMs = 20 * 60_000L;
            float liveProgress = 0f;

            String badge = "BILIMOS • " + qLabel;
            String main = (c5 + c4 > 0) ? ("Пятёрок: " + c5 + " • Четвёрок: " + c4) : "Расписание не загружено";
            String sub = (c5 + c4 > 0) ? ("GPA " + gpa + " • Нажми чтобы открыть") : "Открой BilimOS → Уроки";
            String time = "";

            try {
                JSONObject tt = new JSONObject(ttStr != null ? ttStr : "{}");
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
                            liveProgress = Math.max(0.05f, Math.min(1f, (float) (nowM - st) / Math.max(1, en - st)));
                            nextRefreshMs = Math.min(lf, 5) * 60_000L;
                            badge = "ИДЁТ • " + l.optString("st") + "–" + l.optString("en");
                            main = nm + (rm.isEmpty() ? "" : " • каб. " + rm);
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
            if ("nothing".equals(style)) accent = "#FF2E4C";
            int acCol;
            try { acCol = Color.parseColor(accent); } catch (Exception e) { acCol = Color.parseColor("#38BDF8"); }
            int txCol = light ? Color.parseColor("#0F172A") : Color.parseColor("#F8FAFC");
            int muCol = light ? Color.parseColor("#475569") : Color.parseColor("#94A3B8");
            boolean hasAvg = showAvg && avg != null && !avg.isEmpty() && !"—".equals(avg);

            Intent it = new Intent(ctx, MainActivity.class);
            it.setAction(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER);
            it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            PendingIntent pi = PendingIntent.getActivity(ctx, 0, it, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

            for (int id : ids) {
                Bundle opt = awm.getAppWidgetOptions(id);
                int wDp = opt != null ? opt.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 260) : 260;
                int hDp = opt != null ? opt.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 90) : 90;

                RemoteViews rv = new RemoteViews(ctx.getPackageName(), R.layout.widget_bilimos);
                rv.setImageViewBitmap(R.id.w_bg, drawBg(style, acCol, wDp, hDp, liveProgress));
                rv.setTextViewText(R.id.w_badge, badge);
                rv.setTextColor(R.id.w_badge, acCol);
                rv.setTextViewText(R.id.w_main, main);
                rv.setTextColor(R.id.w_main, txCol);
                rv.setTextViewText(R.id.w_sub, sub);
                rv.setTextColor(R.id.w_sub, muCol);
                rv.setViewVisibility(R.id.w_time, time.isEmpty() ? View.GONE : View.VISIBLE);
                rv.setTextViewText(R.id.w_time, time);
                rv.setTextColor(R.id.w_time, acCol);
                rv.setViewVisibility(R.id.w_avg, hasAvg ? View.VISIBLE : View.GONE);
                rv.setTextViewText(R.id.w_avg, hasAvg ? avg : "");
                rv.setOnClickPendingIntent(R.id.w_root, pi);
                awm.updateAppWidget(id, rv);
            }
            scheduleTick(ctx, nextRefreshMs);
        } catch (Exception ignored) {}
    }
}
