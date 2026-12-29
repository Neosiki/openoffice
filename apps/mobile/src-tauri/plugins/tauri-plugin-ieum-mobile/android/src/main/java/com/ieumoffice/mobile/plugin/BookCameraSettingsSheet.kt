package com.ieumoffice.mobile.plugin

import android.app.Activity
import android.app.Dialog
import android.content.res.ColorStateList
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ScrollView
import androidx.appcompat.widget.SwitchCompat
import androidx.core.view.AccessibilityDelegateCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.accessibility.AccessibilityNodeInfoCompat
import kotlin.math.min

/**
 * The capture settings of the book camera: page layout, how it captures, the interval, the order
 * of the two pages and finger removal. A choice applies at once and the sheet stays open.
 */
internal class BookCameraSettingsSheet(
    private val activity: Activity,
    private val current: () -> BookCameraSettingsState,
    private val onChange: (BookCameraSettingsState) -> Unit,
    private val onClosed: () -> Unit,
) {
    private companion object {
        const val MAX_WIDTH_DP = 640f
        const val OPEN_MS = 280L
    }

    private val dialog = Dialog(activity, R.style.IeumBookCameraSheet)

    /** Each brings one part in line with [current]. */
    private val refreshers = mutableListOf<() -> Unit>()

    fun show() {
        // read out when the sheet opens; the style draws no title bar
        dialog.setTitle(activity.getString(R.string.ieum_book_camera_settings))
        dialog.setContentView(buildContent())
        dialog.setOnDismissListener { onClosed() }
        refresh()
        dialog.show()
        dialog.window?.setLayout(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT,
        )
    }

    fun dismiss() = dialog.dismiss()

    private fun refresh() = refreshers.forEach { it() }

    private fun change(next: BookCameraSettingsState) {
        onChange(next)
        refresh()
    }

    private fun buildContent(): View {
        val panel = LinearLayout(activity).apply {
            orientation = LinearLayout.VERTICAL
            // swallow taps so that only the scrim closes the sheet
            isClickable = true
            importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
            val r = activity.dimenPx(R.dimen.ieum_token_radius_sheet).toFloat()
            background = GradientDrawable().apply {
                setColor(activity.tokenColor(R.color.ieum_token_surface))
                cornerRadii = floatArrayOf(r, r, r, r, 0f, 0f, 0f, 0f)
            }
            addView(buildHeader())
            // shrinks and scrolls when the choices are taller than the screen
            addView(
                ScrollView(activity).apply { addView(buildChoices()) },
                LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT,
                    1f,
                ),
            )
        }
        val root = FrameLayout(activity).apply {
            setBackgroundColor(activity.tokenColor(R.color.ieum_token_scrim))
            importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
            setOnClickListener { dismiss() }
            val width = min(
                activity.dpToPx(activity.resources.configuration.screenWidthDp.toFloat()),
                activity.dpToPx(MAX_WIDTH_DP),
            )
            addView(
                panel,
                FrameLayout.LayoutParams(
                    width,
                    ViewGroup.LayoutParams.WRAP_CONTENT,
                    Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL,
                ),
            )
        }
        val top = activity.dimenPx(R.dimen.ieum_token_space_6)
        val bottom = activity.dimenPx(R.dimen.ieum_token_space_4)
        root.setPadding(0, top, 0, 0)
        panel.setPadding(0, 0, 0, bottom)
        ViewCompat.setOnApplyWindowInsetsListener(root) { _, windowInsets ->
            val bars = windowInsets.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout(),
            )
            root.setPadding(bars.left, top + bars.top, bars.right, 0)
            panel.setPadding(0, 0, 0, bottom + bars.bottom)
            WindowInsetsCompat.CONSUMED
        }
        // off screen until its height is known; the system's "remove animations" makes it instant
        panel.translationY = activity.resources.displayMetrics.heightPixels.toFloat()
        panel.post {
            panel.translationY = panel.height.toFloat()
            panel.animate().translationY(0f).setDuration(OPEN_MS).start()
        }
        return root
    }

    private fun buildHeader(): View = LinearLayout(activity).apply {
        orientation = LinearLayout.HORIZONTAL
        gravity = Gravity.CENTER_VERTICAL
        minimumHeight = activity.dimenPx(R.dimen.ieum_token_appbar_h)
        setPaddingRelative(
            activity.dimenPx(R.dimen.ieum_token_space_4),
            activity.dimenPx(R.dimen.ieum_token_space_2),
            activity.dimenPx(R.dimen.ieum_token_space_1),
            0,
        )
        addView(
            activity.tokenText(R.dimen.ieum_token_text_title_m, bold = true).apply {
                text = activity.getString(R.string.ieum_book_camera_settings)
                ViewCompat.setAccessibilityHeading(this, true)
            },
            LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f),
        )
        addView(
            activity.plainIconButton(
                R.drawable.ieum_ic_camera_close,
                activity.getString(R.string.ieum_book_camera_close),
            ) { dismiss() },
        )
    }

    private fun buildChoices(): View = LinearLayout(activity).apply {
        orientation = LinearLayout.VERTICAL
        val h = activity.dimenPx(R.dimen.ieum_token_space_4)
        setPadding(h, activity.dimenPx(R.dimen.ieum_token_space_2), h, 0)

        addView(sectionLabel(R.string.ieum_book_camera_layout_label, first = true))
        addView(
            tileRow(
                listOf(
                    BookCameraSettingsState.LAYOUT_SINGLE to R.string.ieum_book_camera_layout_single,
                    BookCameraSettingsState.LAYOUT_SPREAD to R.string.ieum_book_camera_layout_spread,
                    BookCameraSettingsState.LAYOUT_AUTO to R.string.ieum_book_camera_layout_auto,
                ).map { (value, label) ->
                    tile(
                        activity.getString(label),
                        selected = { it.layout == value },
                        pick = { it.copy(layout = value) },
                    )
                },
            ),
        )

        addView(sectionLabel(R.string.ieum_book_camera_mode_label))
        addView(
            column(
                listOf(
                    Triple(
                        BookCameraSettingsState.MODE_PAGE_TURN,
                        R.string.ieum_book_camera_mode_page_turn,
                        R.string.ieum_book_camera_mode_page_turn_desc,
                    ),
                    Triple(
                        BookCameraSettingsState.MODE_INTERVAL,
                        R.string.ieum_book_camera_mode_interval,
                        R.string.ieum_book_camera_mode_interval_desc,
                    ),
                    Triple(
                        BookCameraSettingsState.MODE_MANUAL,
                        R.string.ieum_book_camera_mode_manual,
                        R.string.ieum_book_camera_mode_manual_desc,
                    ),
                ).map { (value, label, hint) ->
                    tile(
                        activity.getString(label),
                        activity.getString(hint),
                        selected = { it.captureMode == value },
                        pick = { it.copy(captureMode = value) },
                    )
                },
            ),
        )

        val interval = LinearLayout(activity).apply {
            orientation = LinearLayout.VERTICAL
            addView(sectionLabel(R.string.ieum_book_camera_interval_label))
            addView(
                tileRow(
                    BookCameraSettingsState.INTERVAL_OPTIONS.map { sec ->
                        tile(
                            activity.getString(R.string.ieum_book_camera_interval_seconds, sec),
                            selected = { it.intervalSec == sec },
                            pick = { it.copy(intervalSec = sec) },
                        )
                    },
                ),
            )
        }
        refreshers += {
            interval.visibility = visibleIf(
                current().captureMode == BookCameraSettingsState.MODE_INTERVAL,
            )
        }
        addView(interval)

        addView(
            buildCard(),
            LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
            ).apply { topMargin = activity.dimenPx(R.dimen.ieum_token_space_5) },
        )
    }

    /** The order of the two pages and finger removal, in one frame. */
    private fun buildCard(): View = LinearLayout(activity).apply {
        orientation = LinearLayout.VERTICAL
        background = activity.tokenShape(
            R.color.ieum_token_surface,
            R.color.ieum_token_border,
            radius = R.dimen.ieum_token_radius_card,
        )
        val stacked = activity.hasLargeText()
        val h = activity.dimenPx(R.dimen.ieum_token_space_4)
        val v = activity.dimenPx(R.dimen.ieum_token_space_2)

        val order = LinearLayout(activity).apply {
            orientation = if (stacked) LinearLayout.VERTICAL else LinearLayout.HORIZONTAL
            if (!stacked) gravity = Gravity.CENTER_VERTICAL
            setPadding(h, v, h, v)
            addView(
                activity.tokenText(R.dimen.ieum_token_text_body_s).apply {
                    text = activity.getString(R.string.ieum_book_camera_order_label)
                    setPaddingRelative(0, 0, v, if (stacked) v else 0)
                },
                if (stacked) {
                    LinearLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.WRAP_CONTENT,
                    )
                } else {
                    LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                },
            )
            addView(
                tileRow(
                    listOf(
                        BookCameraSettingsState.ORDER_LEFT_FIRST to
                            R.string.ieum_book_camera_order_left_first,
                        BookCameraSettingsState.ORDER_RIGHT_FIRST to
                            R.string.ieum_book_camera_order_right_first,
                    ).map { (value, label) ->
                        tile(
                            activity.getString(label),
                            selected = { it.spreadOrder == value },
                            pick = { it.copy(spreadOrder = value) },
                        )
                    },
                ),
                if (stacked) {
                    LinearLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.WRAP_CONTENT,
                    )
                } else {
                    LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 2f)
                },
            )
        }
        val line = View(activity).apply {
            setBackgroundColor(activity.tokenColor(R.color.ieum_token_border))
        }
        refreshers += {
            val twoPages = current().layout != BookCameraSettingsState.LAYOUT_SINGLE
            order.visibility = visibleIf(twoPages)
            line.visibility = visibleIf(twoPages)
        }
        addView(order)
        addView(
            line,
            LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, activity.dpToPx(1f))
                .apply { setMargins(h, 0, h, 0) },
        )
        addView(buildFingerRow(h, v))
    }

    private fun buildFingerRow(h: Int, v: Int): View {
        val toggle = SwitchCompat(activity).apply {
            // the row takes the taps and speaks for the switch
            isClickable = false
            isFocusable = false
            importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
            background = null
            val thumb = activity.dpToPx(24f)
            thumbDrawable = GradientDrawable().apply {
                shape = GradientDrawable.OVAL
                setSize(thumb, thumb)
                setColor(activity.tokenColor(R.color.ieum_token_surface))
                // the gap between the knob and the edge of the track
                setStroke(activity.dpToPx(2f), android.graphics.Color.TRANSPARENT)
            }
            trackDrawable = GradientDrawable().apply {
                shape = GradientDrawable.RECTANGLE
                cornerRadius = activity.dimenPx(R.dimen.ieum_token_radius_full).toFloat()
                setSize(activity.dpToPx(44f), thumb)
                color = ColorStateList(
                    arrayOf(intArrayOf(android.R.attr.state_checked), intArrayOf()),
                    intArrayOf(
                        activity.tokenColor(R.color.ieum_token_primary),
                        activity.tokenColor(R.color.ieum_token_text_secondary),
                    ),
                )
            }
            switchMinWidth = activity.dpToPx(44f)
        }
        val row = LinearLayout(activity).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            minimumHeight = activity.dimenPx(R.dimen.ieum_token_hit)
            setPadding(h, v, h, v)
            isFocusable = true
            addView(
                LinearLayout(activity).apply {
                    orientation = LinearLayout.VERTICAL
                    addView(
                        activity.tokenText(R.dimen.ieum_token_text_body_s).apply {
                            text = activity.getString(R.string.ieum_book_camera_finger_label)
                        },
                    )
                    addView(
                        activity.tokenText(
                            R.dimen.ieum_token_text_body_s,
                            R.color.ieum_token_text_secondary,
                        ).apply { text = activity.getString(R.string.ieum_book_camera_finger_hint) },
                    )
                },
                LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                    .apply { marginEnd = activity.dimenPx(R.dimen.ieum_token_space_3) },
            )
            addView(toggle)
            setOnClickListener { change(current().copy(fingerRemoval = !current().fingerRemoval)) }
        }
        describeAs(row, "android.widget.Switch") { current().fingerRemoval }
        refreshers += { toggle.isChecked = current().fingerRemoval }
        return row
    }

    private fun sectionLabel(textRes: Int, first: Boolean = false): View =
        activity.tokenText(R.dimen.ieum_token_text_body_s, bold = true).apply {
            text = activity.getString(textRes)
            ViewCompat.setAccessibilityHeading(this, true)
            val top = if (first) 0 else activity.dimenPx(R.dimen.ieum_token_space_5)
            setPadding(0, top, 0, activity.dimenPx(R.dimen.ieum_token_space_2))
        }

    /** Tiles of one width side by side; one above the other when the text is large. */
    private fun tileRow(tiles: List<View>): View {
        if (activity.hasLargeText()) return column(tiles)
        return LinearLayout(activity).apply {
            orientation = LinearLayout.HORIZONTAL
            tiles.forEachIndexed { index, tile ->
                addView(
                    tile,
                    LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT, 1f).apply {
                        if (index > 0) marginStart = activity.dimenPx(R.dimen.ieum_token_space_2)
                    },
                )
            }
        }
    }

    private fun column(tiles: List<View>): View = LinearLayout(activity).apply {
        orientation = LinearLayout.VERTICAL
        tiles.forEachIndexed { index, tile ->
            addView(
                tile,
                LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT,
                ).apply {
                    if (index > 0) topMargin = activity.dimenPx(R.dimen.ieum_token_space_2)
                },
            )
        }
    }

    private fun tile(
        title: String,
        hint: String? = null,
        selected: (BookCameraSettingsState) -> Boolean,
        pick: (BookCameraSettingsState) -> BookCameraSettingsState,
    ): View {
        val titleText = activity.tokenText(R.dimen.ieum_token_text_body_s).apply {
            text = title
            if (hint == null) gravity = Gravity.CENTER
        }
        val plain = titleText.typeface
        val box = LinearLayout(activity).apply {
            orientation = LinearLayout.VERTICAL
            gravity = if (hint == null) Gravity.CENTER else Gravity.CENTER_VERTICAL
            minimumHeight = activity.dimenPx(R.dimen.ieum_token_hit)
            val h = activity.dimenPx(
                if (hint == null) R.dimen.ieum_token_space_2 else R.dimen.ieum_token_space_3,
            )
            val v = activity.dimenPx(R.dimen.ieum_token_space_2)
            setPadding(h, v, h, v)
            isFocusable = true
            addView(titleText)
            if (hint != null) {
                addView(
                    activity.tokenText(
                        R.dimen.ieum_token_text_caption,
                        R.color.ieum_token_text_secondary,
                    ).apply { text = hint },
                )
            }
            setOnClickListener { change(pick(current())) }
        }
        describeAs(box, "android.widget.RadioButton") { selected(current()) }
        refreshers += {
            val on = selected(current())
            titleText.setTypeface(plain, if (on) Typeface.BOLD else Typeface.NORMAL)
            box.background = activity.tokenShape(
                if (on) R.color.ieum_token_selected_bg else R.color.ieum_token_surface,
                if (on) R.color.ieum_token_accent else R.color.ieum_token_border,
                if (on) activity.dimenPx(R.dimen.ieum_token_selected_ring_w) else activity.dpToPx(1f),
            )
        }
        return box
    }

    private fun describeAs(view: View, className: String, checked: () -> Boolean) {
        ViewCompat.setAccessibilityDelegate(
            view,
            object : AccessibilityDelegateCompat() {
                override fun onInitializeAccessibilityNodeInfo(
                    host: View,
                    info: AccessibilityNodeInfoCompat,
                ) {
                    super.onInitializeAccessibilityNodeInfo(host, info)
                    info.className = className
                    info.isCheckable = true
                    info.isChecked = checked()
                }
            },
        )
    }

    private fun visibleIf(show: Boolean): Int = if (show) View.VISIBLE else View.GONE
}
