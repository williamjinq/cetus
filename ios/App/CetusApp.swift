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
        Theme.styleBars()
        // What waits on you wears the accent, as in the desktop sidebar.
        let bar = UITabBarAppearance()
        for layout in [bar.stackedLayoutAppearance, bar.inlineLayoutAppearance, bar.compactInlineLayoutAppearance] {
            for state in [layout.normal, layout.selected] {
                state.badgeBackgroundColor = UIColor(Theme.warning)
                state.badgeTextAttributes = [.foregroundColor: UIColor.white]
            }
            layout.normal.titleTextAttributes = [.font: Theme.uiFont(10, .medium)]
            layout.selected.titleTextAttributes = [.font: Theme.uiFont(10, .semibold)]
        }
        UITabBar.appearance().standardAppearance = bar
    }

    var body: some Scene {
        WindowGroup {
            RootView(pendingOffer: $pendingOffer)
                .environment(store)
                .font(Theme.row)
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
                        Image(uiImage: TabIcon.chats)
                    }
                }
                .tag(Tab.chats)
            RsiView()
                .tabItem {
                    Label { Text("RSI") } icon: { Image(uiImage: TabIcon.rsi) }
                }
                .tag(Tab.rsi)
                .badge(store.rsi.waitingCount)
        }
        // Neutral, like the desktop sidebar: the accent is for state.
        .tint(Theme.text)
        .onChange(of: store.pendingOpen, initial: true) { _, id in if id != nil { tab = .chats } }
        .onChange(of: store.pendingRsi, initial: true) { _, id in if id != nil { tab = .rsi } }
    }
}

/// Tab bar glyphs: the lines the desktop sidebar uses for the same places. The
/// bar keeps an image's own size, so these are drawn at a set one.
@MainActor
private enum TabIcon {
    static let chats = draw("lucide-message-square")
    static let rsi = draw("RsiGlyph")

    private static func draw(_ asset: String) -> UIImage {
        let size = CGSize(width: 21, height: 21)
        return UIGraphicsImageRenderer(size: size).image { _ in
            UIImage(named: asset)?.draw(in: CGRect(origin: .zero, size: size))
        }
        .withRenderingMode(.alwaysTemplate)
    }
}

extension PairingOffer: Identifiable {
    public var id: String { sid + ps }
}
