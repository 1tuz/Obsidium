package com.obsidium.reader;

import android.app.Activity;
import android.content.res.ColorStateList;
import android.content.res.Configuration;
import android.content.res.TypedArray;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.pdf.PdfRenderer;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.ParcelFileDescriptor;
import android.util.Log;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.SeekBar;
import android.widget.TextView;
import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

public final class PdfActivity extends Activity {
    private static final String PAGE_STATE = "page";
    private static final long MAX_BITMAP_PIXELS = 6_000_000L;
    private static final Pattern PALETTE_ID_PATTERN = Pattern.compile("[a-z0-9]+(?:-[a-z0-9]+)*");
    private static final Pattern COLOR_PATTERN = Pattern.compile("#[0-9a-fA-F]{6}");
    private final ExecutorService rendererExecutor = Executors.newSingleThreadExecutor();
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private ParcelFileDescriptor descriptor;
    private PdfRenderer renderer;
    private Bitmap bitmap;
    private ImageView image;
    private TextView pageLabel;
    private SeekBar pageSlider;
    private SeekBar.OnSeekBarChangeListener pageChangeListener;
    private Button previousButton;
    private Button nextButton;
    private int pageIndex;
    private int paletteBackground;
    private int paletteText;
    private int paletteAccent;
    private volatile int renderGeneration;
    private volatile boolean destroyed;

    @Override public void onCreate(Bundle state) {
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
            pageIndex = state == null ? 0 : Math.max(0, Math.min(state.getInt(PAGE_STATE, 0), pageCount - 1));
            configureNavigation(pageCount);
            requestPage(pageIndex);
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
        Pattern pattern = Pattern.compile(Pattern.quote(property) + "\\s*:\\s*(#[0-9a-fA-F]{6})\\s*;");
        Matcher matcher = pattern.matcher(css);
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
        LinearLayout toolbar = new LinearLayout(this);
        toolbar.setGravity(Gravity.CENTER_VERTICAL);
        toolbar.setPadding(dp(12), dp(8), dp(12), dp(8));
        previousButton = new Button(this);
        previousButton.setText("Назад");
        previousButton.setTextColor(paletteText);
        previousButton.setBackgroundTintList(ColorStateList.valueOf(paletteBackground));
        previousButton.setOnClickListener(view -> movePage(-1));
        pageLabel = new TextView(this);
        pageLabel.setGravity(Gravity.CENTER);
        pageLabel.setTextColor(paletteText);
        toolbar.addView(previousButton, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        toolbar.addView(pageLabel, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        nextButton = new Button(this);
        nextButton.setText("Вперёд");
        nextButton.setTextColor(paletteText);
        nextButton.setBackgroundTintList(ColorStateList.valueOf(paletteBackground));
        nextButton.setOnClickListener(view -> movePage(1));
        toolbar.addView(nextButton, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        pageSlider = new VerticalSeekBar();
        pageSlider.setPadding(0, dp(12), 0, dp(12));
        pageSlider.setProgressTintList(ColorStateList.valueOf(paletteAccent));
        pageSlider.setThumbTintList(ColorStateList.valueOf(paletteAccent));
        pageSlider.setProgressBackgroundTintList(ColorStateList.valueOf(paletteText));
        ScrollView scroll = new ScrollView(this);
        image = new ImageView(this);
        image.setAdjustViewBounds(true);
        image.setScaleType(ImageView.ScaleType.FIT_CENTER);
        scroll.addView(image, new ScrollView.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        LinearLayout pageArea = new LinearLayout(this);
        pageArea.setOrientation(LinearLayout.HORIZONTAL);
        pageArea.addView(scroll, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT, 1));
        pageArea.addView(pageSlider, new LinearLayout.LayoutParams(dp(64), ViewGroup.LayoutParams.MATCH_PARENT));
        root.addView(toolbar, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        root.addView(pageArea, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1));
        setContentView(root);
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private void configureNavigation(int pageCount) {
        pageSlider.setMax(pageCount - 1);
        pageSlider.setProgress(pageCount - 1 - pageIndex);
        pageSlider.setEnabled(pageCount > 1);
        pageChangeListener = new SeekBar.OnSeekBarChangeListener() {
            @Override public void onProgressChanged(SeekBar seekBar, int progress, boolean fromUser) {
                if (!fromUser) return;
                pageIndex = pageSlider.getMax() - progress;
                updateNavigation();
            }
            @Override public void onStartTrackingTouch(SeekBar seekBar) {
            }
            @Override public void onStopTrackingTouch(SeekBar seekBar) {
                requestPage(pageIndex);
            }
        };
        pageSlider.setOnSeekBarChangeListener(pageChangeListener);
        updateNavigation();
    }

    private void movePage(int delta) {
        if (renderer == null) return;
        int next = pageIndex + delta;
        if (next < 0 || next >= renderer.getPageCount()) return;
        pageIndex = next;
        pageSlider.setProgress(pageSlider.getMax() - pageIndex);
        updateNavigation();
        requestPage(pageIndex);
    }

    private void updateNavigation() {
        if (renderer == null || pageLabel == null) return;
        int count = renderer.getPageCount();
        pageLabel.setText((pageIndex + 1) + " / " + count);
        previousButton.setEnabled(pageIndex > 0);
        nextButton.setEnabled(pageIndex + 1 < count);
    }

    private void requestPage(int requestedPage) {
        if (renderer == null || destroyed) return;
        int generation = ++renderGeneration;
        int width = Math.max(1, getResources().getDisplayMetrics().widthPixels - dp(32));
        rendererExecutor.execute(() -> renderPage(requestedPage, width, generation));
    }

    private void renderPage(int requestedPage, int targetWidth, int generation) {
        if (destroyed || generation != renderGeneration) return;
        Bitmap rendered = null;
        String failure = null;
        try (PdfRenderer.Page page = renderer.openPage(requestedPage)) {
            double widthScale = Math.min(2d, (double) targetWidth / page.getWidth());
            double pixelScale = Math.sqrt((double) MAX_BITMAP_PIXELS / ((long) page.getWidth() * page.getHeight()));
            float scale = (float) Math.min(widthScale, pixelScale);
            int bitmapWidth = Math.max(1, Math.round(page.getWidth() * scale));
            int bitmapHeight = Math.max(1, Math.round(page.getHeight() * scale));
            rendered = Bitmap.createBitmap(bitmapWidth, bitmapHeight, Bitmap.Config.ARGB_8888);
            rendered.eraseColor(Color.WHITE);
            Matrix matrix = new Matrix();
            matrix.setScale(scale, scale);
            page.render(rendered, null, matrix, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY);
        } catch (Exception error) {
            if (rendered != null) {
                rendered.recycle();
                rendered = null;
            }
            failure = error.getMessage() == null ? "Неизвестная ошибка" : error.getMessage();
        }
        Bitmap result = rendered;
        String errorMessage = failure;
        mainHandler.post(() -> {
            if (destroyed || generation != renderGeneration) {
                if (result != null) result.recycle();
                return;
            }
            if (result == null) {
                pageLabel.setText("Ошибка: " + errorMessage);
                return;
            }
            if (bitmap != null) bitmap.recycle();
            bitmap = result;
            image.setImageBitmap(result);
            pageSlider.setProgress(pageSlider.getMax() - requestedPage);
            updateNavigation();
        });
    }

    private void showError(String message) {
        TextView error = new TextView(this);
        error.setText(message);
        error.setTextColor(paletteText);
        error.setBackgroundColor(paletteBackground);
        error.setGravity(Gravity.CENTER);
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

    private final class VerticalSeekBar extends SeekBar {
        private boolean trackingTouch;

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
            float center = getWidth() / 2f;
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
                trackingTouch = true;
                setPressed(true);
                getParent().requestDisallowInterceptTouchEvent(true);
                if (pageChangeListener != null) pageChangeListener.onStartTrackingTouch(this);
            }
            if (action == MotionEvent.ACTION_DOWN || action == MotionEvent.ACTION_MOVE || action == MotionEvent.ACTION_UP) {
                float start = getPaddingTop();
                float end = getHeight() - getPaddingBottom();
                float fraction = Math.max(0f, Math.min(1f, (event.getY() - start) / Math.max(1f, end - start)));
                int progress = getMax() - Math.round(getMax() * fraction);
                setProgress(progress);
                if (pageChangeListener != null) pageChangeListener.onProgressChanged(this, progress, true);
            }
            if (action == MotionEvent.ACTION_UP || action == MotionEvent.ACTION_CANCEL) {
                if (trackingTouch && pageChangeListener != null) pageChangeListener.onStopTrackingTouch(this);
                trackingTouch = false;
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

    @Override protected void onSaveInstanceState(Bundle state) {
        state.putInt(PAGE_STATE, pageIndex);
        super.onSaveInstanceState(state);
    }

    @Override protected void onDestroy() {
        destroyed = true;
        renderGeneration++;
        if (image != null) image.setImageDrawable(null);
        if (bitmap != null) {
            bitmap.recycle();
            bitmap = null;
        }
        rendererExecutor.execute(this::closeDocument);
        rendererExecutor.shutdown();
        super.onDestroy();
    }
}
