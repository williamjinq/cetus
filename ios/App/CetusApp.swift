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
                .tabItem { Label("Chats", systemImage: "bubble.left.and.bubble.right") }
                .tag(Tab.chats)
            RsiView()
                .tabItem {
                    Label { Text("RSI") } icon: { Image("RsiGlyph") }
                }
                .tag(Tab.rsi)
                .badge(store.rsi.waitingCount)
        }
        .tint(Theme.accent)
        .onChange(of: store.pendingOpen, initial: true) { _, id in if id != nil { tab = .chats } }
        .onChange(of: store.pendingRsi, initial: true) { _, id in if id != nil { tab = .rsi } }
    }
}

extension PairingOffer: Identifiable {
    public var id: String { sid + ps }
}
