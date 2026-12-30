import SwiftUI
import UIKit

/// The desktop app's palette and type (src/app/globals.css): ink mixed into one
/// surface, hairline edges, and a single accent used only for state (running,
/// unread, waiting, send).
enum Theme {
    static let background = dynamic(light: 0xFCFCFD, dark: 0x1F1F24)
    /// Pressed rows, code, wells.
    static let surface = dynamic(light: 0xF5F5F6, dark: 0x2A2A2F)
    /// Under grouped lists, where the rows are the lighter part.
    static let grouped = dynamic(light: 0xF7F7F8, dark: 0x1F1F24)
    /// The user's own messages: a light wash of the text color, as on the desktop.
    static let prompt = Color(uiColor: UIColor { UIColor(hex: $0.userInterfaceStyle == .dark ? 0xE3E4E6 : 0x1B1B1B).withAlphaComponent($0.userInterfaceStyle == .dark ? 0.09 : 0.06) })
    /// The page's own color in light, lifted in dark; its hairline makes it a card.
    static let card = dynamic(light: 0xFCFCFD, dark: 0x25252A)
    static let raised = dynamic(light: 0xEFEFF0, dark: 0x35353A)
    static let border = dynamic(light: 0xE5E5E6, dark: 0x313136)
    static let borderAccent = dynamic(light: 0xDDDDDE, dark: 0x3D3D42)
    static let text = dynamic(light: 0x1B1B1B, dark: 0xE3E4E6)
    static let muted = dynamic(light: 0x727273, dark: 0x8E8E92)
    static let faint = dynamic(light: 0x99999A, dark: 0x6A6A6E)
    static let accent = Color("AccentColor")
    static let success = dynamic(light: 0x52A450, dark: 0x69C967)
    /// The accent, as on the desktop: no hue of its own.
    static let warning = accent
    static let danger = dynamic(light: 0xC94446, dark: 0xFF7E78)
    static let info = dynamic(light: 0x8160D8, dark: 0xC2A1FF)
    // highlight.js GitHub theme, as on the desktop.
    static let codeComment = dynamic(light: 0x6E7781, dark: 0x8B949E)
    static let codeKeyword = dynamic(light: 0xCF222E, dark: 0xFF7B72)
    static let codeLiteral = dynamic(light: 0x0550AE, dark: 0x79C0FF)
    static let codeString = dynamic(light: 0x0A3069, dark: 0xA5D6FF)
    static let codeTitle = dynamic(light: 0x8250DF, dark: 0xD2A8FF)
    // GitHub's diff colors, as in the desktop's edit card.
    static let diffAdd = dynamic(light: 0xDAFBE1, dark: 0x033A16).opacity(0.4)
    static let diffAddText = dynamic(light: 0x116329, dark: 0xAFF5B4)
    static let diffDel = dynamic(light: 0xFFEBE9, dark: 0x490202).opacity(0.4)
    static let diffDelText = dynamic(light: 0x82071E, dark: 0xFFDCD7)

    // Inter, the desktop's sans (`ios/scripts/inter-fonts.py`); anything it
    // lacks, like Chinese, falls back to the system font. A touch larger than
    // the desktop's ramp, for reading at arm's length, and it follows the
    // system text size.
    static let content = scaled(16, .body)
    static let row = scaled(15, .body)
    static let title = scaled(15, .headline, .semibold)
    static let label = scaled(14, .subheadline)
    static let meta = scaled(12.5, .footnote)
    static let caption = scaled(12, .caption)
    static let micro = scaled(11, .caption2)
    static let heading = scaled(18, .title3)
    static let large = scaled(20, .title2)

    /// Inter at a set size, for places laid out around it.
    static func ui(_ size: CGFloat, _ weight: Font.Weight = .regular) -> Font { .custom(face(weight), fixedSize: size) }

    static func uiFont(_ size: CGFloat, _ weight: Font.Weight = .regular) -> UIFont {
        UIFont(name: face(weight), size: size) ?? .systemFont(ofSize: size)
    }

    private static func scaled(_ size: CGFloat, _ style: Font.TextStyle, _ weight: Font.Weight = .regular) -> Font {
        .custom(face(weight), size: size, relativeTo: style)
    }

    private static func face(_ weight: Font.Weight) -> String {
        switch weight {
        case .medium: "Inter-Medium"
        case .semibold: "Inter-SemiBold"
        case .bold: "Inter-Bold"
        default: "Inter-Regular"
        }
    }

    /// The navigation titles UIKit draws.
    @MainActor
    static func styleBars() {
        UINavigationBar.appearance().titleTextAttributes = [.font: uiFont(15, .semibold), .foregroundColor: UIColor(text)]
    }

    static let code = Font.system(.footnote, design: .monospaced)
    /// Extra leading for body text; CJK needs more air than the default.
    static let contentLeading: CGFloat = 5

    /// A soft spring for presses and state changes; none with Reduce Motion.
    static let spring = Animation.spring(response: 0.32, dampingFraction: 0.72)

    private static func dynamic(light: UInt32, dark: UInt32) -> Color {
        Color(uiColor: UIColor { $0.userInterfaceStyle == .dark ? UIColor(hex: dark) : UIColor(hex: light) })
    }
}

extension UIColor {
    convenience init(hex: UInt32) {
        self.init(
            red: CGFloat((hex >> 16) & 0xFF) / 255,
            green: CGFloat((hex >> 8) & 0xFF) / 255,
            blue: CGFloat(hex & 0xFF) / 255,
            alpha: 1
        )
    }
}

/// A line icon from the set the desktop uses (`ios/scripts/lucide-icons.mjs`).
struct LucideIcon: View {
    let name: String
    @ScaledMetric private var size: CGFloat

    init(_ name: String, size: CGFloat = 18) {
        self.name = name
        _size = ScaledMetric(wrappedValue: size)
    }

    var body: some View {
        Image("lucide-\(name)").resizable().frame(width: size, height: size).accessibilityHidden(true)
    }
}

/// The Cetus glyph in the app icon's light: the icon shader's own output, grainy
/// and tinted by the theme, as behind the desktop's new chat. For anywhere the
/// logo is shown large; the line version is for icon sizes.
struct GlyphGlow: View {
    /// Width of the glyph itself; its light spills past the frame.
    var size: CGFloat = 120
    /// The accent, lifted toward white in the dark.
    private static let light = Color(uiColor: UIColor { $0.userInterfaceStyle == .dark ? UIColor(hex: 0xA5A0ED) : UIColor(hex: 0x827BE6) })

    var body: some View {
        Image("GlyphGlow")
            .resizable()
            .foregroundStyle(Self.light)
            .mask { Image("GlyphGrain").resizable(resizingMode: .tile) }
            // The outline spans 0.48 of the picture.
            .frame(width: size / 0.48, height: size / 0.48)
            .frame(width: size, height: size)
            .allowsHitTesting(false)
            .accessibilityHidden(true)
    }
}

/// Rounded-square folder avatar, the same one the Mac draws: the color /
/// emoji picked there, else the repo's icon for a git folder that has one,
/// else an initial on a hue derived from the name. The default "Chat"
/// workspace isn't a folder to the user, so it gets a plain chat glyph.
struct FolderAvatar: View {
    let dir: String
    let name: String
    var size: CGFloat = 22
    var isDefault = false

    @Environment(RemoteStore.self) private var store

    private static let palette: [UInt32] = [0xB0577F, 0x4F8A8B, 0x7C6BD6, 0xC27C3E, 0x5A7FC2, 0x6E9A4F, 0xA05BB0, 0x8A7560]

    var body: some View {
        if isDefault {
            LucideIcon("message-square", size: size * 0.76)
                .foregroundStyle(Theme.muted)
                .frame(width: size, height: size)
        } else if let style = store.sidebar.avatars[dir] {
            tile(style)
        } else if let icon = store.folderIcons[dir] {
            Image(uiImage: icon)
                .resizable()
                .interpolation(.high)
                .scaledToFill()
                .frame(width: size, height: size)
                .clipShape(RoundedRectangle(cornerRadius: size * 0.26, style: .continuous))
        } else {
            tile(nil)
        }
    }

    private func tile(_ style: FolderStyle?) -> some View {
        let initial = name.first.map { String($0).uppercased() } ?? "·"
        let hash = name.unicodeScalars.reduce(UInt32(5381)) { ($0 &<< 5) &+ $0 &+ $1.value }
        let color = Color(uiColor: UIColor(hex: style?.color ?? Self.palette[Int(hash % UInt32(Self.palette.count))]))
        let emoji = style?.emoji
        return Text(emoji ?? initial)
            .font(Theme.ui(size * (emoji == nil ? 0.5 : 0.62), .semibold))
            .foregroundStyle(.white)
            .frame(width: size, height: size)
            // An emoji brings its own colors; a soft tint keeps the shape.
            .background(color.opacity(emoji == nil ? 1 : 0.22), in: RoundedRectangle(cornerRadius: size * 0.26, style: .continuous))
    }
}

/// A labelled selector card ("Folder / Mac / Runtime").
struct FieldCard<Content: View>: View {
    let label: String
    @ViewBuilder var content: Content

    var body: some View {
        HStack {
            VStack(alignment: .leading, spacing: 4) {
                Text(label)
                    .font(Theme.meta)
                    .foregroundStyle(Theme.muted)
                content
                    .font(Theme.label)
                    .foregroundStyle(Theme.text)
            }
            Spacer(minLength: 8)
            Image(systemName: "chevron.down")
                .font(.footnote.weight(.medium))
                .foregroundStyle(Theme.muted)
        }
        .padding(.horizontal, 14)
        .frame(minHeight: 56)
        .rsiCard()
        .contentShape(Rectangle())
    }
}

extension String {
    /// Last path component, or "Chat" for the default (empty) workspace.
    var folderName: String {
        let last = (self as NSString).lastPathComponent
        return last.isEmpty ? "Chat" : last
    }
}

/// Shrinks a control a touch while pressed and springs it back on release.
struct PressScaleStyle: ButtonStyle {
    var scale: CGFloat = 0.9
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaleEffect(configuration.isPressed && !reduceMotion ? scale : 1)
            .animation(reduceMotion ? nil : Theme.spring, value: configuration.isPressed)
    }
}

extension View {
    /// A grouped system list in the app's own colors.
    func themedList() -> some View {
        listStyle(.insetGrouped).scrollContentBackground(.hidden).background(Theme.grouped).tint(Theme.accent)
    }

    /// A section's header or footer.
    func listNote() -> some View {
        font(Theme.caption).foregroundStyle(Theme.muted).textCase(nil)
    }

    func themedRows() -> some View {
        listRowBackground(Theme.card).listRowSeparatorTint(Theme.border)
    }
}
