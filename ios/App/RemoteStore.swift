import CetusRemoteKit
import CryptoKit
import Network
import Observation
import SwiftUI
import UIKit

/// The desktop sidebar's folder layout, pushed by the Mac's webview.
struct SidebarLayout {
    var defaultDir = ""
    var dirs: [String] = []
    var hidden: Set<String> = []
    var collapsed: Set<String> = []
    /// Chats the Mac's sidebar leaves out (Cetus coordinator sessions).
    var hiddenChats: Set<String> = []
    /// Colors / emoji the user picked for folders on the Mac, by dir.
    var avatars: [String: FolderStyle] = [:]
}

/// A folder avatar the user chose on the Mac: a palette color, an emoji
/// instead of the initial, or both.
struct FolderStyle: Equatable {
    var color: UInt32?
    var emoji: String?

    init?(_ j: JSON) {
        if let hex = j["color"].string, hex.hasPrefix("#") { color = UInt32(hex.dropFirst(), radix: 16) }
        emoji = j["emoji"].string.flatMap { $0.isEmpty ? nil : $0 }
        if color == nil && emoji == nil { return nil }
    }
}

/// One folder section of the chat list (or the global Pinned section).
struct ChatGroup: Identifiable {
    var id: String { dir }
    let dir: String
    let name: String
    let items: [Conversation]
    var isPinned = false
    var isDefault = false
}

/// The model and effort last picked for a runtime on this phone. New chats
/// start with it. "" = the runtime's own default.
struct TuningChoice: Equatable {
    var model = ""
    var effort = ""

    static func load(_ backend: String) -> TuningChoice {
        let d = UserDefaults.standard
        return TuningChoice(
            model: d.string(forKey: "tuning.\(backend).model") ?? "",
            effort: d.string(forKey: "tuning.\(backend).effort") ?? "")
    }

    func save(_ backend: String) {
        let d = UserDefaults.standard
        d.set(model, forKey: "tuning.\(backend).model")
        d.set(effort, forKey: "tuning.\(backend).effort")
    }

    /// This choice with anything the catalog doesn't list reset to default,
    /// for a pick remembered from another Mac or an older catalog.
    func valid(in tuning: RuntimeTuning) -> TuningChoice {
        let m = tuning.models.contains { $0.id == model } ? model : ""
        let e = tuning.efforts(forModel: m).contains { $0.id == effort } ? effort : ""
        return TuningChoice(model: m, effort: e)
    }
}

/// A folder suggestion from the Mac.
struct DirHit: Identifiable, Hashable {
    var id: String { path }
    let path: String
    let display: String
}

enum ConnectionState: Equatable {
    case idle
    case connecting
    case connected
    case failed(String)
    case unpaired
}

/// App-wide state: paired Macs, the live encrypted connection to the selected
/// one, and the conversation list it streams.
@MainActor
@Observable
final class RemoteStore {
    private(set) var hosts: [PairedHost] = []
    var selectedHostId: String? {
        didSet {
            UserDefaults.standard.set(selectedHostId, forKey: "selectedHost")
            if oldValue != selectedHostId {
                tunings = [:]
                loadedArchiveMode = nil
                conversations = []
                sidebar = SidebarLayout()
                outbox = [:]
                queued = [:]
                running = []
                recentChats = []
                rsi = RsiState()
                rsiTask?.cancel()
                rsiTask = nil
                pendingRsi = nil
                restoreCached()
                loadOutbox()
                link = .settling
                reconnect()
                settleLink()
            }
        }
    }
    /// The socket's own state, for logic. Screens show `link`.
    private(set) var state: ConnectionState = .idle {
        didSet { if state != oldValue { stateChanged() } }
    }
    private(set) var link: LinkStatus = .settling
    /// The user tapped Retry and it hasn't settled yet.
    private(set) var retryingByHand = false
    @ObservationIgnored private var linkTimer: Task<Void, Never>?
    @ObservationIgnored private var lastFailure: OfflineReason = .unreachable
    /// When the selected Mac's chats were last known to be current.
    private(set) var syncedAt: Date?
    private(set) var conversations: [Conversation] = []
    private var loadedArchiveMode: Bool?
    var hasLoadedList: Bool { loadedArchiveMode == showArchived }
    var running: Set<String> = []
    /// `running` comes from the Mac's list on this connection, not from before.
    private(set) var runsKnown = false
    private(set) var sidebar = SidebarLayout()
    /// Model and effort catalogs by runtime, as the selected Mac reports them.
    private(set) var tunings: [String: RuntimeTuning] = [:]
    private var tuningLoads: Set<String> = []
    /// Repo icons of git folders (an icon file from the repo, or its GitHub
    /// owner's avatar), by dir. Kept on disk so they show before the Mac answers.
    private(set) var folderIcons: [String: UIImage] = [:]
    private var iconVersions: [String: String] = [:]
    private var iconTask: Task<Void, Never>?
    var showArchived = false {
        didSet { Task { await refreshList() } }
    }

    /// Follow-ups typed while a chat's agent runs, per conversation. The next
    /// one goes out when the run ends; Steer sends one right away.
    var queued: [String: [OutgoingMessage]] = [:]
    /// Messages the Mac hasn't taken yet, per conversation (Outbox.swift).
    var outbox: [String: [OutgoingMessage]] = [:]
    @ObservationIgnored var delivering: Set<String> = []
    /// This Mac runs a repeated send only once.
    @ObservationIgnored private(set) var sendOnce = false
    /// The last few chats opened, so going back to one draws it at once.
    @ObservationIgnored private var recentChats: [ChatModel] = []

    /// The chat on screen, fed this connection's events.
    weak var activeChat: ChatModel? {
        didSet {
            if let id = activeChat?.conversationId { PushCenter.shared.clearDelivered(conversationId: id) }
        }
    }
    /// A chat a tapped notification asked to open; the list view pushes it.
    var pendingOpen: String?
    /// The selected Mac's RSI projects (RsiStore.swift).
    var rsi = RsiState()
    /// An RSI inbox item a tapped notification asked to open.
    var pendingRsi: String?
    @ObservationIgnored var rsiTask: Task<Void, Never>?
    /// Whether the app is on screen; the Mac skips pushes while it is.
    @ObservationIgnored private var isForeground = false
    @ObservationIgnored private var leftAt: Date?
    /// The last draft edit the Mac sent (DraftStore); open composers follow it.
    var remoteDraft: RemoteDraft?
    @ObservationIgnored var draftPushes: [String: Task<Void, Never>] = [:]
    @ObservationIgnored private var prefetchTask: Task<Void, Never>?

    @ObservationIgnored private let networkMonitor = NWPathMonitor()
    private var hadNetwork: Bool?
    @ObservationIgnored private var networkInterface: NWInterface.InterfaceType?
    private var limitPrefetch = false
    private var connection: RemoteConnection?
    private var eventTask: Task<Void, Never>?
    private var retryTask: Task<Void, Never>?
    private var pulseTask: Task<Void, Never>?
    private var attempt = 0

    let deviceId: String = {
        if let d = Keychain.data("deviceId"), let s = String(data: d, encoding: .utf8) { return s }
        let id = UUID().uuidString
        Keychain.set(Data(id.utf8), for: "deviceId")
        return id
    }()

    #if DEBUG
    /// `-demoList <file>`: a fake paired Mac with a canned chat list, sidebar
    /// and model catalog, for screenshots without a Mac.
    private var demoReplies: [String: JSON] = [:]
    let demoList = UserDefaults.standard.string(forKey: "demoList")
    var isDemo: Bool { demoList != nil }
    #else
    var isDemo: Bool { false }
    #endif

    init() {
        #if DEBUG
        if let path = demoList, let data = FileManager.default.contents(atPath: path), let j = try? JSON.parse(data) {
            demoReplies = j["replies"].object ?? [:]
            let name = j["host"]["macName"].string ?? "Mac"
            let raw = #"{"sid":"demo","publicKey":"","relay":"","macName":"\#(name)","deviceToken":"","pairedAt":0}"#
            hosts = (try? JSONDecoder().decode(PairedHost.self, from: Data(raw.utf8))).map { [$0] } ?? []
            selectedHostId = hosts.first?.sid
            applySidebar(j["sidebar"])
            applyConversations(j["conversations"])
            for (k, v) in j["tunings"].object ?? [:] { tunings[k] = RuntimeTuning(v) }
            // `offline`: no Mac. `connectAfterMs`: one that answers late, from
            // the calm opening state or, with `offline`, from the offline one.
            sendOnce = true
            let delay = j["connectAfterMs"].int
            if j["offline"].bool == true {
                state = .failed("No connection")
                link = .offline(.mac)
            } else if delay == nil {
                state = .connected
                link = .online
            } else {
                state = .connecting
            }
            runsKnown = state == .connected
            if runsKnown { Task { await refreshRsi() } }
            if let delay {
                Task {
                    try? await Task.sleep(for: .milliseconds(delay))
                    state = .connected
                    runsKnown = true
                    await activeChat?.load()
                    pumpAll()
                    await refreshRsi()
                }
            }
            return
        }
        #endif
        if let d = Keychain.data("hosts"), let h = try? JSONDecoder().decode([PairedHost].self, from: d) {
            hosts = h
        }
        let saved = UserDefaults.standard.string(forKey: "selectedHost")
        selectedHostId = hosts.first { $0.sid == saved }?.sid ?? hosts.first?.sid
        restoreCached()
        loadOutbox()
        networkMonitor.pathUpdateHandler = { [weak self] path in
            Task { @MainActor in self?.networkChanged(path) }
        }
        networkMonitor.start(queue: DispatchQueue(label: "dev.cetus.mobile.network"))
        wirePush()
    }

    deinit { networkMonitor.cancel() }

    private func networkChanged(_ path: NWPath) {
        let available = path.status == .satisfied
        let recovered = hadNetwork == false && available
        hadNetwork = available
        limitPrefetch = !available || path.isConstrained || path.isExpensive
        if limitPrefetch { prefetchTask?.cancel() }
        let interface = path.availableInterfaces.first?.type
        let moved = networkInterface != nil && interface != networkInterface
        networkInterface = interface
        if !available, link.isOffline { link = .offline(.network) }
        if recovered, state != .unpaired {
            if link.isOffline { link = .settling; settleLink() }
            attempt = 0
            reconnect()
        } else if available, moved {
            // Wi-Fi to cellular or back: the old socket is likely dead.
            checkConnection(within: 5)
        }
    }

    // MARK: Link status

    /// How long a drop goes unmentioned, and how long reaching the Mac may
    /// take before it counts as offline.
    private static let dropGrace: Double = 2.5
    private static let settleTime: Double = 12

    private func stateChanged() {
        switch state {
        case .connected:
            linkTimer?.cancel()
            linkTimer = nil
            retryingByHand = false
            link = .online
        case .unpaired:
            linkTimer?.cancel()
            linkTimer = nil
            retryingByHand = false
            link = .unpaired
        case .idle:
            break
        case .connecting, .failed:
            if link == .online, let host = selectedHostId, !isDemo {
                syncedAt = Date()
                UserDefaults.standard.set(syncedAt, forKey: "synced.\(host)")
            }
            if linkTimer == nil, !link.isOffline { settleLink() }
        }
    }

    /// Give the connection its time before calling the Mac offline.
    private func settleLink() {
        linkTimer?.cancel()
        linkTimer = nil
        // Time in the background doesn't count: coming back starts it over.
        guard !isDemo, isForeground, state != .connected, state != .unpaired, selectedHostId != nil else { return }
        if link == .unpaired { link = .settling }
        linkTimer = Task {
            if link == .online {
                try? await Task.sleep(for: .seconds(Self.dropGrace))
                guard !Task.isCancelled else { return }
                link = .settling
            }
            try? await Task.sleep(for: .seconds(hadNetwork == false ? 2 : Self.settleTime))
            guard !Task.isCancelled else { return }
            linkTimer = nil
            retryingByHand = false
            link = .offline(hadNetwork == false ? .network : lastFailure)
        }
    }

    /// The Retry button, and pull to refresh while offline.
    func retryNow() {
        guard state != .connected else { return }
        retryingByHand = true
        link = .settling
        attempt = 0
        reconnect()
        settleLink()
    }

    /// Ask the Mac for a sign of life; without one, connect afresh.
    private func checkConnection(within seconds: Double) {
        guard state == .connected, let c = connection else { return }
        let foreground = isForeground
        Task {
            if await c.isAlive(foreground: foreground, within: seconds) { return }
            guard connection === c else { return }
            attempt = 0
            reconnect()
        }
    }

    /// The connection, waiting a moment for one that is still being made, so
    /// a tap right after opening the app works instead of failing.
    private func liveConnection() async throws -> RemoteConnection {
        let host = selectedHostId
        let deadline = ContinuousClock.now + .seconds(15)
        while true {
            if let connection { return connection }
            guard isForeground, host != nil, link == .settling || link == .online, .now < deadline else {
                throw RemoteError.closed
            }
            try await Task.sleep(for: .milliseconds(100))
            guard host == selectedHostId else { throw RemoteError.closed }
        }
    }

    // MARK: Recent chats

    func recentChat(_ id: String) -> ChatModel? { recentChats.first { $0.conversationId == id } }

    func remember(_ chat: ChatModel) {
        recentChats.removeAll { $0.conversationId == chat.conversationId }
        recentChats.insert(chat, at: 0)
        if recentChats.count > 6 { recentChats.removeLast() }
    }

    /// Draw the selected Mac's chat list as last seen; the Mac's answer
    /// replaces it once connected.
    private func restoreCached() {
        guard let host = selectedHostId else { return }
        syncedAt = UserDefaults.standard.object(forKey: "synced.\(host)") as? Date
        if !showArchived, let rows = SnapshotCache.list(host: host) { applyConversations(rows, live: false) }
        if let j = SnapshotCache.sidebar(host: host) { applySidebar(j) }
        if let j = SnapshotCache.rsi(host: host) { rsi = RsiState(cached: j) }
    }

    var selectedHost: PairedHost? { hosts.first { $0.sid == selectedHostId } }

    private func saveHosts() {
        if let d = try? JSONEncoder().encode(hosts) { Keychain.set(d, for: "hosts") }
    }

    // MARK: Pairing

    func pair(with offer: PairingOffer) async throws {
        let c = RemoteConnection()
        try await c.connect(relay: offer.relay, direct: offer.direct, sid: offer.sid, publicKey: offer.pk)
        let hello = try await c.hello(
            deviceId: deviceId, deviceName: UIDevice.current.name, token: nil, pairingSecret: offer.ps)
        await c.close()
        guard let token = hello.deviceToken else { throw RemoteError.handshakeFailed }
        let host = PairedHost(offer: offer, macName: hello.macName, deviceToken: token)
        hosts.removeAll { $0.sid == host.sid }
        hosts.append(host)
        saveHosts()
        if selectedHostId == host.sid {
            reconnect()
        } else {
            selectedHostId = host.sid
        }
        // A new Mac: introduce it to the others.
        MacLinker.linkIfDue(self)
    }

    func forget(_ host: PairedHost) {
        if host.sid == selectedHostId, let connection {
            Task { _ = try? await connection.request("push.unregister") }
        }
        PushKeys.forget(host.sid)
        hosts.removeAll { $0.sid == host.sid }
        saveHosts()
        SnapshotCache.forget(host: host.sid)
        OutboxFile.forget(host: host.sid)
        UserDefaults.standard.removeObject(forKey: "synced.\(host.sid)")
        UserDefaults.standard.removeObject(forKey: "openChat.\(host.sid)")
        if selectedHostId == host.sid {
            selectedHostId = hosts.first?.sid
            if hosts.isEmpty { disconnect(); state = .idle; conversations = [] }
        }
    }

    // MARK: Connection

    func ensureConnected() {
        switch state {
        case .connected, .connecting, .unpaired: return
        default: reconnect()
        }
    }

    func reconnect() {
        #if DEBUG
        if demoList != nil { return }
        #endif
        disconnect()
        loadCachedIcons()
        guard let host = selectedHost else { state = .idle; return }
        state = .connecting
        runsKnown = false
        retryTask = Task { await connect(host) }
    }

    private func disconnect() {
        prefetchTask?.cancel()
        iconTask?.cancel()
        retryTask?.cancel()
        eventTask?.cancel()
        pulseTask?.cancel()
        let old = connection
        connection = nil
        Task { await old?.close() }
    }

    private func connect(_ host: PairedHost) async {
        let c = RemoteConnection()
        do {
            try await c.connect(relay: host.relay, direct: host.direct, sid: host.sid, publicKey: host.publicKey)
            let hello = try await c.hello(
                deviceId: deviceId, deviceName: UIDevice.current.name, token: host.deviceToken, pairingSecret: nil)
            guard !Task.isCancelled, host.sid == selectedHostId else { await c.close(); return }
            if hello.macName != host.macName, let i = hosts.firstIndex(where: { $0.sid == host.sid }) {
                hosts[i].macName = hello.macName
                saveHosts()
            }
            connection = c
            sendOnce = hello.sendOnce
            runsKnown = false
            state = .connected
            attempt = 0
            pulseTask = Task { [weak self] in
                while true {
                    try? await Task.sleep(for: .seconds(25))
                    guard !Task.isCancelled, let self else { return }
                    if self.isForeground { self.checkConnection(within: 12) }
                }
            }
            eventTask = Task { [weak self] in
                for await e in c.events { self?.handle(e) }
                await self?.connectionDropped(c)
            }
            Task { await syncPush(c, sid: host.sid) }
            await refreshAfterConnect()
        } catch RemoteError.unpaired {
            await c.close()
            guard !Task.isCancelled, host.sid == selectedHostId else { return }
            state = .unpaired
        } catch {
            await c.close()
            guard !Task.isCancelled else { return }
            lastFailure = switch error as? RemoteError {
            case .macOffline: .mac
            case .handshakeFailed: .unverified
            default: .unreachable
            }
            state = .failed(error.localizedDescription)
            scheduleRetry()
        }
    }

    private func connectionDropped(_ c: RemoteConnection) async {
        let reason = await c.closeReason
        guard connection === c else { return }
        connection = nil
        pulseTask?.cancel()
        runsKnown = false
        lastFailure = reason == .macOffline ? .mac : .unreachable
        state = .failed((reason ?? .closed).localizedDescription)
        scheduleRetry()
    }

    private func scheduleRetry() {
        // Quick at first (most drops are a blip), then easing off.
        let delays: [Double] = [0.5, 1.5, 3, 5, 10, 20, 30]
        let delay = delays[min(attempt, delays.count - 1)]
        attempt += 1
        retryTask = Task {
            try? await Task.sleep(for: .seconds(delay))
            guard !Task.isCancelled, let host = selectedHost else { return }
            state = .connecting
            await connect(host)
        }
    }

    func request(_ method: String, _ params: JSON = [:]) async throws -> JSON {
        #if DEBUG
        if isDemo {
            while state != .connected {
                guard link == .settling else { throw RemoteError.closed }
                try await Task.sleep(for: .milliseconds(50))
            }
        }
        // A reply can be canned for one id: "owners.get:seo".
        if let reply = params["id"].string.flatMap({ demoReplies["\(method):\($0)"] }) ?? demoReplies[method] {
            try await Task.sleep(for: .milliseconds(reply["delayMs"].int ?? 0))
            for event in reply["events"].array ?? [] { handle(event) }
            if let refusal = reply["error"].string { throw RemoteError.server(refusal) }
            return reply["result"]
        }
        if isDemo { throw RemoteError.closed }
        #endif
        return try await liveConnection().request(method, params)
    }

    // MARK: Conversations

    private func refreshAfterConnect() async {
        async let list: Void = refreshList()
        await activeChat?.load()
        await list
        await refreshRsi()
    }

    /// Pull to refresh: also a nudge for a connection that is down.
    func pullToRefresh() async {
        if state != .connected, state != .unpaired { retryNow() }
        await refreshList()
    }

    func refreshList() async {
        async let layout: Void = refreshSidebar()
        await refreshConversations()
        await layout
    }

    private func refreshSidebar() async {
        guard let host = selectedHostId, let j = try? await request("workspaces.list"),
              host == selectedHostId else { return }
        applySidebar(j)
        SnapshotCache.saveSidebar(j, host: host)
        refreshIcons()
    }

    private func applySidebar(_ j: JSON) {
        let strings = { (key: String) in (j[key].array ?? []).compactMap(\.string) }
        sidebar = SidebarLayout(
            defaultDir: j["defaultWorkspace"].string ?? "",
            dirs: strings("dirs"),
            hidden: Set(strings("hidden")),
            collapsed: Set(strings("collapsed")),
            hiddenChats: Set(strings("hiddenChats")),
            avatars: (j["avatars"].object ?? [:]).compactMapValues(FolderStyle.init)
        )
    }

    // MARK: Folder icons

    private var iconsKey: String { "folderIcons.\(selectedHostId ?? "")" }

    private func iconFile(_ dir: String) -> URL {
        let name = SHA256.hash(data: Data("\(selectedHostId ?? "")\u{0}\(dir)".utf8))
            .map { String(format: "%02x", $0) }.joined()
        let folder = URL.cachesDirectory.appending(path: "folder-icons", directoryHint: .isDirectory)
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        return folder.appending(path: name)
    }

    private func loadCachedIcons() {
        iconVersions = UserDefaults.standard.dictionary(forKey: iconsKey) as? [String: String] ?? [:]
        folderIcons = [:]
        for dir in iconVersions.keys {
            if let image = UIImage(contentsOfFile: iconFile(dir).path) { folderIcons[dir] = image }
        }
    }

    /// Ask the Mac which folders have a repo icon and fetch the ones the
    /// cache lacks. A Mac too old to know the call just leaves the initials.
    private func refreshIcons() {
        iconTask?.cancel()
        iconTask = Task {
            guard let listing = try? await request("workspaces.icons").object, !Task.isCancelled else { return }
            for dir in iconVersions.keys where listing[dir] == nil {
                iconVersions[dir] = nil
                folderIcons[dir] = nil
                try? FileManager.default.removeItem(at: iconFile(dir))
            }
            for (dir, info) in listing {
                guard let v = info["v"].string else { continue }
                if iconVersions[dir] == v, folderIcons[dir] != nil { continue }
                guard let data = await fetchIcon(dir, fallback: info["url"].string), !Task.isCancelled,
                      let image = UIImage(data: data) else { continue }
                try? data.write(to: iconFile(dir), options: .atomic)
                folderIcons[dir] = image
                iconVersions[dir] = v
            }
            guard !Task.isCancelled else { return }
            UserDefaults.standard.set(iconVersions, forKey: iconsKey)
        }
    }

    private func fetchIcon(_ dir: String, fallback: String?) async -> Data? {
        let j = try? await request("workspaces.icon", ["dir": .string(dir)])
        if let b64 = j?["data"].string, let data = Data(base64Encoded: b64) { return data }
        // The Mac couldn't reach GitHub; maybe the phone can.
        guard let url = (j?["url"].string ?? fallback).flatMap(URL.init(string:)) else { return nil }
        return try? await URLSession.shared.data(from: url).0
    }

    func isDefaultFolder(_ dir: String) -> Bool {
        dir.isEmpty || dir == sidebar.defaultDir
    }

    func folderName(_ dir: String) -> String {
        dir.isEmpty || dir == sidebar.defaultDir ? "Chat" : dir.folderName
    }

    /// Chats grouped the way the Mac's sidebar draws them: Pinned first, then
    /// the default "Chat" folder and the user's folders in their order;
    /// folders the user removed on the Mac stay hidden here too.
    var groups: [ChatGroup] {
        var order: [String] = []
        var map: [String: [Conversation]] = [:]
        func ensure(_ dir: String) {
            guard map[dir] == nil, !sidebar.hidden.contains(dir) || dir == sidebar.defaultDir else { return }
            map[dir] = []
            order.append(dir)
        }
        if !sidebar.defaultDir.isEmpty { ensure(sidebar.defaultDir) }
        sidebar.dirs.forEach(ensure)
        let listed = conversations.filter { !$0.archived && $0.ownerId == nil && !sidebar.hiddenChats.contains($0.id) }
        for c in listed {
            ensure(c.workspaceDir)
            if !c.pinned { map[c.workspaceDir]?.append(c) }
        }
        var out = order.map { ChatGroup(dir: $0, name: folderName($0), items: map[$0] ?? [], isDefault: isDefaultFolder($0)) }
        let pinned = listed.filter { $0.pinned && !sidebar.hidden.contains($0.workspaceDir) }
        if !pinned.isEmpty {
            out.insert(ChatGroup(dir: "\u{0}pinned", name: "Pinned", items: pinned, isPinned: true), at: 0)
        }
        return out
    }

    /// Folders a new chat can go in, in sidebar order.
    var folders: [String] {
        groups.filter { !$0.isPinned }.map(\.dir)
    }

    func addFolder(_ dir: String) async throws {
        let j = try await request("workspaces.add", ["dir": .string(dir)])
        applySidebar(j)
        if let host = selectedHostId { SnapshotCache.saveSidebar(j, host: host) }
    }

    func searchDirs(_ query: String) async throws -> [DirHit] {
        let j = try await request("fs.searchDirs", ["query": .string(query)])
        return (j.array ?? []).compactMap { h in
            h["path"].string.map { DirHit(path: $0, display: h["display"].string ?? $0) }
        }
    }

    func makeFolder(in parent: String, named name: String) async throws -> String {
        let j = try await request("fs.mkdir", ["parent": .string(parent), "name": .string(name)])
        guard let path = j["path"].string else { throw RemoteError.server("Couldn't create the folder.") }
        return path
    }

    private func refreshConversations() async {
        let archived = showArchived
        guard let host = selectedHostId else { return }
        guard let rows = try? await request("conversations.list", ["archived": .bool(archived)]) else {
            // Refused, with the Mac still there: don't hold messages back.
            if host == selectedHostId, state == .connected, !runsKnown { runsKnown = true; pumpAll() }
            return
        }
        // A toggle while the request was out asks for the other list.
        guard archived == showArchived, host == selectedHostId else { return }
        if !archived { SnapshotCache.saveList(rows, host: host) }
        applyConversations(rows)
        if !archived { prefetchChats() }
    }

    /// Chats fetched ahead so their first open draws at once.
    private static let prefetchCount = 6

    /// Fetch the most recent chats whose cached copy is older than their last
    /// change, one at a time (the Mac's uplink can be slow), so the next open
    /// draws from the cache. Running chats are skipped: their snapshot is
    /// outdated within seconds, and the open turn isn't cached anyway.
    private func prefetchChats() {
        guard !limitPrefetch, let host = selectedHostId else { return }
        let wanted = conversations
            .filter { !running.contains($0.id) && !$0.archived && $0.ownerId == nil }
            .sorted { $0.updatedAt > $1.updatedAt }
            .prefix(Self.prefetchCount)
            .filter { !SnapshotCache.isFresh(host: host, id: $0.id, updatedAt: $0.updatedAt) }
            .map(\.id)
        guard !wanted.isEmpty else { return }
        prefetchTask?.cancel()
        prefetchTask = Task { [weak self] in
            for id in wanted {
                guard let self, !Task.isCancelled, self.selectedHostId == host, self.state == .connected else { return }
                // The open chat fetches its own.
                if self.activeChat?.conversationId == id { continue }
                guard let snapshot = try? await self.request("conversations.get", ["id": .string(id)]) else { return }
                guard !Task.isCancelled, self.selectedHostId == host else { return }
                SnapshotCache.saveChat(snapshot, host: host, id: id)
            }
        }
    }

    /// `live: false` for a cached list, whose run states are old news.
    private func applyConversations(_ rows: JSON, live: Bool = true) {
        loadedArchiveMode = showArchived
        var list = (rows.array ?? []).compactMap(Conversation.init)
        if showArchived { list = list.filter(\.archived) }
        conversations = list.sorted {
            if $0.pinned != $1.pinned { return $0.pinned }
            return $0.updatedAt > $1.updatedAt
        }
        guard live else { return }
        let observed = Set(list.map(\.id))
        // One being sent right now is running, whatever the list says.
        running.subtract(observed.subtracting(delivering))
        running.formUnion(list.filter { $0.runState == "running" }.map(\.id))
        // A run may have ended while the app was away from the events.
        for id in queued.keys where observed.contains(id) && !running.contains(id) { drainQueue(id) }
        guard state == .connected else { return }
        runsKnown = true
        pumpAll()
    }

    /// Fetch a runtime's model and effort catalog. The last answer stays on
    /// screen while a newer one loads. A Mac too old to know the method leaves
    /// the catalog missing, and the picker hidden.
    func loadTuning(_ backend: String) async {
        guard !tuningLoads.contains(backend) else { return }
        tuningLoads.insert(backend)
        defer { tuningLoads.remove(backend) }
        let host = selectedHostId
        guard let j = try? await request("runtimes.tuning", ["backend": .string(backend)]),
              host == selectedHostId else { return }
        tunings[backend] = RuntimeTuning(j)
    }

    /// Request fields that set a chat's model and effort. The built-in runtime
    /// takes a concrete pair, the CLI runtimes take "" for their own default.
    func tuningParams(_ choice: TuningChoice, backend: String) -> [String: JSON] {
        guard let tuning = tunings[backend], !tuning.isEmpty else { return [:] }
        if backend == Runtime.pi.rawValue {
            guard let model = tuning.model(for: choice.model),
                  let effort = tuning.effort(for: choice.effort, model: choice.model) else { return [:] }
            return ["model": ["model": .string(model.id), "reasoning": .string(effort.id)]]
        }
        return ["cliModel": .string(choice.model), "cliEffort": .string(choice.effort)]
    }

    func createConversation(runtime: Runtime, workspaceDir: String?, tuning: TuningChoice = TuningChoice()) async throws -> Conversation {
        var params: [String: JSON] = ["backend": .string(runtime.rawValue)]
        params.merge(tuningParams(tuning, backend: runtime.rawValue)) { _, new in new }
        if let workspaceDir { params["workspaceDir"] = .string(workspaceDir) }
        let r = try await request("conversations.create", .object(params))
        guard let c = Conversation(r) else { throw RemoteError.server("Couldn't create the chat.") }
        if c.archived == showArchived, !conversations.contains(where: { $0.id == c.id }) {
            conversations.insert(c, at: 0)
        }
        return c
    }

    /// Branch a chat into a new one: all of it, or up to the end of the turn
    /// at `messageIndex` in the Mac's history.
    func fork(_ id: String, at messageIndex: Int?) async throws -> Conversation {
        var params: [String: JSON] = ["id": .string(id)]
        if let messageIndex { params["messageIndex"] = .number(Double(messageIndex)) }
        let r: JSON
        do {
            r = try await request("conversations.fork", .object(params))
        } catch RemoteError.server(let message) {
            if message.contains("unknown method") {
                throw RemoteError.server("Update Cetus on your Mac to fork chats from your iPhone.")
            }
            if message.contains("turn is still running") {
                throw RemoteError.server("This turn is still running. Fork from an earlier reply, or wait for it to finish.")
            }
            throw RemoteError.server(message)
        }
        guard let c = Conversation(r) else { throw RemoteError.server("Couldn't fork the chat.") }
        if c.archived == showArchived, !conversations.contains(where: { $0.id == c.id }) {
            conversations.insert(c, at: 0)
        }
        return c
    }

    /// Optimistic: the row changes on screen before the Mac answers (a
    /// swiped chat leaves the list at once), and goes back if it refuses.
    func update(_ id: String, _ patch: [String: JSON]) async throws {
        let before = conversations.first { $0.id == id }
        if var c = before {
            c.apply(patch)
            replace(c)
        }
        var params = patch
        params["id"] = .string(id)
        do {
            let r = try await request("conversations.update", .object(params))
            if let c = Conversation(r) { replace(c) }
        } catch {
            if let before { replace(before) }
            throw error
        }
        await refreshList()
    }

    /// Reading a chat on the phone clears its unread dot here at once and
    /// on the Mac (an older Mac ignores the field; its own view clears it).
    func markRead(_ id: String) {
        guard var c = conversations.first(where: { $0.id == id }), c.unread else { return }
        c.unread = false
        replace(c)
        Task { _ = try? await request("conversations.update", ["id": .string(id), "unread": .bool(false)]) }
    }

    private func replace(_ c: Conversation) {
        if let i = conversations.firstIndex(where: { $0.id == c.id }) { conversations[i] = c }
        activeChat?.conversationChanged(c)
    }

    private func handle(_ envelope: JSON) {
        rsiEvent(envelope)
        switch envelope["type"].string {
        case "conversation_updated", "conversation_created":
            if let c = Conversation(envelope["conversation"]) {
                if let i = conversations.firstIndex(where: { $0.id == c.id }) {
                    conversations[i] = c
                } else if c.archived == showArchived {
                    conversations.insert(c, at: 0)
                }
                activeChat?.conversationChanged(c)
                if activeChat?.conversationId == c.id { markRead(c.id) }
            }
        case "draft_updated":
            receiveDraft(envelope)
        case "conversation_deleted":
            conversations.removeAll { $0.id == envelope["id"].string }
        case "workspaces_updated":
            // The Mac's sidebar gained, lost or reordered folders.
            Task { await refreshSidebar() }
        case "resync":
            Task { await refreshAfterConnect() }
        case "pi_error":
            // The runtime's own complaint about the run on screen.
            if let id = envelope["conversationId"].string, activeChat?.conversationId == id,
               let message = envelope["message"].string
            {
                activeChat?.error = message
            }
        case "pi_event":
            guard let id = envelope["conversationId"].string else { return }
            let e = envelope["event"]
            // A run that retries by itself is still running; `agent_settled`
            // is what ends it.
            let ended = (e["type"].string == "agent_end" && e["willRetry"].bool != true)
                || (e["type"].string == "agent_settled" && running.contains(id))
            if e["type"].string == "agent_start" { running.insert(id) }
            if ended { running.remove(id) }
            if activeChat?.conversationId == id { activeChat?.apply(e, seq: envelope["seq"].int) }
            if ended { drainQueue(id) }
            // A reply that lands while this chat is on screen is read already.
            if ended, activeChat?.conversationId == id {
                Task { @MainActor in
                    await refreshList()
                    markRead(id)
                }
            }
        default:
            break
        }
    }

    // MARK: Push

    private func wirePush() {
        let push = PushCenter.shared
        push.onChange = { [weak self] in
            guard let self, let c = self.connection, let sid = self.selectedHostId else { return }
            Task { await self.syncPush(c, sid: sid) }
        }
        push.open = { [weak self] sid, conversationId, inboxId in
            guard let self, self.hosts.contains(where: { $0.sid == sid }) else { return }
            if self.selectedHostId != sid { self.selectedHostId = sid }
            if let inboxId { self.pendingRsi = inboxId } else { self.pendingOpen = conversationId }
        }
        push.answer = { [weak self] sid, conversationId, requestId, allow in
            await self?.answerControl(sid: sid, conversationId: conversationId, requestId: requestId, allow: allow) ?? false
        }
        push.visibleConversation = { [weak self] in self?.activeChat?.conversationId }
    }

    /// Tell the Mac where to push (or that it shouldn't) and whether we're
    /// on screen. An older Mac answers "unknown method"; that's fine.
    private func syncPush(_ c: RemoteConnection, sid: String) async {
        if let reg = PushCenter.shared.registration(for: sid) {
            _ = try? await c.request("push.register", reg)
        } else if PushCenter.shared.authorization == .denied {
            _ = try? await c.request("push.unregister")
        }
        _ = try? await c.request("push.presence", ["foreground": .bool(isForeground)])
    }

    func setForeground(_ on: Bool) {
        guard on != isForeground else { return }
        isForeground = on
        if on {
            MacLinker.linkIfDue(self)
            let away = leftAt.map { -$0.timeIntervalSinceNow } ?? 0
            leftAt = nil
            if state != .connected, !hosts.isEmpty, state != .unpaired {
                // Back after a while: a fresh try, and a calm screen for it.
                if away > 5 {
                    if link.isOffline { link = .settling }
                    attempt = 0
                    reconnect()
                }
                if !link.isOffline { settleLink() }
            } else if away > 3 {
                // iOS may have killed the socket while we slept. This also
                // tells the Mac we're back on screen.
                checkConnection(within: 4)
                return
            }
        } else {
            leftAt = Date()
            linkTimer?.cancel()
            linkTimer = nil
        }
        guard let connection else { return }
        // Going to the background: finish telling the Mac before iOS
        // suspends the socket, or it would keep skipping our pushes.
        let bg = on ? .invalid : UIApplication.shared.beginBackgroundTask(withName: "cetus.presence")
        Task {
            _ = try? await connection.request("push.presence", ["foreground": .bool(on)])
            if bg != .invalid { UIApplication.shared.endBackgroundTask(bg) }
        }
    }

    /// Allow / Deny from a notification. Uses the live session when it's to
    /// the right Mac, otherwise a short one of its own (the app may have been
    /// launched in the background just for this).
    func answerControl(sid: String, conversationId: String, requestId: String, allow: Bool) async -> Bool {
        guard let host = hosts.first(where: { $0.sid == sid }) else { return false }
        var own: RemoteConnection?
        let c: RemoteConnection
        if sid == selectedHostId, state == .connected, let live = connection {
            c = live
        } else {
            let fresh = RemoteConnection()
            do {
                try await fresh.connect(relay: host.relay, direct: host.direct, sid: host.sid, publicKey: host.publicKey)
                _ = try await fresh.hello(
                    deviceId: deviceId, deviceName: UIDevice.current.name, token: host.deviceToken, pairingSecret: nil)
            } catch {
                await fresh.close()
                return false
            }
            own = fresh
            c = fresh
        }
        defer { if let own { Task { await own.close() } } }
        do {
            let pending = try await c.request("conversations.pendingControls", ["id": .string(conversationId)])
            guard let control = (pending.array ?? []).map(ControlRequest.init).first(where: { $0.requestKey == requestId })
            else {
                // Already answered (on the Mac, or the run ended).
                return true
            }
            var params: [String: JSON] = [
                "id": .string(conversationId),
                "requestId": control.raw["requestId"],
                "response": control.response(allow: allow),
            ]
            if let source = control.source { params["source"] = .string(source) }
            _ = try await c.request("conversations.control", .object(params))
            if activeChat?.conversationId == conversationId { activeChat?.controlAnswered(requestId) }
            return true
        } catch {
            return false
        }
    }
}
