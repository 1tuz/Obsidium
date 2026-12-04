package com.obsidium.reader;

import android.app.Activity;
import android.app.Dialog;
import android.content.res.ColorStateList;
import android.content.res.Configuration;
import android.content.res.TypedArray;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.pdf.PdfRenderer;
import android.graphics.drawable.BitmapDrawable;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.ParcelFileDescriptor;
import android.util.Log;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.widget.AbsListView;
import android.widget.BaseAdapter;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ListView;
import android.widget.SeekBar;
import android.widget.TextView;
import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

public final class PdfActivity extends Activity {
    private static final String POSITION_STATE = "position";
    private static final long MAX_BITMAP_PIXELS = 1_500_000L;
    private static final long MAX_CACHE_PIXELS = 8_000_000L;
    private static final int SLIDER_STEPS_PER_PAGE = 1000;
    private static final Pattern PALETTE_ID_PATTERN = Pattern.compile("[a-z0-9]+(?:-[a-z0-9]+)*");
    private static final Pattern COLOR_PATTERN = Pattern.compile("#[0-9a-fA-F]{6}");
    private final ExecutorService rendererExecutor = Executors.newSingleThreadExecutor();
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final LinkedHashMap<Integer, Bitmap> pageCache = new LinkedHashMap<>(8, 0.75f, true);
    private final ArrayList<Bitmap> deferredRecycle = new ArrayList<>();
    private final Set<Integer> renderingPages = new HashSet<>();
    private ParcelFileDescriptor descriptor;
    private PdfRenderer renderer;
    private ListView pageList;
    private PageAdapter pageAdapter;
    private VerticalSeekBar pageSlider;
    private TextView pageStatus;
    private String readerMode;
    private int[] pageWidths;
    private int[] pageHeights;
    private int paletteBackground;
    private int paletteText;
    private int paletteAccent;
    private long cachePixels;
    private float bookPosition;
    private float pendingBookPosition;
    private int sliderMax;
    private volatile int renderGeneration;
    private volatile boolean destroyed;
    private boolean movingSlider;
    private SeekBar.OnSeekBarChangeListener pageSliderListener;

    @Override public void onCreate(Bundle state) {
        readerMode = getIntent().getStringExtra("mode");
        boolean darkTheme = resolveDarkTheme();
        setTheme(darkTheme
            ? android.R.style.Theme_Material_NoActionBar
            : android.R.style.Theme_Material_Light_NoActionBar);
        super.onCreate(state);
        int[] colors = loadPaletteColors(darkTheme ? "dark" : "light");
        paletteBackground = colors[0];
        paletteText = colors[1];
        paletteAccent = colors[2];
        configureSystemBars(isLightColor(paletteBackground));
        buildView();
        Uri uri = getIntent().getData();
        if (uri == null) {
            showError("Не указан PDF-файл");
            return;
        }
        try {
            descriptor = getContentResolver().openFileDescriptor(uri, "r");
            if (descriptor == null) throw new IOException("Файл недоступен");
            renderer = new PdfRenderer(descriptor);
            int pageCount = renderer.getPageCount();
            if (pageCount == 0) throw new IOException("PDF не содержит страниц");
            pageWidths = new int[pageCount];
            pageHeights = new int[pageCount];
            sliderMax = (int) Math.min(1_000_000L, Math.max(1L, (long) pageCount * SLIDER_STEPS_PER_PAGE));
            bookPosition = state == null ? 0f : Math.max(0f, Math.min(state.getFloat(POSITION_STATE, 0f), pageCount));
            pendingBookPosition = bookPosition;
            pageAdapter = new PageAdapter(pageCount);
            pageList.setAdapter(pageAdapter);
            updatePageStatus(bookPosition);
            pageSlider.setMax(sliderMax);
            updateSlider(bookPosition);
            pageSlider.setContentDescription(pageDescription(bookPosition));
            if (state != null) {
                float restored = bookPosition;
                movingSlider = true;
                pageList.post(() -> {
                    if (destroyed) return;
                    int page = Math.min(pageCount - 1, (int) restored);
                    float fraction = Math.min(1f, restored - page);
                    pageList.setSelectionFromTop(page, -Math.round(fraction * pageHeight(page, pageList.getWidth())));
                    movingSlider = false;
                });
            }
        } catch (Exception error) {
            showError("Не удалось открыть PDF: " + error.getMessage());
            closeDocument();
        }
    }

    private boolean resolveDarkTheme() {
        String mode = getIntent().getStringExtra("mode");
        if ("dark".equals(mode)) return true;
        if ("light".equals(mode)) return false;
        return (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK)
            == Configuration.UI_MODE_NIGHT_YES;
    }

    private int[] loadPaletteColors(String resolvedMode) {
        TypedArray fallbackColors = obtainStyledAttributes(new int[]{android.R.attr.colorBackground,
            android.R.attr.textColorPrimary, android.R.attr.colorAccent});
        int[] fallback = {fallbackColors.getColor(0, Color.TRANSPARENT),
            fallbackColors.getColor(1, Color.TRANSPARENT), fallbackColors.getColor(2, Color.TRANSPARENT)};
        fallbackColors.recycle();
        String palette = getIntent().getStringExtra("palette");
        if (palette == null || !PALETTE_ID_PATTERN.matcher(palette).matches()) palette = "obsidium";
        try (InputStream input = getAssets().open("palettes.css");
             BufferedReader reader = new BufferedReader(new InputStreamReader(input, StandardCharsets.UTF_8))) {
            StringBuilder css = new StringBuilder();
            String line;
            while ((line = reader.readLine()) != null) css.append(line).append('\n');
            Integer background = paletteColor(css, palette, resolvedMode, "background");
            Integer text = paletteColor(css, palette, resolvedMode, "text");
            Integer accent = paletteColor(css, palette, resolvedMode, "accent");
            if (background == null || text == null || accent == null) {
                background = paletteColor(css, "obsidium", resolvedMode, "background");
                text = paletteColor(css, "obsidium", resolvedMode, "text");
                accent = paletteColor(css, "obsidium", resolvedMode, "accent");
            }
            if (background != null && text != null && accent != null) return new int[]{background, text, accent};
        } catch (IOException error) {
            Log.w("ObsidiumPdf", "Failed to read palette tokens", error);
        }
        return fallback;
    }

    private Integer paletteColor(CharSequence css, String palette, String mode, String token) {
        String property = "--q-palette-" + palette + "-" + mode + "-" + token;
        Matcher matcher = Pattern.compile(Pattern.quote(property) + "\\s*:\\s*(#[0-9a-fA-F]{6})\\s*;").matcher(css);
        if (!matcher.find() || !COLOR_PATTERN.matcher(matcher.group(1)).matches()) return null;
        return Color.parseColor(matcher.group(1));
    }

    private boolean isLightColor(int color) {
        double red = linearColor(Color.red(color) / 255d);
        double green = linearColor(Color.green(color) / 255d);
        double blue = linearColor(Color.blue(color) / 255d);
        return 0.2126d * red + 0.7152d * green + 0.0722d * blue >= 0.5d;
    }

    private double linearColor(double channel) {
        return channel <= 0.04045d ? channel / 12.92d : Math.pow((channel + 0.055d) / 1.055d, 2.4d);
    }

    private void configureSystemBars(boolean lightBackground) {
        View decor = getWindow().getDecorView();
        int flags = decor.getSystemUiVisibility();
        flags &= ~(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        if (lightBackground) flags |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
        decor.setSystemUiVisibility(flags);
    }

    private void buildView() {
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(paletteBackground);
        root.setOnApplyWindowInsetsListener((view, insets) -> {
            view.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
                insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            return insets.consumeSystemWindowInsets();
        });
        FrameLayout pageContainer = new FrameLayout(this);
        pageList = new ListView(this);
        pageList.setBackgroundColor(paletteBackground);
        pageList.setDivider(null);
        pageList.setSelector(android.R.color.transparent);
        pageList.setVerticalScrollBarEnabled(false);
        pageList.setCacheColorHint(paletteBackground);
        pageList.setScrollingCacheEnabled(true);
        pageList.setOnScrollListener(new AbsListView.OnScrollListener() {
            @Override public void onScrollStateChanged(AbsListView view, int scrollState) {
                recycleDetachedBitmaps();
            }
            @Override public void onScroll(AbsListView view, int firstVisibleItem, int visibleItemCount, int totalItemCount) {
                if (movingSlider || totalItemCount == 0) return;
                View first = pageList.getChildAt(0);
                float fraction = first == null || first.getHeight() == 0
                    ? 0f
                    : Math.max(0f, Math.min(1f, (float) -first.getTop() / first.getHeight()));
                View last = pageList.getChildAt(pageList.getChildCount() - 1);
                boolean atEnd = firstVisibleItem + visibleItemCount >= totalItemCount
                    && last != null && last.getBottom() <= pageList.getHeight() - pageList.getPaddingBottom();
                bookPosition = atEnd ? totalItemCount : Math.min(totalItemCount, firstVisibleItem + fraction);
                updateSlider(bookPosition);
                pageSlider.setContentDescription(pageDescription(bookPosition));
                updatePageStatus(bookPosition);
            }
        });
        pageContainer.addView(pageList, new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        pageSlider = new VerticalSeekBar();
        pageSlider.setPadding(0, dp(16), 0, dp(16));
        pageSlider.setProgressTintList(ColorStateList.valueOf(paletteAccent));
        pageSlider.setThumbTintList(ColorStateList.valueOf(paletteAccent));
        pageSlider.setProgressBackgroundTintList(ColorStateList.valueOf(paletteText));
        pageSlider.setBackgroundColor(Color.TRANSPARENT);
        pageSliderListener = new SeekBar.OnSeekBarChangeListener() {
            @Override public void onProgressChanged(SeekBar seekBar, int progress, boolean fromUser) {
                if (!fromUser || pageWidths == null) return;
                pendingBookPosition = (sliderMax - progress) / (float) sliderMax * pageWidths.length;
                pageSlider.setContentDescription(pageDescription(pendingBookPosition));
            }
            @Override public void onStartTrackingTouch(SeekBar seekBar) {
                movingSlider = true;
            }
            @Override public void onStopTrackingTouch(SeekBar seekBar) {
                float target = Math.max(0f, Math.min(pageWidths.length, pendingBookPosition));
                int page = Math.min(pageWidths.length - 1, (int) target);
                float fraction = Math.max(0f, Math.min(1f, target - page));
                int rowHeight = pageHeight(page, pageList.getWidth());
                pageList.setSelectionFromTop(page, -Math.round(fraction * rowHeight));
                bookPosition = target;
                movingSlider = false;
                updatePageStatus(bookPosition);
            }
        };
        pageSlider.setOnSeekBarChangeListener(pageSliderListener);
        pageContainer.addView(pageSlider, new FrameLayout.LayoutParams(dp(64),
            ViewGroup.LayoutParams.MATCH_PARENT, Gravity.RIGHT | Gravity.CENTER_VERTICAL));
        LinearLayout actions = new LinearLayout(this);
        actions.setGravity(Gravity.CENTER_VERTICAL);
        actions.setPadding(dp(8), dp(4), dp(8), dp(4));
        actions.setBackground(roundedSurface());
        actions.setElevation(dp(6));
        pageStatus = new TextView(this);
        pageStatus.setTextColor(paletteText);
        pageStatus.setTextSize(14);
        pageStatus.setGravity(Gravity.CENTER);
        pageStatus.setContentDescription("Текущая страница");
        actions.addView(pageStatus, new LinearLayout.LayoutParams(0, dp(48), 1));
        TextView themeButton = actionButton("◐", "Переключить светлую и тёмную тему");
        themeButton.setOnClickListener(view -> toggleTheme());
        actions.addView(themeButton);
        TextView settingsButton = actionButton("⚙", "Настройки чтения");
        settingsButton.setOnClickListener(view -> showSettingsSurface());
        actions.addView(settingsButton);
        FrameLayout.LayoutParams actionsParams = new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT,
            Gravity.BOTTOM | Gravity.RIGHT);
        actionsParams.bottomMargin = dp(16);
        actionsParams.rightMargin = dp(64);
        pageContainer.addView(actions, actionsParams);
        root.addView(pageContainer, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, 0, 1));
        setContentView(root);
    }

    private String pageDescription(float position) {
        int count = pageWidths == null ? 0 : pageWidths.length;
        int page = count == 0 ? 1 : Math.min(count, (int) Math.floor(position) + 1);
        return "Страница " + page + " из " + count;
    }

    private GradientDrawable roundedSurface() {
        GradientDrawable background = new GradientDrawable();
        background.setColor(paletteBackground);
        background.setCornerRadius(dp(28));
        background.setStroke(dp(1), Color.argb(48, Color.red(paletteText), Color.green(paletteText), Color.blue(paletteText)));
        return background;
    }

    private TextView actionButton(String label, String description) {
        TextView button = new TextView(this);
        button.setText(label);
        button.setTextColor(paletteText);
        button.setTextSize(18);
        button.setGravity(Gravity.CENTER);
        button.setMinWidth(dp(48));
        button.setMinimumHeight(dp(48));
        button.setPadding(dp(8), 0, dp(8), 0);
        button.setContentDescription(description);
        button.setClickable(true);
        button.setFocusable(true);
        TypedValue ripple = new TypedValue();
        if (getTheme().resolveAttribute(android.R.attr.selectableItemBackground, ripple, true)) {
            button.setBackgroundResource(ripple.resourceId);
        }
        return button;
    }

    private void updatePageStatus(float position) {
        if (pageStatus == null || pageWidths == null) return;
        int page = Math.min(pageWidths.length, (int) Math.floor(position) + 1);
        pageStatus.setText(page + " / " + pageWidths.length);
    }

    private void toggleTheme() {
        String nextMode = resolveDarkTheme() ? "light" : "dark";
        changeTheme(nextMode);
    }

    private void showSettingsSurface() {
        Dialog dialog = new Dialog(this);
        LinearLayout surface = new LinearLayout(this);
        surface.setOrientation(LinearLayout.VERTICAL);
        surface.setPadding(dp(24), dp(20), dp(24), dp(16));
        surface.setBackground(roundedSurface());
        TextView title = new TextView(this);
        title.setText("Настройки чтения");
        title.setTextColor(paletteText);
        title.setTextSize(20);
        surface.addView(title, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, dp(48)));
        addModeOption(surface, dialog, "Как в системе", "system");
        addModeOption(surface, dialog, "Светлая тема", "light");
        addModeOption(surface, dialog, "Тёмная тема", "dark");
        dialog.setContentView(surface);
        android.view.Window window = dialog.getWindow();
        if (window != null) {
            window.setBackgroundDrawableResource(android.R.color.transparent);
            window.setGravity(Gravity.BOTTOM);
            window.setLayout(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            window.addFlags(android.view.WindowManager.LayoutParams.FLAG_DIM_BEHIND);
            android.view.WindowManager.LayoutParams params = window.getAttributes();
            params.dimAmount = 0.32f;
            window.setAttributes(params);
        }
        dialog.show();
        if (window != null) window.setLayout(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
    }

    private void addModeOption(LinearLayout surface, Dialog dialog, String label, String mode) {
        boolean selected = mode.equals(readerMode);
        TextView option = actionButton(selected ? label + " ✓" : label,
            selected ? label + ", выбрана" : label);
        option.setGravity(Gravity.LEFT | Gravity.CENTER_VERTICAL);
        option.setTextSize(16);
        surface.addView(option, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, dp(52)));
        option.setOnClickListener(view -> {
            dialog.dismiss();
            if (!mode.equals(readerMode)) changeTheme(mode);
        });
    }

    private void changeTheme(String mode) {
        readerMode = mode;
        getSharedPreferences("MainActivity", MODE_PRIVATE).edit().putString("mode", mode).apply();
        getIntent().putExtra("mode", mode);
        recreate();
    }

    private void updateSlider(float position) {
        int visualProgress = Math.round(Math.max(0f, Math.min(pageWidths.length, position))
            / pageWidths.length * sliderMax);
        pageSlider.setProgress(sliderMax - visualProgress);
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private int pageHeight(int position, int width) {
        int pageWidth = pageWidths[position];
        int pageHeight = pageHeights[position];
        if (pageWidth <= 0 || pageHeight <= 0) return Math.max(1, Math.round(width * 1.4142f));
        return Math.max(1, Math.round((float) width * pageHeight / pageWidth));
    }

    private final class PageAdapter extends BaseAdapter {
        private final int pageCount;

        private PageAdapter(int pageCount) {
            this.pageCount = pageCount;
        }

        @Override public int getCount() {
            return pageCount;
        }

        @Override public Integer getItem(int position) {
            return position;
        }

        @Override public long getItemId(int position) {
            return position;
        }

        @Override public boolean hasStableIds() {
            return true;
        }

        @Override public View getView(int position, View convertView, ViewGroup parent) {
            ImageView imageView = convertView instanceof ImageView
                ? (ImageView) convertView
                : new ImageView(PdfActivity.this);
            int width = pageList.getWidth();
            if (width <= 0) width = getResources().getDisplayMetrics().widthPixels;
            imageView.setLayoutParams(new AbsListView.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, pageHeight(position, width)));
            imageView.setScaleType(ImageView.ScaleType.FIT_XY);
            imageView.setBackgroundColor(Color.WHITE);
            imageView.setTag(position);
            Bitmap cached = pageCache.get(position);
            if (cached != null && !cached.isRecycled()) imageView.setImageBitmap(cached);
            else {
                imageView.setImageDrawable(null);
                requestPage(position, width);
            }
            return imageView;
        }
    }

    private void requestPage(int position, int targetWidth) {
        if (renderer == null || destroyed || renderingPages.contains(position)) return;
        renderingPages.add(position);
        int generation = renderGeneration;
        rendererExecutor.execute(() -> renderPage(position, targetWidth, generation));
    }

    private void renderPage(int position, int targetWidth, int generation) {
        if (destroyed || generation != renderGeneration) return;
        Bitmap rendered = null;
        int width = 0;
        int height = 0;
        String failure = null;
        try (PdfRenderer.Page page = renderer.openPage(position)) {
            width = page.getWidth();
            height = page.getHeight();
            double widthScale = Math.min(2d, (double) targetWidth / width);
            double pixelScale = Math.sqrt((double) MAX_BITMAP_PIXELS / ((long) width * height));
            float scale = (float) Math.min(widthScale, pixelScale);
            int bitmapWidth = Math.max(1, Math.round(width * scale));
            int bitmapHeight = Math.max(1, Math.round(height * scale));
            rendered = Bitmap.createBitmap(bitmapWidth, bitmapHeight, Bitmap.Config.ARGB_8888);
            rendered.eraseColor(Color.WHITE);
            Matrix matrix = new Matrix();
            matrix.setScale(scale, scale);
            page.render(rendered, null, matrix, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY);
        } catch (Exception error) {
            if (rendered != null) rendered.recycle();
            rendered = null;
            failure = error.getMessage() == null ? "Неизвестная ошибка" : error.getMessage();
        }
        Bitmap result = rendered;
        int pageWidth = width;
        int pageHeight = height;
        String errorMessage = failure;
        mainHandler.post(() -> {
            renderingPages.remove(position);
            if (destroyed || generation != renderGeneration) {
                if (result != null) result.recycle();
                return;
            }
            if (pageWidths[position] == 0 && pageWidth > 0) {
                pageWidths[position] = pageWidth;
                pageHeights[position] = pageHeight;
            }
            ImageView imageView = visiblePage(position);
            if (imageView != null) {
                ViewGroup.LayoutParams params = imageView.getLayoutParams();
                params.height = pageHeight(position, pageList.getWidth());
                imageView.setLayoutParams(params);
            }
            if (result == null) {
                Log.w("ObsidiumPdf", "Failed to render page " + position + ": " + errorMessage);
                return;
            }
            if (imageView == null) {
                result.recycle();
                return;
            }
            imageView.setImageBitmap(result);
            putCache(position, result);
        });
    }

    private ImageView visiblePage(int position) {
        int childIndex = position - pageList.getFirstVisiblePosition();
        if (childIndex < 0 || childIndex >= pageList.getChildCount()) return null;
        View child = pageList.getChildAt(childIndex);
        return child instanceof ImageView && Integer.valueOf(position).equals(child.getTag())
            ? (ImageView) child
            : null;
    }

    private void putCache(int position, Bitmap bitmap) {
        Bitmap previous = pageCache.put(position, bitmap);
        if (previous != null) {
            cachePixels -= bitmapPixels(previous);
            recycleWhenDetached(previous);
        }
        cachePixels += bitmapPixels(bitmap);
        while (cachePixels > MAX_CACHE_PIXELS && !pageCache.isEmpty()) {
            Integer candidate = null;
            Iterator<Integer> keys = pageCache.keySet().iterator();
            while (keys.hasNext()) {
                int key = keys.next();
                if (visiblePage(key) == null) {
                    candidate = key;
                    break;
                }
            }
            if (candidate == null) candidate = pageCache.keySet().iterator().next();
            Bitmap removed = pageCache.remove(candidate);
            cachePixels -= bitmapPixels(removed);
            recycleWhenDetached(removed);
        }
    }

    private long bitmapPixels(Bitmap bitmap) {
        return (long) bitmap.getWidth() * bitmap.getHeight();
    }

    private void recycleWhenDetached(Bitmap bitmap) {
        if (bitmap == null || bitmap.isRecycled()) return;
        if (isBitmapVisible(bitmap)) deferredRecycle.add(bitmap);
        else bitmap.recycle();
    }

    private boolean isBitmapVisible(Bitmap bitmap) {
        if (pageList == null) return false;
        for (int i = 0; i < pageList.getChildCount(); i++) {
            View child = pageList.getChildAt(i);
            if (child instanceof ImageView && ((ImageView) child).getDrawable() instanceof BitmapDrawable) {
                Bitmap displayed = ((BitmapDrawable) ((ImageView) child).getDrawable()).getBitmap();
                if (displayed == bitmap) return true;
            }
        }
        return false;
    }

    private void recycleDetachedBitmaps() {
        Iterator<Bitmap> bitmaps = deferredRecycle.iterator();
        while (bitmaps.hasNext()) {
            Bitmap bitmap = bitmaps.next();
            if (!isBitmapVisible(bitmap)) {
                if (!bitmap.isRecycled()) bitmap.recycle();
                bitmaps.remove();
            }
        }
    }

    private void showError(String message) {
        TextView error = new TextView(this);
        error.setText(message);
        error.setTextColor(paletteText);
        error.setGravity(Gravity.CENTER);
        error.setBackgroundColor(paletteBackground);
        setContentView(error);
    }

    private void closeDocument() {
        if (renderer != null) {
            renderer.close();
            renderer = null;
        }
        if (descriptor != null) {
            try {
                descriptor.close();
            } catch (IOException error) {
                Log.w("ObsidiumPdf", "Failed to close PDF descriptor", error);
            }
            descriptor = null;
        }
    }

    @Override protected void onSaveInstanceState(Bundle state) {
        state.putFloat(POSITION_STATE, bookPosition);
        super.onSaveInstanceState(state);
    }

    @Override protected void onDestroy() {
        destroyed = true;
        renderGeneration++;
        if (pageList != null) {
            for (int i = 0; i < pageList.getChildCount(); i++) {
                View child = pageList.getChildAt(i);
                if (child instanceof ImageView) ((ImageView) child).setImageDrawable(null);
            }
            pageList.setAdapter(null);
        }
        for (Bitmap bitmap : pageCache.values()) if (!bitmap.isRecycled()) bitmap.recycle();
        for (Bitmap bitmap : deferredRecycle) if (!bitmap.isRecycled()) bitmap.recycle();
        pageCache.clear();
        deferredRecycle.clear();
        rendererExecutor.execute(this::closeDocument);
        rendererExecutor.shutdown();
        super.onDestroy();
    }

    private final class VerticalSeekBar extends SeekBar {
        private VerticalSeekBar() {
            super(PdfActivity.this);
        }

        @Override protected void onMeasure(int widthMeasureSpec, int heightMeasureSpec) {
            super.onMeasure(heightMeasureSpec, widthMeasureSpec);
            setMeasuredDimension(getMeasuredHeight(), getMeasuredWidth());
        }

        @Override protected void onDraw(Canvas canvas) {
            Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
            paint.setColor(paletteAccent);
            paint.setAlpha(70);
            float center = getWidth() - dp(5);
            float top = getPaddingTop();
            float bottom = getHeight() - getPaddingBottom();
            canvas.drawRoundRect(center - dp(1), top, center + dp(1), bottom, dp(1), dp(1), paint);
            float fraction = getMax() == 0 ? 0 : 1f - (float) getProgress() / getMax();
            float thumbTop = top + fraction * Math.max(0, bottom - top - dp(40));
            paint.setAlpha(isEnabled() ? 255 : 70);
            canvas.drawRoundRect(center - dp(2), thumbTop, center + dp(2), Math.min(bottom, thumbTop + dp(40)), dp(2), dp(2), paint);
        }

        @Override public boolean onTouchEvent(MotionEvent event) {
            if (!isEnabled() || getMax() == 0) return false;
            int action = event.getActionMasked();
            if (action == MotionEvent.ACTION_DOWN) {
                setPressed(true);
                getParent().requestDisallowInterceptTouchEvent(true);
                if (pageSliderListener != null) pageSliderListener.onStartTrackingTouch(this);
            }
            if (action == MotionEvent.ACTION_DOWN || action == MotionEvent.ACTION_MOVE || action == MotionEvent.ACTION_UP) {
                float start = getPaddingTop();
                float end = getHeight() - getPaddingBottom();
                float fraction = Math.max(0f, Math.min(1f, (event.getY() - start) / Math.max(1f, end - start)));
                int progress = getMax() - Math.round(getMax() * fraction);
                setProgress(progress);
                if (pageSliderListener != null) pageSliderListener.onProgressChanged(this, progress, true);
            }
            if (action == MotionEvent.ACTION_UP || action == MotionEvent.ACTION_CANCEL) {
                if (pageSliderListener != null) pageSliderListener.onStopTrackingTouch(this);
                setPressed(false);
                if (action == MotionEvent.ACTION_UP) performClick();
                getParent().requestDisallowInterceptTouchEvent(false);
            }
            return true;
        }

        @Override public boolean performClick() {
            super.performClick();
            return true;
        }
    }

}
