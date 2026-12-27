import SwiftUI
import UIKit

/// Keeps a transcript on its latest message until the reader scrolls away.
///
/// The one question that matters is whether the feed is *following*. A drag
/// ends it, coming to rest near the end starts it again, and so do sending and
/// the jump button. While following, anything that changes the height (words
/// streaming in, a card landing, the keyboard, a growing composer) brings the
/// end back into view; while not, only the keyboard moves the messages, by as
/// much as it moves the composer.
@MainActor
@Observable
final class FeedFollow {
    /// How far the end may sit below the visible area before the reader
    /// counts as "away".
    static let slack: CGFloat = 120

    /// Worth offering the jump button.
    private(set) var showsJump = false
    /// Something arrived below while the reader was away.
    private(set) var hasNews = false

    @ObservationIgnored private(set) var following = true { didSet { update() } }
    @ObservationIgnored private var position = FeedPosition()
    @ObservationIgnored private var touching = false
    @ObservationIgnored private var jumping = false
    @ObservationIgnored private var slide: Task<Void, Never>?
    /// The keyboard is moving, and the messages with it.
    @ObservationIgnored private var sliding = false
    @ObservationIgnored private var link: CADisplayLink?
    /// How far the keyboard holds the composer above its resting place.
    @ObservationIgnored private var lift: CGFloat?
    /// The keyboard's own spring, as this system has it.
    @ObservationIgnored private var spring: UISpringTimingParameters?
    /// Where the feed last came to rest.
    @ObservationIgnored private var restedAt: CGFloat?
    /// Where a slide away from the end is headed, and the inset it ends with.
    @ObservationIgnored private var held: (offset: CGFloat, inset: CGFloat)?
    @ObservationIgnored weak var scrollView: UIScrollView?
    /// Where the finger landed, and whether the feed was following then.
    @ObservationIgnored private var touchStart: (offset: CGFloat, following: Bool)?
    /// Scrolls the end into view.
    @ObservationIgnored var scrollToEnd: (Animation?) -> Void = { _ in }

    func moved(to new: FeedPosition) {
        let old = position
        position = new
        // Room gained from a leaving keyboard isn't the reader reaching the end.
        if !touching, !jumping, !sliding, new.visibleHeight == old.visibleHeight,
           new.isNear, !old.isNear { following = true }
        if new.contentHeight > old.contentHeight, old.contentHeight > 0, !following { hasNews = true }
        update()
        if old.contentHeight != new.contentHeight {
            keepUp()
        } else if old.visibleHeight != new.visibleHeight {
            // The keyboard's notification may still be on its way, and then
            // the slide takes care of this.
            DispatchQueue.main.async { [weak self] in self?.keepUp() }
        }
    }

    // MARK: Keyboard

    /// The keyboard slides in or out: move the messages in the very same
    /// animation. The scroll view already has its new insets by now, but
    /// SwiftUI only reports them as they settle, and scrolling then has the
    /// messages chase a composer that already covers them.
    func keyboard(_ note: Notification) {
        guard let info = note.userInfo, let sv = scrollView, let window = sv.window,
              !sv.isBehindSheet else { return }
        let risen = Self.lift(info[UIResponder.keyboardFrameEndUserInfoKey], in: window)
        let before = lift ?? Self.lift(info[UIResponder.keyboardFrameBeginUserInfoKey], in: window)
        lift = risen
        guard !touching, !jumping else { return }
        let top = -sv.adjustedContentInset.top
        var target: CGFloat
        if following {
            held = nil
            target = max(end(of: sv), top)
            restedAt = target
        } else {
            // Reading further up: the same lines stay above the composer.
            guard abs(risen - before) > 0.5 else { return }
            var from = sv.contentOffset.y
            // A leaving keyboard takes its inset first, which may already have
            // pulled the feed back to its new end.
            if risen < before, from >= end(of: sv) - 1, let restedAt { from = max(from, restedAt) }
            // The keyboard's share is in the inset; the composer's gap follows
            // frame by frame, and `hold` adds it as it comes.
            let gap = ComposerDock.gapChange(homeInset: window.safeAreaInsets.bottom)
            let pending = before == 0 ? gap : risen == 0 ? -gap : 0
            let inset = sv.adjustedContentInset.bottom + pending
            let final = max(min(from + risen - before, end(of: sv) + pending), top)
            held = (final, inset)
            restedAt = final
            target = max(final - pending, top)
        }

        let duration = info[UIResponder.keyboardAnimationDurationUserInfoKey] as? Double ?? 0.25
        let curve = info[UIResponder.keyboardAnimationCurveUserInfoKey] as? UInt ?? 7
        slide?.cancel()
        sliding = true
        slide = Task { @MainActor in
            try? await Task.sleep(for: .seconds(duration + 0.25))
            guard !Task.isCancelled else { return }
            if let held, !following, !touching { scrollView?.contentOffset.y = held.offset }
            endSlide()
            keepUp()
        }
        if risen < before, let spring {
            let animator = UIViewPropertyAnimator(duration: duration, timingParameters: spring)
            animator.addAnimations { sv.contentOffset.y = target }
            animator.startAnimation()
        } else {
            UIView.animate(withDuration: duration, delay: 0, options: [.init(rawValue: curve << 16), .allowUserInteraction, .beginFromCurrentState]) {
                sv.contentOffset.y = target
            }
            if risen > before { learnSpring(of: sv, duration: duration) }
        }
        // The composer's own gap over the keyboard changes frame by frame, and
        // the end of the scroll range with it: keep to it on the way.
        link?.invalidate()
        link = CADisplayLink(target: FrameTick { [weak self] in self?.hold() }, selector: #selector(FrameTick.fire))
        link?.add(to: .main, forMode: .common)
    }

    /// A rising keyboard posts from inside its own animation, and ours takes on
    /// its spring. A leaving one posts from outside, where the same curve is an
    /// older, slower spring: keep the one from the rise for it.
    private func learnSpring(of sv: UIScrollView, duration: Double) {
        let used = (sv.layer.animationKeys() ?? []).lazy
            .filter { $0.hasPrefix("bounds.origin") }
            .compactMap { sv.layer.animation(forKey: $0) as? CASpringAnimation }
            .first { abs($0.duration - duration) < 0.01 }
        guard let used else { return }
        spring = UISpringTimingParameters(mass: used.mass, stiffness: used.stiffness, damping: used.damping, initialVelocity: .zero)
    }

    /// How far a keyboard with this frame raises the composer.
    private static func lift(_ frame: Any?, in window: UIWindow) -> CGFloat {
        guard let frame = (frame as? NSValue)?.cgRectValue, frame.width > 0 else { return 0 }
        let overlap = window.screen.bounds.maxY - frame.minY
        // The same sliver KeyboardState ignores.
        guard overlap > 80 else { return 0 }
        return overlap + ComposerDock.keyboardGap - ComposerDock.restGap(homeInset: window.safeAreaInsets.bottom)
    }

    private func hold() {
        guard sliding, !touching, let sv = scrollView else { return }
        let end: CGFloat
        if following {
            end = self.end(of: sv)
        } else if let held {
            end = held.offset + sv.adjustedContentInset.bottom - held.inset
        } else { return }
        // Only that gap. Further off, the keyboard's own inset isn't in yet.
        let off = abs(sv.contentOffset.y - end)
        if off > 0.3, off < 40, end > -sv.adjustedContentInset.top {
            sv.contentOffset.y = end
        }
    }

    /// The offset that is as far down as the content goes.
    private func end(of sv: UIScrollView) -> CGFloat {
        sv.contentSize.height + sv.adjustedContentInset.bottom - sv.bounds.height
    }

    private func endSlide() {
        guard sliding else { return }
        sliding = false
        held = nil
        slide?.cancel()
        link?.invalidate()
        link = nil
    }

    /// iOS 17, which reports no scroll position: the end came into or left view.
    func endVisible(_ visible: Bool) {
        position.isNear = visible
        following = visible
    }

    private func keepUp() {
        guard following, !touching, !jumping, !sliding else { return }
        scrollToEnd(UIAccessibility.isReduceMotionEnabled ? nil : .smooth(duration: 0.2))
    }

    func phase(_ phase: FeedPhase) {
        switch phase {
        case .dragging:
            guard !touching else { return }
            endSlide()
            touchStart = scrollView.map { ($0.contentOffset.y, following && !jumping) }
            touching = true
            jumping = false
            following = false
        case .coasting:
            // A fling the jump just cut short may still report itself.
            if !jumping { touching = true }
        case .idle:
            guard touching else { return }
            touching = false
            if !sliding { restedAt = scrollView?.contentOffset.y }
            // A touch, or a reply growing under a resting finger, isn't the
            // reader leaving the end.
            let stayed = touchStart.map { start in
                start.following && (scrollView?.contentOffset.y ?? 0) > start.offset - 24
            } ?? false
            touchStart = nil
            following = stayed || position.isNear
            if stayed { keepUp() }
        }
    }

    /// To the end from wherever, at once: a fling still coasting is stopped
    /// first so the two don't fight.
    func jump(_ animation: Animation? = .spring(response: 0.42, dampingFraction: 0.9)) {
        if let sv = scrollView, sv.isDecelerating || sv.isDragging {
            sv.setContentOffset(sv.contentOffset, animated: false)
        }
        endSlide()
        touching = false
        jumping = animation != nil
        following = true
        // After the rows that prompted it have laid out.
        Task { @MainActor in
            scrollToEnd(animation)
            try? await Task.sleep(for: .milliseconds(animation == nil ? 60 : 480))
            guard following, !touching else { return }
            jumping = false
            scrollToEnd(nil)
        }
    }

    /// Only the real changes: every write here redraws the button.
    private func update() {
        if following, hasNews { hasNews = false }
        let show = !following && !position.isNear
        if show != showsJump { showsJump = show }
    }
}

private extension UIView {
    /// Under a sheet or an alert, whose keyboard isn't the composer's.
    var isBehindSheet: Bool {
        var next: UIResponder? = self
        while let current = next, !(current is UIViewController) { next = current.next }
        return (next as? UIViewController)?.presentedViewController != nil
    }
}

/// A display link's target; the link holds it strongly, so not the feed itself.
private final class FrameTick: NSObject {
    let action: () -> Void
    init(_ action: @escaping () -> Void) { self.action = action }
    @objc func fire() { action() }
}

struct FeedPosition: Equatable {
    var isNear = true
    var visibleHeight: CGFloat = 0
    var contentHeight: CGFloat = 0
}

enum FeedPhase { case idle, dragging, coasting }

extension View {
    func tracksFeed(_ feed: FeedFollow) -> some View {
        modifier(FeedTracking(feed: feed))
            .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillChangeFrameNotification)) {
                feed.keyboard($0)
            }
    }
}

private struct FeedTracking: ViewModifier {
    let feed: FeedFollow

    func body(content: Content) -> some View {
        if #available(iOS 18, *) {
            content
                // Opens on the latest message without a visible jump.
                .defaultScrollAnchor(.bottom, for: .initialOffset)
                .onScrollGeometryChange(for: FeedPosition.self) { g in
                    // The offset counts from under the top bar; the container is only
                    // what shows between that and the dock (or the keyboard).
                    let distance = g.contentSize.height - (g.contentOffset.y + g.contentInsets.top + g.containerSize.height)
                    return FeedPosition(
                        isNear: distance <= FeedFollow.slack,
                        visibleHeight: g.containerSize.height.rounded(),
                        contentHeight: g.contentSize.height.rounded())
                } action: { _, new in feed.moved(to: new) }
                .onScrollPhaseChange { _, phase in
                    switch phase {
                    case .tracking, .interacting: feed.phase(.dragging)
                    case .decelerating: feed.phase(.coasting)
                    default: feed.phase(.idle)
                    }
                }
        } else {
            // iOS 17 reports no scroll position; its own anchor keeps the end
            // in view while the reader is there.
            content.defaultScrollAnchor(.bottom)
        }
    }
}

/// The end of the transcript: what "to the bottom" scrolls to.
/// Nothing comes after it in the scroll content, so that being scrolled here and
/// being scrolled as far as it goes are the same place.
struct FeedEnd: View {
    static let height: CGFloat = 1
    let feed: FeedFollow

    var body: some View {
        if #available(iOS 18, *) {
            Color.clear.frame(height: Self.height)
        } else {
            Color.clear.frame(height: Self.height).onGeometryChange(for: Bool.self) { g in
                guard let visible = g.bounds(of: .scrollView) else { return true }
                // In the marker's own space: how far the visible bottom sits below it.
                return visible.maxY >= -FeedFollow.slack
            } action: { feed.endVisible($0) }
        }
    }
}

/// Finds the UIScrollView around the transcript, for what SwiftUI can't do:
/// stopping a fling and moving in step with the keyboard.
struct FeedScrollGrabber: UIViewRepresentable {
    let feed: FeedFollow

    func makeUIView(context: Context) -> UIView {
        let view = UIView()
        view.isUserInteractionEnabled = false
        return view
    }

    func updateUIView(_ view: UIView, context: Context) {
        guard feed.scrollView == nil else { return }
        DispatchQueue.main.async {
            var node = view.superview
            while let current = node, !(current is UIScrollView) { node = current.superview }
            feed.scrollView = node as? UIScrollView
        }
    }
}
