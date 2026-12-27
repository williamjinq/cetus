import SwiftUI
import UIKit

extension UIApplication {
    func dismissKeyboard() {
        sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
    }
}

extension View {
    /// Tapping empty space hides the keyboard. Buttons and links inside keep
    /// their own taps (a child gesture wins over this one).
    func tapDismissesKeyboard() -> some View {
        contentShape(Rectangle())
            .onTapGesture { UIApplication.shared.dismissKeyboard() }
    }

    /// A downward swipe hides the keyboard — for views that don't scroll
    /// (scroll views use `.scrollDismissesKeyboard` instead).
    func swipeDownDismissesKeyboard() -> some View {
        simultaneousGesture(
            DragGesture(minimumDistance: 20).onEnded { g in
                if g.translation.height > 30 && g.translation.height > abs(g.translation.width) {
                    UIApplication.shared.dismissKeyboard()
                }
            }
        )
    }
}

/// Whether the software keyboard is on screen, watched app-wide from launch.
/// A per-view flag only hears the notifications sent after the view appears:
/// a chat opened (or rebuilt) while the keyboard was already up thought it
/// was down and sank the composer into the keyboard.
@MainActor
@Observable
final class KeyboardState {
    static let shared = KeyboardState()
    private(set) var visible = false

    private init() {
        let center = NotificationCenter.default
        center.addObserver(forName: UIResponder.keyboardWillChangeFrameNotification, object: nil, queue: .main) { note in
            let frame = (note.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? NSValue)?.cgRectValue
            MainActor.assumeIsolated { KeyboardState.shared.update(frame: frame) }
        }
        center.addObserver(forName: UIResponder.keyboardWillHideNotification, object: nil, queue: .main) { _ in
            MainActor.assumeIsolated { KeyboardState.shared.set(false) }
        }
    }

    /// Up when the end frame reaches into the screen by more than a sliver
    /// (a hardware keyboard's shortcut bar only).
    private func update(frame: CGRect?) {
        guard let frame else { return }
        let screen = UIScreen.main.bounds
        set(frame.minY < screen.maxY - 80 && frame.width > 0)
    }

    private func set(_ up: Bool) {
        guard up != visible else { return }
        // The system keyboard's own spring, so the composer's inset change
        // moves with it instead of drifting against it.
        withAnimation(.interpolatingSpring(mass: 3, stiffness: 1000, damping: 500)) { visible = up }
    }
}

/// Where the composer rests: low over the home indicator while the keyboard
/// is down, a clear gap above it while it's up.
struct ComposerDock: ViewModifier {
    /// Under the box while it sits on the keyboard.
    static let keyboardGap: CGFloat = 10

    /// From the box to the screen's edge with the keyboard down.
    static func restGap(homeInset: CGFloat) -> CGFloat { homeInset > 0 ? min(homeInset, 20) : 10 }

    /// What the padding under the box gains when the keyboard comes up.
    static func gapChange(homeInset: CGFloat) -> CGFloat {
        keyboardGap - (restGap(homeInset: homeInset) - homeInset)
    }

    private var keyboard: KeyboardState { KeyboardState.shared }

    /// The home-indicator inset, 0 on a device with a Home button.
    private var homeInset: CGFloat {
        UIApplication.shared.connectedScenes
            .compactMap { ($0 as? UIWindowScene)?.keyWindow?.safeAreaInsets.bottom }
            .first ?? 0
    }

    /// Clear behind a glass composer so content scrolls under it.
    private var dockBackground: Color {
        if #available(iOS 26, *) { return .clear }
        return Theme.background
    }

    func body(content: Content) -> some View {
        content
            .padding(.horizontal, 12)
            .padding(.top, 6)
            // Into the home-indicator inset, keeping ~20 pt to the edge. The
            // negative padding only while the keyboard is down: over the
            // keyboard it would tuck the box under the keys.
            .padding(.bottom, keyboard.visible ? Self.keyboardGap : Self.restGap(homeInset: homeInset) - homeInset)
            .background(dockBackground.ignoresSafeArea(edges: .bottom))
            // The gaps around the box take the tap, so a near miss doesn't
            // fall through to the transcript and put the keyboard away.
            .contentShape(Rectangle())
    }
}

extension View {
    func composerDock() -> some View { modifier(ComposerDock()) }
}
