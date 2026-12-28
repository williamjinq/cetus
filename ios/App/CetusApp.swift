import CetusRemoteKit
import SwiftUI

@main
struct CetusApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) private var appDelegate
    @State private var store = RemoteStore()
    @State private var pendingOffer: PairingOffer?
    @Environment(\.scenePhase) private var phase

    init() {
        // Watch the keyboard before any composer appears.
        _ = KeyboardState.shared
    }

    var body: some Scene {
        WindowGroup {
            RootView(pendingOffer: $pendingOffer)
                .environment(store)
                // System Camera scans of the QR land here (cetus://pair#…).
                .onOpenURL { url in
                    if let offer = PairingOffer.parse(url.absoluteString) { pendingOffer = offer }
                }
                .onChange(of: phase) { _, now in
                    if now == .active { store.ensureConnected() }
                    store.setForeground(now == .active)
                    if now == .active, !store.hosts.isEmpty {
                        Task { await PushCenter.shared.requestAuthorization() }
                    }
                }
                // Ask for notifications right after the first pairing.
                .onChange(of: store.hosts.isEmpty) { _, empty in
                    if !empty { Task { await PushCenter.shared.requestAuthorization() } }
                }
                #if DEBUG
                // Simulator testing without a camera or taps:
                //   simctl launch … -pairLink 'cetus://pair#…' [-openChat <id>]
                .task {
                    if let link = UserDefaults.standard.string(forKey: "pairLink"),
                       let offer = PairingOffer.parse(link)
                    {
                        pendingOffer = offer
                    }
                }
                #endif
        }
    }
}

struct RootView: View {
    @Environment(RemoteStore.self) private var store
    @Binding var pendingOffer: PairingOffer?

    var body: some View {
        Group {
            #if DEBUG
            if UserDefaults.standard.string(forKey: "demoSnapshot") != nil {
                NavigationStack { ChatView(conversationId: "demo") }
            } else if store.hosts.isEmpty {
                PairView(initialOffer: pendingOffer)
            } else {
                HomeTabs()
            }
            #else
            if store.hosts.isEmpty {
                PairView(initialOffer: pendingOffer)
            } else {
                HomeTabs()
            }
            #endif
        }
        .sheet(item: Binding(
            get: { store.hosts.isEmpty ? nil : pendingOffer },
            set: { pendingOffer = $0 }
        )) { offer in
            NavigationStack { PairView(initialOffer: offer) }
        }
        .onAppear { store.ensureConnected() }
        // An offer is single-use: once it produced a host, drop it so the
        // sheet above doesn't reopen on the consumed code.
        .onChange(of: store.hosts.count) { pendingOffer = nil }
    }
}

/// Chats, and the RSI projects that keep working on their own.
struct HomeTabs: View {
    enum Tab: String { case chats, rsi }

    @Environment(RemoteStore.self) private var store
    @AppStorage("homeTab") private var tab = Tab.chats

    var body: some View {
        TabView(selection: $tab) {
            ConversationListView()
                .tabItem {
                    Label {
                        Text("Chats")
                    } icon: {
                        Image(uiImage: TabIcon.symbol("bubble.left.and.bubble.right", selected: tab == .chats))
                    }
                }
                .tag(Tab.chats)
            RsiView()
                .tabItem {
                    Label { Text("RSI") } icon: { Image(uiImage: TabIcon.rsi(selected: tab == .rsi)) }
                }
                .tag(Tab.rsi)
                .badge(store.rsi.waitingCount)
        }
        .tint(Theme.accent)
        .onChange(of: store.pendingOpen, initial: true) { _, id in if id != nil { tab = .chats } }
        .onChange(of: store.pendingRsi, initial: true) { _, id in if id != nil { tab = .rsi } }
    }
}

/// Tab bar glyphs. The bar sizes plain SF Symbols itself, and large, but keeps
/// an image's own size, so these are drawn at a set one. Outline until picked,
/// filled on the tab you're on.
@MainActor
private enum TabIcon {
    /// 12 pt: the two bubbles are wide, and at this size as tall as the RSI mark.
    static func symbol(_ name: String, selected: Bool) -> UIImage {
        let config = UIImage.SymbolConfiguration(pointSize: 12, weight: selected ? .semibold : .regular)
        return UIImage(systemName: selected ? name + ".fill" : name, withConfiguration: config)?
            .withRenderingMode(.alwaysTemplate) ?? UIImage()
    }

    static func rsi(selected: Bool) -> UIImage { selected ? rsiOn : rsiOff }

    private static let rsiOn = draw("RsiGlyphFill")
    private static let rsiOff = draw("RsiGlyph")

    private static func draw(_ asset: String) -> UIImage {
        let size = CGSize(width: 18, height: 18)
        return UIGraphicsImageRenderer(size: size).image { _ in
            UIImage(named: asset)?.draw(in: CGRect(origin: .zero, size: size))
        }
        .withRenderingMode(.alwaysTemplate)
    }
}

extension PairingOffer: Identifiable {
    public var id: String { sid + ps }
}
