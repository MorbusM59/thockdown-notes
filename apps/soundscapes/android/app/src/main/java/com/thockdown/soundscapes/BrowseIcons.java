package com.thockdown.soundscapes;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.PorterDuff;
import android.graphics.PorterDuffXfermode;
import android.util.LruCache;
import androidx.core.graphics.PathParser;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.Locale;

/** Rasterize the mobile solid glyphs on transparent 256px canvases. */
final class BrowseIcons {
    private final LruCache<String, Bitmap> cache = new LruCache<>(24);
    private final JSONObject data;

    BrowseIcons(Context context) {
        JSONObject loaded;
        try (BufferedReader in = new BufferedReader(new InputStreamReader(
                context.getAssets().open("browse-icons.json"), StandardCharsets.UTF_8))) {
            loaded = new JSONObject(in.readLine());
        } catch (Exception e) {
            android.util.Log.w("Soundkeeper", "Cannot load browser icons", e);
            loaded = new JSONObject();
        }
        data = loaded;
    }

    Bitmap assigned(String group, String id, String icon, String name, boolean active) {
        JSONObject defaults = data.optJSONObject(group);
        if ((icon.isEmpty() || "null".equals(icon)) && defaults != null) icon = defaults.optString(id);
        return render(icon, name, active);
    }

    Bitmap action(String icon, boolean active) {
        return render(icon, "?", active);
    }

    private Bitmap render(String icon, String name, boolean active) {
        icon = icon.substring(icon.lastIndexOf(' ') + 1);
        JSONObject aliases = data.optJSONObject("aliases");
        JSONObject icons = data.optJSONObject("icons");
        if (aliases != null && icons != null && !icons.has(icon)) icon = aliases.optString(icon, icon);
        JSONArray shape = icons == null ? null : icons.optJSONArray(icon);
        String mark = shape == null ? initials(name) : "";
        String key = active + ":" + icon + ":" + mark;
        Bitmap cached = cache.get(key);
        if (cached != null) return cached;
        Bitmap bitmap = Bitmap.createBitmap(256, 256, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(bitmap);
        Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        paint.setColor(Color.WHITE);
        canvas.translate(128, 128);
        if (active) {
            canvas.drawCircle(0, 0, 120, paint);
            paint.setXfermode(new PorterDuffXfermode(PorterDuff.Mode.CLEAR));
        }
        float size = active ? 148 : 196;
        if (shape != null) {
            float width = shape.optInt(0), height = shape.optInt(1);
            Path path = PathParser.createPathFromPathData(shape.optString(2));
            float scale = size / Math.max(width, height);
            canvas.scale(scale, scale);
            canvas.translate(-width / 2, -height / 2);
            canvas.drawPath(path, paint);
        } else {
            paint.setFakeBoldText(true);
            paint.setTextAlign(Paint.Align.CENTER);
            paint.setTextSize(size * .8f);
            float measured = paint.measureText(mark);
            if (measured > size) paint.setTextSize(paint.getTextSize() * size / measured);
            canvas.drawText(mark, 0, -(paint.ascent() + paint.descent()) / 2, paint);
        }
        cache.put(key, bitmap);
        return bitmap;
    }

    private static String initials(String name) {
        String[] parts = name.trim().split("\\s+");
        String word = parts[0];
        if (word.isEmpty()) return "?";
        String mark = parts.length > 1
            ? word.substring(0, word.offsetByCodePoints(0, 1)) + parts[1].substring(0, parts[1].offsetByCodePoints(0, 1))
            : word.substring(0, word.offsetByCodePoints(0, Math.min(2, word.codePointCount(0, word.length()))));
        return mark.toUpperCase(Locale.ROOT);
    }
}
