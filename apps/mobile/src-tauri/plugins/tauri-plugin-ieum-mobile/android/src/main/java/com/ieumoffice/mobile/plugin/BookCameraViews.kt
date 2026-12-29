package com.ieumoffice.mobile.plugin

import android.content.Context
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.graphics.text.LineBreakConfig
import android.os.Build
import android.util.TypedValue
import android.view.Gravity
import android.widget.ImageButton
import android.widget.TextView
import androidx.core.content.ContextCompat

// The parts the book camera screen and its settings sheet share, drawn with the design tokens.

internal fun Context.tokenColor(resId: Int): Int = ContextCompat.getColor(this, resId)

internal fun Context.dimenPx(resId: Int): Int = resources.getDimensionPixelSize(resId)

internal fun Context.dpToPx(dp: Float): Int =
    TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, dp, resources.displayMetrics).toInt()

/** At this size words no longer fit side by side; rows stand one above the other. */
internal fun Context.hasLargeText(): Boolean = resources.configuration.fontScale >= 1.5f

internal fun Context.tokenShape(
    fill: Int,
    stroke: Int,
    strokeWidthPx: Int = dpToPx(1f),
    radius: Int = R.dimen.ieum_token_radius_control,
): GradientDrawable = GradientDrawable().apply {
    shape = GradientDrawable.RECTANGLE
    cornerRadius = dimenPx(radius).toFloat()
    setColor(tokenColor(fill))
    if (strokeWidthPx > 0) setStroke(strokeWidthPx, tokenColor(stroke))
}

internal fun Context.tokenText(
    size: Int,
    color: Int = R.color.ieum_token_text_primary,
    bold: Boolean = false,
): TextView = TextView(this).apply {
    setTextColor(tokenColor(color))
    setTextSize(TypedValue.COMPLEX_UNIT_PX, resources.getDimension(size))
    if (bold) setTypeface(typeface, Typeface.BOLD)
    // Korean breaks between words, not inside them
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        setLineBreakWordStyle(LineBreakConfig.LINE_BREAK_WORD_STYLE_PHRASE)
    }
}

/** An icon alone, with the full touch size and no frame. */
internal fun Context.plainIconButton(icon: Int, label: String, onClick: () -> Unit): ImageButton =
    ImageButton(this).apply {
        setImageResource(icon)
        contentDescription = label
        val ripple = TypedValue()
        context.theme.resolveAttribute(
            android.R.attr.selectableItemBackgroundBorderless,
            ripple,
            true,
        )
        setBackgroundResource(ripple.resourceId)
        minimumWidth = dimenPx(R.dimen.ieum_token_hit)
        minimumHeight = dimenPx(R.dimen.ieum_token_hit)
        setOnClickListener { onClick() }
    }

internal fun Context.wideButton(label: String, onClick: () -> Unit): TextView =
    tokenText(R.dimen.ieum_token_text_body_s, bold = true).apply {
        text = label
        gravity = Gravity.CENTER
        minHeight = dimenPx(R.dimen.ieum_token_hit)
        minWidth = dimenPx(R.dimen.ieum_token_hit)
        val h = dimenPx(R.dimen.ieum_token_space_4)
        val v = dimenPx(R.dimen.ieum_token_space_2)
        setPadding(h, v, h, v)
        setOnClickListener { onClick() }
    }

internal fun TextView.styleAsButton(primary: Boolean) {
    setTextColor(
        context.tokenColor(
            if (primary) R.color.ieum_token_on_primary else R.color.ieum_token_text_primary,
        ),
    )
    background = if (primary) {
        context.tokenShape(R.color.ieum_token_primary, R.color.ieum_token_primary, 0)
    } else {
        context.tokenShape(R.color.ieum_token_surface, R.color.ieum_token_border)
    }
}
