import UIKit

/// The capture settings of the book camera: page layout, how it captures, the interval, the order
/// of the two pages and finger removal. A choice applies at once and the sheet stays open.
internal final class BookCameraSettingsSheet: UIViewController {
    private let current: () -> BookCameraSettingsState
    private let onChange: (BookCameraSettingsState) -> Void
    private let onClosed: () -> Void

    /// Each brings one part in line with `current`.
    private var refreshers: [() -> Void] = []

    init(
        current: @escaping () -> BookCameraSettingsState,
        onChange: @escaping (BookCameraSettingsState) -> Void,
        onClosed: @escaping () -> Void
    ) {
        self.current = current
        self.onChange = onChange
        self.onClosed = onClosed
        super.init(nibName: nil, bundle: nil)
        modalPresentationStyle = .pageSheet
        if let sheet = sheetPresentationController {
            sheet.detents = [.medium(), .large()]
            sheet.selectedDetentIdentifier = .large
            sheet.prefersGrabberVisible = true
            sheet.preferredCornerRadius = BookCameraTokens.radiusSheet
        }
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = BookCameraTokens.surface
        buildViews()
        refresh()
    }

    override func viewDidDisappear(_ animated: Bool) {
        super.viewDidDisappear(animated)
        onClosed()
    }

    private func refresh() {
        for refresher in refreshers { refresher() }
    }

    private func change(_ mutate: (inout BookCameraSettingsState) -> Void) {
        var next = current()
        mutate(&next)
        onChange(next)
        refresh()
    }

    // MARK: - Views

    private func buildViews() {
        let title = Self.label(
            BookCameraStrings.settings,
            size: BookCameraTokens.textTitleM,
            weight: .bold,
            style: .headline
        )
        title.accessibilityTraits = .header
        let close = UIButton(type: .system)
        close.setImage(
            UIImage(
                systemName: "xmark",
                withConfiguration: UIImage.SymbolConfiguration(pointSize: 18, weight: .medium)
            ),
            for: .normal
        )
        close.tintColor = BookCameraTokens.textPrimary
        close.accessibilityLabel = BookCameraStrings.close
        close.addAction(
            UIAction { [weak self] _ in self?.dismiss(animated: true) },
            for: .touchUpInside
        )
        close.widthAnchor.constraint(equalToConstant: BookCameraTokens.hit).isActive = true
        close.heightAnchor.constraint(equalToConstant: BookCameraTokens.hit).isActive = true
        close.setContentHuggingPriority(.required, for: .horizontal)
        let header = UIStackView(arrangedSubviews: [title, close])
        header.alignment = .center

        let interval = Self.column(
            [
                sectionLabel(BookCameraStrings.intervalLabel),
                tileRow(
                    BookCameraSettingsState.intervalOptions.map { sec in
                        tile(BookCameraStrings.intervalSeconds(sec), nil, { $0.intervalSec == sec }) {
                            $0.intervalSec = sec
                        }
                    }
                ),
            ],
            spacing: BookCameraTokens.space2
        )
        refreshers.append { [weak self] in
            guard let self else { return }
            interval.isHidden = self.current().captureMode != BookCameraSettingsState.modeInterval
        }

        let content = Self.column(
            [
                header,
                Self.column(
                    [sectionLabel(BookCameraStrings.layoutLabel), tileRow(layoutTiles())],
                    spacing: BookCameraTokens.space2
                ),
                Self.column(
                    [sectionLabel(BookCameraStrings.modeLabel)] + modeTiles(),
                    spacing: BookCameraTokens.space2
                ),
                interval,
                buildCard(),
            ],
            spacing: BookCameraTokens.space5
        )
        content.setCustomSpacing(BookCameraTokens.space2, after: header)

        let scroll = UIScrollView()
        scroll.translatesAutoresizingMaskIntoConstraints = false
        content.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(scroll)
        scroll.addSubview(content)
        let guide = view.safeAreaLayoutGuide
        let inset = BookCameraTokens.space4
        NSLayoutConstraint.activate([
            scroll.leadingAnchor.constraint(equalTo: guide.leadingAnchor),
            scroll.trailingAnchor.constraint(equalTo: guide.trailingAnchor),
            scroll.topAnchor.constraint(equalTo: guide.topAnchor),
            scroll.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            content.leadingAnchor.constraint(
                equalTo: scroll.contentLayoutGuide.leadingAnchor, constant: inset),
            content.trailingAnchor.constraint(
                equalTo: scroll.contentLayoutGuide.trailingAnchor, constant: -inset),
            content.topAnchor.constraint(
                equalTo: scroll.contentLayoutGuide.topAnchor, constant: BookCameraTokens.space3),
            content.bottomAnchor.constraint(
                equalTo: scroll.contentLayoutGuide.bottomAnchor, constant: -inset),
            content.widthAnchor.constraint(
                equalTo: scroll.frameLayoutGuide.widthAnchor, constant: -2 * inset),
        ])
    }

    private func layoutTiles() -> [UIView] {
        [
            (BookCameraSettingsState.layoutSingle, BookCameraStrings.layoutSingle),
            (BookCameraSettingsState.layoutSpread, BookCameraStrings.layoutSpread),
            (BookCameraSettingsState.layoutAuto, BookCameraStrings.layoutAuto),
        ].map { value, label in
            tile(label, nil, { $0.layout == value }) { $0.layout = value }
        }
    }

    private func modeTiles() -> [UIView] {
        [
            (
                BookCameraSettingsState.modePageTurn,
                BookCameraStrings.modePageTurn,
                BookCameraStrings.modePageTurnDesc
            ),
            (
                BookCameraSettingsState.modeInterval,
                BookCameraStrings.modeInterval,
                BookCameraStrings.modeIntervalDesc
            ),
            (
                BookCameraSettingsState.modeManual,
                BookCameraStrings.modeManual,
                BookCameraStrings.modeManualDesc
            ),
        ].map { value, label, hint in
            tile(label, hint, { $0.captureMode == value }) { $0.captureMode = value }
        }
    }

    /// The order of the two pages and finger removal, in one frame.
    private func buildCard() -> UIView {
        let orderLabel = Self.label(BookCameraStrings.orderLabel)
        let tiles = tileRow(
            [
                (BookCameraSettingsState.orderLeftFirst, BookCameraStrings.orderLeftFirst),
                (BookCameraSettingsState.orderRightFirst, BookCameraStrings.orderRightFirst),
            ].map { value, label in
                tile(label, nil, { $0.spreadOrder == value }) { $0.spreadOrder = value }
            }
        )
        let order = UIStackView(arrangedSubviews: [orderLabel, tiles])
        order.axis = isLargeText ? .vertical : .horizontal
        order.alignment = isLargeText ? .fill : .center
        order.spacing = BookCameraTokens.space2
        if !isLargeText {
            tiles.widthAnchor.constraint(equalTo: order.widthAnchor, multiplier: 0.66).isActive = true
        }

        let line = UIView()
        line.backgroundColor = BookCameraTokens.border
        line.heightAnchor.constraint(equalToConstant: 1).isActive = true

        let finger = UISwitch()
        finger.onTintColor = BookCameraTokens.primary
        finger.accessibilityLabel = BookCameraStrings.fingerLabel
        finger.accessibilityHint = BookCameraStrings.fingerHint
        finger.addAction(
            UIAction { [weak self, weak finger] _ in
                let on = finger?.isOn ?? true
                self?.change { $0.fingerRemoval = on }
            },
            for: .valueChanged
        )
        finger.setContentHuggingPriority(.required, for: .horizontal)
        finger.setContentCompressionResistancePriority(.required, for: .horizontal)
        let words = Self.column(
            [
                Self.label(BookCameraStrings.fingerLabel),
                Self.label(BookCameraStrings.fingerHint, color: BookCameraTokens.textSecondary),
            ],
            spacing: 0
        )
        // the switch speaks for the row
        words.accessibilityElementsHidden = true
        let fingerRow = UIStackView(arrangedSubviews: [words, finger])
        fingerRow.alignment = .center
        fingerRow.spacing = BookCameraTokens.space3

        refreshers.append { [weak self] in
            guard let self else { return }
            let state = self.current()
            let onePage = state.layout == BookCameraSettingsState.layoutSingle
            order.isHidden = onePage
            line.isHidden = onePage
            finger.setOn(state.fingerRemoval, animated: false)
        }

        let card = BookCameraFrameView()
        let stack = Self.column([order, line, fingerRow], spacing: BookCameraTokens.space2)
        stack.translatesAutoresizingMaskIntoConstraints = false
        card.addSubview(stack)
        NSLayoutConstraint.activate([
            stack.leadingAnchor.constraint(
                equalTo: card.leadingAnchor, constant: BookCameraTokens.space4),
            stack.trailingAnchor.constraint(
                equalTo: card.trailingAnchor, constant: -BookCameraTokens.space4),
            stack.topAnchor.constraint(equalTo: card.topAnchor, constant: BookCameraTokens.space2),
            stack.bottomAnchor.constraint(
                equalTo: card.bottomAnchor, constant: -BookCameraTokens.space2),
        ])
        return card
    }

    private var isLargeText: Bool {
        traitCollection.preferredContentSizeCategory.isAccessibilityCategory
    }

    private func sectionLabel(_ text: String) -> UIView {
        let label = Self.label(text, weight: .bold)
        label.accessibilityTraits = .header
        return label
    }

    /// Tiles of one width side by side; one above the other when the text is large.
    private func tileRow(_ tiles: [UIView]) -> UIView {
        let row = UIStackView(arrangedSubviews: tiles)
        row.axis = isLargeText ? .vertical : .horizontal
        row.distribution = isLargeText ? .fill : .fillEqually
        row.spacing = BookCameraTokens.space2
        return row
    }

    private func tile(
        _ title: String,
        _ hint: String?,
        _ selected: @escaping (BookCameraSettingsState) -> Bool,
        _ pick: @escaping (inout BookCameraSettingsState) -> Void
    ) -> UIView {
        let box = BookCameraTile(title: title, hint: hint)
        box.addAction(
            UIAction { [weak self] _ in self?.change(pick) },
            for: .touchUpInside
        )
        refreshers.append { [weak self, weak box] in
            guard let self else { return }
            box?.isSelected = selected(self.current())
        }
        return box
    }

    fileprivate static func label(
        _ text: String,
        size: CGFloat = BookCameraTokens.textBodyS,
        weight: UIFont.Weight = .regular,
        style: UIFont.TextStyle = .subheadline,
        color: UIColor = BookCameraTokens.textPrimary
    ) -> UILabel {
        let label = UILabel()
        label.text = text
        label.textColor = color
        label.font = BookCameraTokens.scaledFont(size: size, weight: weight, textStyle: style)
        label.adjustsFontForContentSizeCategory = true
        label.numberOfLines = 0
        return label
    }

    fileprivate static func column(_ views: [UIView], spacing: CGFloat) -> UIStackView {
        let stack = UIStackView(arrangedSubviews: views)
        stack.axis = .vertical
        stack.spacing = spacing
        return stack
    }
}

/// A frame whose border follows the light and dark themes.
private final class BookCameraFrameView: UIView {
    init() {
        super.init(frame: .zero)
        layer.cornerRadius = BookCameraTokens.radiusCard
        layer.borderWidth = 1
        applyBorder()
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    override func traitCollectionDidChange(_ previousTraitCollection: UITraitCollection?) {
        super.traitCollectionDidChange(previousTraitCollection)
        applyBorder()
    }

    private func applyBorder() {
        layer.borderColor = BookCameraTokens.border.resolvedColor(with: traitCollection).cgColor
    }
}

/// One choice of a group: its name, and a line about it when the name does not say enough.
private final class BookCameraTile: UIControl {
    private let titleLabel: UILabel

    init(title: String, hint: String?) {
        titleLabel = BookCameraSettingsSheet.label(title)
        super.init(frame: .zero)
        var lines: [UIView] = [titleLabel]
        if let hint {
            lines.append(
                BookCameraSettingsSheet.label(
                    hint,
                    size: BookCameraTokens.textCaption,
                    style: .caption1,
                    color: BookCameraTokens.textSecondary
                )
            )
        } else {
            titleLabel.textAlignment = .center
        }
        let stack = BookCameraSettingsSheet.column(lines, spacing: 0)
        stack.translatesAutoresizingMaskIntoConstraints = false
        stack.isUserInteractionEnabled = false
        addSubview(stack)
        let h = hint == nil ? BookCameraTokens.space2 : BookCameraTokens.space3
        NSLayoutConstraint.activate([
            heightAnchor.constraint(greaterThanOrEqualToConstant: BookCameraTokens.hit),
            stack.leadingAnchor.constraint(equalTo: leadingAnchor, constant: h),
            stack.trailingAnchor.constraint(equalTo: trailingAnchor, constant: -h),
            stack.centerYAnchor.constraint(equalTo: centerYAnchor),
            stack.topAnchor.constraint(
                greaterThanOrEqualTo: topAnchor, constant: BookCameraTokens.space2),
        ])
        layer.cornerRadius = BookCameraTokens.radiusControl
        isAccessibilityElement = true
        accessibilityLabel = title
        accessibilityHint = hint
        applyAppearance()
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    override var isSelected: Bool {
        didSet { applyAppearance() }
    }

    override func traitCollectionDidChange(_ previousTraitCollection: UITraitCollection?) {
        super.traitCollectionDidChange(previousTraitCollection)
        applyAppearance()
    }

    private func applyAppearance() {
        titleLabel.font = BookCameraTokens.scaledFont(
            size: BookCameraTokens.textBodyS,
            weight: isSelected ? .bold : .regular,
            textStyle: .subheadline
        )
        backgroundColor = isSelected ? BookCameraTokens.selectedBg : BookCameraTokens.surface
        layer.borderWidth = isSelected ? BookCameraTokens.selectedRingWidth : 1
        let stroke = isSelected ? BookCameraTokens.accent : BookCameraTokens.border
        layer.borderColor = stroke.resolvedColor(with: traitCollection).cgColor
        accessibilityTraits = isSelected ? [.button, .selected] : .button
    }
}
