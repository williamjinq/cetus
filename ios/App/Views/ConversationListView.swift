import CetusRemoteKit
import SwiftUI

enum Route: Hashable {
    case chat(String)
    case newChat(folder: String?)
    case rsiProject(String)
    /// An inbox item of any project.
    case rsiReview(String)
}

/// The home screen: chats grouped by folder, exactly like the Mac sidebar.
struct ConversationListView: View {
    @Environment(RemoteStore.self) private var store
    @State private var createdChat: ChatModel?
    @State private var path: [Route] = []
    @State private var addingFolder = false
    @State private var sheet: HostSheet?
    @State private var expanded: Set<String> = []
    @State private var collapsed: Set<String>?

    private static let previewCount = 7

    var body: some View {
        @Bindable var store = store
        NavigationStack(path: $path) {
            // A List rather than a ScrollView for the native swipe actions.
            List {
                topActions.plainRow()
                if store.showArchived {
                    archivedList
                } else {
                    sectionHeader.plainRow()
                    ForEach(store.groups) { group in
                        groupView(group)
                    }
                    if store.groups.isEmpty {
                        listPlaceholder(empty: "No chats yet").plainRow()
                    }
                }
                Color.clear.frame(height: 24).plainRow()
            }
            .listStyle(.plain)
            .scrollContentBackground(.hidden)
            .environment(\.defaultMinListRowHeight, 0)
            .scrollIndicators(.hidden)
            .refreshable { await store.pullToRefresh() }
            .background(Theme.background)
            .toolbar(.hidden, for: .navigationBar)
            .navigationDestination(for: Route.self) { route in
                switch route {
                case .chat(let id):
                    ChatView(conversationId: id, initialModel: createdChat?.conversationId == id ? createdChat : nil)
                        .toolbar(.hidden, for: .tabBar)
                case .newChat(let folder):
                    NewChatView(initialFolder: folder) { chat in
                        guard path.last == .newChat(folder: folder) else { return }
                        store.activeChat = chat
                        createdChat = chat
                        path.removeLast()
                        path.append(.chat(chat.conversationId))
                    }
                    .toolbar(.hidden, for: .tabBar)
                case .rsiProject, .rsiReview: EmptyView()
                }
            }
        }
        .tint(Theme.text)
        .onAppear {
            if path.isEmpty, let host = store.selectedHostId,
               let openChatId = UserDefaults.standard.string(forKey: "openChat.\(host)"),
               store.conversations.contains(where: { $0.id == openChatId }) {
                path = [.chat(openChatId)]
            }
        }
        // A tapped notification.
        .onChange(of: store.pendingOpen, initial: true) { _, id in
            guard let id else { return }
            store.pendingOpen = nil
            if path.last != .chat(id) { path = [.chat(id)] }
        }
        .onChange(of: path) { _, routes in
            if let createdChat, routes.last != .chat(createdChat.conversationId) { self.createdChat = nil }
            guard let host = store.selectedHostId else { return }
            if case .chat(let id) = routes.last {
                UserDefaults.standard.set(id, forKey: "openChat.\(host)")
            } else {
                UserDefaults.standard.removeObject(forKey: "openChat.\(host)")
            }
        }
        #if DEBUG
        .onChange(of: store.conversations.isEmpty, initial: true) { _, empty in
            if !empty, path.isEmpty, let id = UserDefaults.standard.string(forKey: "openChat") {
                path.append(.chat(id))
            }
            if !empty, path.isEmpty, UserDefaults.standard.bool(forKey: "openNewChat") {
                path.append(.newChat(folder: nil))
            }
        }
        #endif
        .onChange(of: store.sidebar.collapsed) { _, now in
            if collapsed == nil { collapsed = now }
        }
        .hostSheet($sheet)
        .sheet(isPresented: $addingFolder) {
            AddFolderSheet { _ in addingFolder = false }
                .presentationDetents([.large])
        }
    }

    // MARK: Sections

    private var topActions: some View {
        VStack(alignment: .leading, spacing: 0) {
            HostHeader(sheet: $sheet)
                .padding(.horizontal, 8)
                .padding(.top, 6)
                .padding(.bottom, 10)
            ActionRow(title: "New chat", icon: "circle-plus") {
                path.append(.newChat(folder: nil))
            }
            ActionRow(title: store.showArchived ? "Back to chats" : "Archived", icon: store.showArchived ? "undo-2" : "archive") {
                store.showArchived.toggle()
            }
        }
    }

    private var sectionHeader: some View {
        HStack {
            Text("Folders")
                .font(Theme.caption.weight(.medium))
                .foregroundStyle(Theme.muted)
            Spacer()
            Button {
                addingFolder = true
            } label: {
                LucideIcon("folder-plus", size: 16)
                    .foregroundStyle(Theme.muted)
                    .frame(width: 32, height: 32)
            }
            .buttonStyle(.borderless)
            .disabled(store.link.problem != nil)
            .accessibilityLabel("Add folder")
        }
        .padding(.leading, 8)
        .padding(.top, 14)
    }

    @ViewBuilder
    private func groupView(_ group: ChatGroup) -> some View {
        let isCollapsed = (collapsed ?? store.sidebar.collapsed).contains(group.dir)
        let showAll = expanded.contains(group.dir)
        GroupHeader(group: group, collapsed: isCollapsed) {
            withAnimation(.snappy(duration: 0.2)) {
                var set = collapsed ?? store.sidebar.collapsed
                if !set.insert(group.dir).inserted { set.remove(group.dir) }
                collapsed = set
            }
        } onNew: {
            path.append(.newChat(folder: group.dir))
        }
        .padding(.top, 4)
        .plainRow()
        if !isCollapsed {
            let items = showAll ? group.items : Array(group.items.prefix(Self.previewCount))
            ForEach(items) { c in
                chatRow(c)
            }
            if group.items.count > Self.previewCount {
                Button {
                    withAnimation(.snappy(duration: 0.2)) {
                        if showAll { expanded.remove(group.dir) } else { expanded.insert(group.dir) }
                    }
                } label: {
                    Text(showAll ? "Show less" : "Show \(group.items.count - Self.previewCount) more")
                        .font(Theme.label)
                        .foregroundStyle(Theme.muted)
                        .padding(.leading, 36)
                        .frame(maxWidth: .infinity, minHeight: 36, alignment: .leading)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .plainRow()
            }
            if group.items.isEmpty && !group.isPinned {
                Text("No chats")
                    .font(Theme.label)
                    .foregroundStyle(Theme.faint)
                    .padding(.leading, 36)
                    .frame(minHeight: 36)
                    .plainRow()
            }
        }
    }

    @ViewBuilder
    private var archivedList: some View {
        Text("Archived")
            .font(Theme.label)
            .foregroundStyle(Theme.muted)
            .padding(.leading, 8)
            .padding(.vertical, 8)
            .plainRow()
        ForEach(store.conversations.filter { $0.archived && $0.ownerId == nil }) { c in
            chatRow(c, subtitle: store.folderName(c.workspaceDir))
        }
        if !store.conversations.contains(where: { $0.archived && $0.ownerId == nil }) {
            listPlaceholder(empty: "No archived chats").plainRow()
        }
    }

    /// An empty list says whether it is still loading, waiting for the Mac,
    /// or really empty.
    @ViewBuilder
    private func listPlaceholder(empty: String) -> some View {
        Group {
            if store.hasLoadedList {
                Text(empty)
            } else if store.link.problem != nil {
                Text("Chats will appear when your Mac is back.")
            } else {
                HStack(spacing: 8) {
                    ProgressView().controlSize(.small)
                    Text("Loading chats…")
                }
            }
        }
        .font(Theme.label)
        .foregroundStyle(Theme.muted)
        .frame(maxWidth: .infinity)
        .padding(.vertical, 40)
    }

    private func chatRow(_ c: Conversation, subtitle: String? = nil) -> some View {
        // A Button, not a NavigationLink: a List would add a disclosure chevron.
        Button {
            path.append(.chat(c.id))
        } label: {
            ChatRow(conversation: c, running: store.running.contains(c.id), subtitle: subtitle)
        }
        .buttonStyle(RowButtonStyle())
        .accessibilityValue(c.unread ? "Unread" : "")
        .contextMenu { archiveButton(c) }
        .swipeActions(edge: .trailing, allowsFullSwipe: true) {
            archiveButton(c).tint(c.archived ? Theme.success : Theme.accent)
        }
        .plainRow()
    }

    private func archiveButton(_ c: Conversation) -> some View {
        Button(c.archived ? "Unarchive" : "Archive", systemImage: c.archived ? "tray.and.arrow.up" : "archivebox") {
            Task { try? await store.update(c.id, ["archived": .bool(!c.archived)]) }
        }
    }

}

// MARK: - Pieces

private extension View {
    /// A List row that looks like the old stacked layout: no inset, separator
    /// or highlight of its own.
    func plainRow() -> some View {
        listRowInsets(EdgeInsets(top: 0, leading: 12, bottom: 0, trailing: 12))
            .listRowSeparator(.hidden)
            .listRowBackground(Theme.background)
    }
}

/// What the header opens.
enum HostSheet: Identifiable {
    case pair, usage, settings
    var id: Self { self }
}

extension View {
    /// Goes outside the screen's List: a sheet opened from one of its rows
    /// would lay out its own lists the way that one does.
    func hostSheet(_ sheet: Binding<HostSheet?>) -> some View {
        self.sheet(item: sheet) {
            switch $0 {
            case .pair: NavigationStack { PairView() }
            case .usage: UsageView()
            case .settings: SettingsView()
            }
        }
    }
}

/// Mac name and whether the screen below is current, at the top of both tabs,
/// with the way to other Macs, usage and settings.
struct HostHeader: View {
    @Environment(RemoteStore.self) private var store
    @Binding var sheet: HostSheet?

    var body: some View {
        HStack(spacing: 10) {
            Menu {
                Section("Macs") {
                    ForEach(store.hosts) { host in
                        Button {
                            store.selectedHostId = host.sid
                        } label: {
                            if host.sid == store.selectedHostId {
                                Label(host.macName, systemImage: "checkmark")
                            } else {
                                Text(host.macName)
                            }
                        }
                    }
                }
                Button("Pair Another Mac…", systemImage: "qrcode.viewfinder") { sheet = .pair }
            } label: {
                HStack(spacing: 10) {
                    Image("Logo")
                        .resizable()
                        .frame(width: 28, height: 28)
                        .clipShape(RoundedRectangle(cornerRadius: 7, style: .continuous))
                    VStack(alignment: .leading, spacing: 1) {
                        HStack(spacing: 4) {
                            Text(store.selectedHost?.macName ?? "Mac")
                                .font(Theme.title)
                                .foregroundStyle(Theme.text)
                            LucideIcon("chevron-down", size: 14)
                                .foregroundStyle(Theme.faint)
                        }
                        .lineLimit(1)
                        Text(label)
                            .lineLimit(1)
                            .font(Theme.meta)
                            .foregroundStyle(store.link == .unpaired ? Theme.danger : Theme.muted)
                    }
                }
                .contentShape(Rectangle())
            }
            Spacer(minLength: 8)
            if store.retryingByHand {
                ProgressView().controlSize(.small)
            } else if store.link.isOffline {
                Button("Retry") { store.retryNow() }
            } else if store.link == .unpaired {
                Button("Pair") { sheet = .pair }
            }
            HStack(spacing: 0) {
                BarButton(label: "Usage", icon: "gauge") { sheet = .usage }
                BarButton(label: "Settings", icon: "settings") { sheet = .settings }
            }
            .padding(.trailing, -8)
        }
        .buttonStyle(.borderless)
        .frame(minHeight: 44)
        .animation(.easeInOut(duration: 0.25), value: store.link)
    }

    /// Steady: what's on screen and how old it is, not each step of the
    /// connection.
    private var label: String {
        switch store.link {
        case .online: return "Connected"
        case .unpaired: return "Not paired"
        case .settling: return updated ?? "Opening…"
        case .offline(let reason): return [reason.title, updated].compactMap { $0 }.joined(separator: " · ")
        }
    }

    private var updated: String? {
        guard let at = store.syncedAt else { return nil }
        let ago = at.shortAgo
        guard ago != "now" else { return "Updated just now" }
        return ago.last.map("mhd".contains) == true ? "Updated \(ago) ago" : "Updated \(ago)"
    }
}

private struct ActionRow: View {
    let title: String
    let icon: String
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 10) {
                LucideIcon(icon, size: 17)
                    .foregroundStyle(Theme.muted)
                    .frame(width: 18)
                Text(title)
                    .font(Theme.row)
                Spacer()
            }
            .foregroundStyle(Theme.text)
            .padding(.horizontal, 8)
            .frame(minHeight: 42)
            .contentShape(Rectangle())
        }
        .buttonStyle(RowButtonStyle())
    }
}

private struct GroupHeader: View {
    let group: ChatGroup
    let collapsed: Bool
    let onToggle: () -> Void
    let onNew: () -> Void

    var body: some View {
        HStack(spacing: 10) {
            Button(action: onToggle) {
                HStack(spacing: 10) {
                    if group.isPinned {
                        LucideIcon("pin", size: 16)
                            .foregroundStyle(Theme.muted)
                            .frame(width: 18, height: 18)
                    } else {
                        FolderAvatar(dir: group.dir, name: group.name, size: 18, isDefault: group.isDefault)
                    }
                    Text(group.name)
                        .font(Theme.label.weight(.medium))
                        .foregroundStyle(Theme.muted)
                        .lineLimit(1)
                    LucideIcon("chevron-right", size: 14)
                        .foregroundStyle(Theme.faint)
                        .rotationEffect(.degrees(collapsed ? 0 : 90))
                    Spacer()
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            if !group.isPinned {
                Button(action: onNew) {
                    LucideIcon("plus", size: 16)
                        .foregroundStyle(Theme.muted)
                        .frame(width: 36, height: 36)
                }
                .buttonStyle(.borderless)
            }
        }
        .padding(.leading, 8)
        .frame(minHeight: 40)
    }
}

struct ChatRow: View {
    let conversation: Conversation
    let running: Bool
    var subtitle: String?

    var body: some View {
        HStack(spacing: 10) {
            VStack(alignment: .leading, spacing: 2) {
                Text(conversation.displayTitle)
                    .font(Theme.row.weight(conversation.unread ? .medium : .regular))
                    .foregroundStyle(conversation.unread ? Theme.text : Theme.text.opacity(0.78))
                    .lineLimit(1)
                if let subtitle {
                    Text(subtitle)
                        .font(Theme.meta)
                        .foregroundStyle(Theme.muted)
                }
            }
            Spacer(minLength: 8)
            // One mark at a time, where the desktop's row has it.
            if running {
                ProgressView().controlSize(.mini).tint(Theme.muted)
            } else if conversation.unread {
                Circle().fill(Theme.accent).frame(width: 7, height: 7)
                    .background(Circle().fill(Theme.accent.opacity(0.18)).padding(-3))
                    .padding(.trailing, 3)
            } else {
                Text(conversation.updatedAt.shortAgo)
                    .font(Theme.caption.monospacedDigit())
                    .foregroundStyle(Theme.faint)
            }
        }
        // Under the folder's name.
        .padding(.leading, 36)
        .padding(.trailing, 10)
        .frame(minHeight: 42)
        .contentShape(Rectangle())
    }
}

/// Rows highlight in a rounded rect while pressed, like the Mac list, and
/// settle back with a little give.
struct RowButtonStyle: ButtonStyle {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .background(
                RoundedRectangle(cornerRadius: 8, style: .continuous)
                    .fill(configuration.isPressed ? Theme.surface : .clear)
            )
            .scaleEffect(configuration.isPressed && !reduceMotion ? 0.98 : 1)
            .animation(reduceMotion ? nil : Theme.spring, value: configuration.isPressed)
    }
}

private struct BarButton: View {
    let label: String
    let icon: String
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            LucideIcon(icon, size: 20)
                .foregroundStyle(Theme.muted)
                .frame(width: 44, height: 44)
        }
        .accessibilityLabel(label)
    }
}

extension Date {
    /// "now", "5m", "3h", "2d", then a short date.
    var shortAgo: String {
        let s = max(0, -timeIntervalSinceNow)
        if s < 60 { return "now" }
        if s < 3600 { return "\(Int(s / 60))m" }
        if s < 86400 { return "\(Int(s / 3600))h" }
        if s < 86400 * 7 { return "\(Int(s / 86400))d" }
        return formatted(.dateTime.month(.abbreviated).day())
    }
}
