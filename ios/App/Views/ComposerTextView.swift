import SwiftUI
import UIKit

/// The composer's text area: a growing UITextView (1–8 lines) whose Paste
/// also accepts images — SwiftUI's TextField only takes text.
struct ComposerTextView: UIViewRepresentable {
    @Binding var text: String
    /// Bumped by a tap anywhere on the composer box: each new value asks for
    /// the keyboard once. A counter rather than a Bool, so a repeat tap is
    /// never lost to a flag that already reads "focused".
    var focusRequest: Int
    var placeholder: String
    var onPasteImages: ([UIImage]) -> Void

    /// Body size, like the transcript; follows the system text size.
    private static var font: UIFont { UIFontMetrics(forTextStyle: .body).scaledFont(for: Theme.uiFont(16)) }
    private static let maxLines: CGFloat = 8

    func makeUIView(context: Context) -> PasteTextView {
        let v = PasteTextView()
        v.delegate = context.coordinator
        v.font = Self.font
        v.adjustsFontForContentSizeCategory = true
        v.textColor = UIColor(Theme.text)
        v.tintColor = UIColor(Theme.accent)
        v.backgroundColor = .clear
        v.textContainerInset = .zero
        v.textContainer.lineFragmentPadding = 0
        v.isScrollEnabled = false
        v.keyboardDismissMode = .interactive
        v.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        v.placeholderLabel.text = placeholder
        v.placeholderLabel.font = Self.font
        v.placeholderLabel.adjustsFontForContentSizeCategory = true
        v.placeholderLabel.textColor = UIColor(Theme.faint)
        v.onPasteImages = onPasteImages
        return v
    }

    func updateUIView(_ v: PasteTextView, context: Context) {
        context.coordinator.parent = self
        v.onPasteImages = onPasteImages
        if v.text != text {
            v.text = text
            v.placeholderLabel.isHidden = !text.isEmpty
        }
        v.placeholderLabel.text = placeholder
        // Never resign from here: a stale "not focused" read during the
        // keyboard's own layout pass used to drop the keyboard right after a
        // tap raised it. Taps elsewhere and scrolling put it away instead.
        if focusRequest != context.coordinator.focusRequest {
            context.coordinator.focusRequest = focusRequest
            if !v.isFirstResponder {
                DispatchQueue.main.async { if v.window != nil { v.becomeFirstResponder() } }
            }
        }
    }

    func sizeThatFits(_ proposal: ProposedViewSize, uiView v: PasteTextView, context: Context) -> CGSize? {
        let width = proposal.width ?? 300
        let fit = v.sizeThatFits(CGSize(width: width, height: .greatestFiniteMagnitude)).height
        let maxHeight = ceil(Self.font.lineHeight * Self.maxLines)
        let scroll = fit > maxHeight
        if v.isScrollEnabled != scroll {
            DispatchQueue.main.async { v.isScrollEnabled = scroll }
        }
        return CGSize(width: width, height: min(max(fit, ceil(Self.font.lineHeight)), maxHeight))
    }

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    final class Coordinator: NSObject, UITextViewDelegate {
        var parent: ComposerTextView
        /// The last request acted on; starts at the first value so opening
        /// a screen doesn't raise the keyboard by itself.
        var focusRequest: Int
        init(_ parent: ComposerTextView) {
            self.parent = parent
            focusRequest = parent.focusRequest
        }

        func textViewDidChange(_ v: UITextView) {
            parent.text = v.text
            (v as? PasteTextView)?.placeholderLabel.isHidden = !v.text.isEmpty
        }
    }
}

final class PasteTextView: UITextView {
    var onPasteImages: (([UIImage]) -> Void)?
    let placeholderLabel = UILabel()

    override init(frame: CGRect, textContainer: NSTextContainer?) {
        super.init(frame: frame, textContainer: textContainer)
        placeholderLabel.translatesAutoresizingMaskIntoConstraints = false
        addSubview(placeholderLabel)
        NSLayoutConstraint.activate([
            placeholderLabel.leadingAnchor.constraint(equalTo: leadingAnchor),
            placeholderLabel.topAnchor.constraint(equalTo: topAnchor),
        ])
    }

    required init?(coder: NSCoder) { fatalError() }

    override func canPerformAction(_ action: Selector, withSender sender: Any?) -> Bool {
        if action == #selector(paste(_:)) && UIPasteboard.general.hasImages { return true }
        return super.canPerformAction(action, withSender: sender)
    }

    override func paste(_ sender: Any?) {
        let board = UIPasteboard.general
        if board.hasImages, let images = board.images, !images.isEmpty {
            onPasteImages?(images)
            // Copied web content can carry both; keep the text part too.
            if board.hasStrings, !(board.string ?? "").isEmpty, !board.hasURLs { super.paste(sender) }
            return
        }
        super.paste(sender)
    }
}
