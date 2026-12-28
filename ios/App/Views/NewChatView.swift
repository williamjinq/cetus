import CetusRemoteKit
import SwiftUI

/// Start a chat: pick the folder, Mac and runtime, then type the first
/// message. The chat is created on the Mac only when that message is sent.
struct NewChatView: View {
    @Environment(RemoteStore.self) private var store
    var initialFolder: String?
    let onCreated: (ChatModel) -> Void

    @AppStorage("lastRuntime") private var runtime: String = Runtime.claudeCode.rawValue
    @AppStorage("lastFolder") private var lastFolder: String = ""
    @State private var folder: String?
    /// Restored from, and saved back to, the `chat:new` draft.
    @State private var text = DraftStore.text(DraftStore.key(for: nil))
    @State private var images: [OutgoingImage] = DraftStore.images(DraftStore.key(for: nil))
    @State private var pending: ChatMessage?
    private var busy: Bool { pending != nil }
    /// Sent before the Mac was reachable. Until it is, the message can still
    /// be edited, and leaving the screen keeps it as the draft.
    @State private var waiting: Task<Void, Never>?
    @State private var error: String?
    @State private var startedAt = Date()
    @State private var pickingFolder = false
    /// This runtime's remembered model and effort.
    @State private var tuningChoice = TuningChoice()

    /// The runtime's catalog once the Mac has answered, nil when it has
    /// nothing to pick.
    private var tuning: RuntimeTuning? {
        store.tunings[runtime].flatMap { $0.isEmpty ? nil : $0 }
    }

    private func pickTuning(_ choice: TuningChoice) {
        tuningChoice = choice
        choice.save(runtime)
    }

    private var chosenFolder: String {
        folder ?? initialFolder ?? (store.folders.contains(lastFolder) ? lastFolder : store.sidebar.defaultDir)
    }

    var body: some View {
        Group {
            if let pending {
                ScrollView {
                    VStack(alignment: .leading, spacing: 16) {
                        UserBubble(message: pending)
                        if let note = store.link.pendingNote, waiting != nil {
                            HStack(spacing: 12) {
                                Label(note, systemImage: "clock").foregroundStyle(Theme.muted)
                                Button("Edit", action: stopWaiting)
                                    .fontWeight(.medium)
                                    .foregroundStyle(Theme.text)
                            }
                            .font(.caption)
                            .frame(maxWidth: .infinity, alignment: .trailing)
                        } else {
                            WorkingIndicator(startedAt: startedAt)
                        }
                    }
                    .padding(.horizontal, 16)
                    .padding(.vertical, 12)
                }
            } else {
                setupFields
            }
        }
        .background(Theme.background)
        .tapDismissesKeyboard()
        .swipeDownDismissesKeyboard()
        .safeAreaInset(edge: .bottom, spacing: 0) {
            ComposerBar(text: busy ? .constant("") : $text, images: busy ? .constant([]) : $images, placeholder: "What should it do?", busy: busy, onSend: start) {
                RuntimeMenu(selected: runtime) { r in
                    runtime = r.rawValue
                } label: {
                    RuntimeChip(backend: runtime)
                }
                if let tuning, case let choice = tuningChoice.valid(in: tuning),
                   let summary = tuning.summary(model: choice.model, effort: choice.effort)
                {
                    TuningMenu(tuning: tuning, model: choice.model, effort: choice.effort, onPick: pickTuning) {
                        TuningChip(text: summary)
                    }
                }
            }
            .composerDock()
            .disabled(busy)
        }
        .onDisappear(perform: stopWaiting)
        .onChange(of: runtime, initial: true) {
            // The remembered runtime may be one that's gone.
            if Runtime(rawValue: runtime) == nil { runtime = Runtime.claudeCode.rawValue }
            tuningChoice = .load(runtime)
        }
        .onChange(of: text) {
            let key = DraftStore.key(for: nil)
            // An edit from the Mac is already saved; don't send it back.
            guard text != DraftStore.text(key) else { return }
            DraftStore.setText(text, for: key)
            store.scheduleDraftPush(key)
        }
        .onChange(of: store.remoteDraft) { _, remote in
            if let remote, remote.key == DraftStore.key(for: nil) { text = remote.text }
        }
        .task(id: store.state == .connected) {
            if let pulled = await store.pullDraft(DraftStore.key(for: nil)) { text = pulled }
        }
        .onChange(of: images.map(\.id)) { DraftStore.setImages(images, for: DraftStore.key(for: nil)) }
        .task(id: "\(runtime) \(store.state == .connected)") { await store.loadTuning(runtime) }
        .navigationTitle("New chat")
        .navigationBarTitleDisplayMode(.inline)
        .toolbarBackground(Theme.background, for: .navigationBar)
        .sheet(isPresented: $pickingFolder) {
            FolderPickerSheet(selected: chosenFolder) { dir in
                folder = dir
                pickingFolder = false
            }
            .presentationDetents([.medium, .large])
        }
    }

    private var setupFields: some View {
        VStack(spacing: 10) {
            Spacer()
            Button {
                pickingFolder = true
            } label: {
                FieldCard(label: "Folder") {
                    HStack(spacing: 8) {
                        FolderAvatar(dir: chosenFolder, name: store.folderName(chosenFolder), size: 20, isDefault: store.isDefaultFolder(chosenFolder))
                        Text(store.folderName(chosenFolder)).lineLimit(1)
                    }
                }
            }
            .buttonStyle(.plain)
            Menu {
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
            } label: {
                FieldCard(label: "Mac") {
                    HStack(spacing: 8) {
                        Circle()
                            .fill(store.link == .online ? Theme.success : Theme.faint)
                            .frame(width: 8, height: 8)
                        Text(store.selectedHost?.macName ?? "Mac").lineLimit(1)
                    }
                }
            }
            .buttonStyle(.plain)
            RuntimeMenu(selected: runtime) { r in
                runtime = r.rawValue
            } label: {
                FieldCard(label: "Runtime") {
                    HStack(spacing: 8) {
                        RuntimeIcon(id: runtime, size: 20)
                        Text(Runtime.label(for: runtime))
                    }
                }
            }
            .buttonStyle(.plain)
            if let tuning {
                let choice = tuningChoice.valid(in: tuning)
                TuningMenu(tuning: tuning, model: choice.model, effort: choice.effort, onPick: pickTuning) {
                    FieldCard(label: "Model") {
                        Text(tuning.summary(model: choice.model, effort: choice.effort) ?? "Default").lineLimit(1)
                    }
                }
                .buttonStyle(.plain)
            }
            if let error {
                Text(error)
                    .font(.footnote)
                    .foregroundStyle(.red)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.horizontal, 4)
            }
        }
        .padding(.horizontal, 16)
        .padding(.bottom, 16)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    private func stopWaiting() {
        guard let waiting else { return }
        waiting.cancel()
        self.waiting = nil
        pending = nil
    }

    private func start() {
        guard !busy else { return }
        let message = text.trimmingCharacters(in: .whitespacesAndNewlines)
        let photos = images
        let dir = chosenFolder
        let picked = tuning.map(tuningChoice.valid(in:)) ?? TuningChoice()
        var preview = ChatTimeline()
        preview.appendUser(message, images: photos.map(\.jpeg))
        pending = preview.messages.last
        UIApplication.shared.dismissKeyboard()
        error = nil
        startedAt = Date()
        let host = store.selectedHostId
        waiting = Task {
            while store.state != .connected {
                try? await Task.sleep(for: .milliseconds(150))
                if Task.isCancelled { return }
            }
            // The folder and runtime were picked for this Mac.
            guard host == store.selectedHostId else { return stopWaiting() }
            // From here on it goes through even if the screen closes.
            waiting = nil
            startedAt = Date()
            await create(message, photos: photos, in: dir, tuning: picked)
        }
    }

    private func create(_ message: String, photos: [OutgoingImage], in dir: String, tuning picked: TuningChoice) async {
        do {
            let c = try await store.createConversation(
                runtime: Runtime(rawValue: runtime) ?? .claudeCode,
                workspaceDir: dir.isEmpty ? nil : dir,
                tuning: picked)
            let chat = ChatModel(conversationId: c.id, store: store)
            chat.sendFirst(message, photos: photos, store: store)
            DraftStore.clear(DraftStore.key(for: nil))
            store.scheduleDraftPush(DraftStore.key(for: nil))
            lastFolder = dir
            onCreated(chat)
        } catch {
            pending = nil
            self.error = error.localizedDescription
        }
    }
}

/// Folder list with search, plus "Add folder" at the bottom.
struct FolderPickerSheet: View {
    @Environment(RemoteStore.self) private var store
    let selected: String
    let onPick: (String) -> Void
    @State private var query = ""
    @State private var adding = false

    private var matches: [String] {
        let q = query.trimmingCharacters(in: .whitespaces).lowercased()
        return store.folders.filter { q.isEmpty || $0.lowercased().contains(q) || store.folderName($0).lowercased().contains(q) }
    }

    var body: some View {
        NavigationStack {
            List {
                ForEach(matches, id: \.self) { dir in
                    Button {
                        onPick(dir)
                    } label: {
                        HStack(spacing: 10) {
                            FolderAvatar(dir: dir, name: store.folderName(dir), size: 22, isDefault: store.isDefaultFolder(dir))
                            Text(store.folderName(dir))
                                .foregroundStyle(Theme.text)
                            Text(dir.tildePath)
                                .font(.footnote)
                                .foregroundStyle(Theme.muted)
                                .lineLimit(1)
                                .truncationMode(.head)
                            Spacer(minLength: 4)
                            if dir == selected {
                                Image(systemName: "checkmark")
                                    .font(.footnote.weight(.semibold))
                                    .foregroundStyle(Theme.text)
                            }
                        }
                    }
                    .listRowBackground(Theme.background)
                }
            }
            .listStyle(.plain)
            .scrollDismissesKeyboard(.immediately)
            .scrollContentBackground(.hidden)
            .background(Theme.background)
            .searchable(text: $query, placement: .navigationBarDrawer(displayMode: .always), prompt: "Search folders")
            .navigationTitle("Folder")
            .navigationBarTitleDisplayMode(.inline)
            .safeAreaInset(edge: .bottom, spacing: 0) {
                Button {
                    adding = true
                } label: {
                    Label("Add folder", systemImage: "folder.badge.plus")
                        .foregroundStyle(Theme.text)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(.horizontal, 20)
                        .frame(height: 52)
                }
                .background(Theme.background)
                .overlay(alignment: .top) { Rectangle().fill(Theme.border).frame(height: 0.5) }
            }
            .sheet(isPresented: $adding) {
                AddFolderSheet { dir in
                    adding = false
                    if let dir { onPick(dir) }
                }
                .presentationDetents([.large])
            }
        }
    }
}

/// Add a folder from the Mac to the sidebar: find an existing one, or
/// create a new one. Mirrors "Add folder" on the desktop.
struct AddFolderSheet: View {
    @Environment(RemoteStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    /// Called with the added folder, or nil when cancelled.
    let onDone: (String?) -> Void

    @State private var query = ""
    @State private var hits: [DirHit] = []
    @State private var searching = false
    @State private var error: String?
    @State private var creatingIn: DirHit?
    @State private var newName = ""

    var body: some View {
        NavigationStack {
            List {
                Section {
                    ForEach(hits) { hit in
                        HStack(spacing: 12) {
                            Image(systemName: "folder")
                                .foregroundStyle(Theme.muted)
                                .frame(width: 22)
                            VStack(alignment: .leading, spacing: 2) {
                                Text(hit.display)
                                    .foregroundStyle(Theme.text)
                                    .lineLimit(1)
                                    .truncationMode(.head)
                                Text(hit.path)
                                    .font(.caption)
                                    .foregroundStyle(Theme.muted)
                                    .lineLimit(1)
                                    .truncationMode(.head)
                            }
                            Spacer(minLength: 4)
                            if store.folders.contains(hit.path) {
                                Text("Added")
                                    .font(.caption)
                                    .foregroundStyle(Theme.faint)
                            }
                        }
                        .contentShape(Rectangle())
                        .onTapGesture { add(hit.path) }
                        .swipeActions {
                            Button("New folder here", systemImage: "folder.badge.plus") {
                                newName = ""
                                creatingIn = hit
                            }
                            .tint(Theme.accent)
                        }
                        .contextMenu {
                            Button("Add", systemImage: "plus") { add(hit.path) }
                            Button("New folder inside…", systemImage: "folder.badge.plus") {
                                newName = ""
                                creatingIn = hit
                            }
                            Button("Browse", systemImage: "arrow.turn.down.right") { query = hit.display + "/" }
                        }
                        .listRowBackground(Theme.background)
                    }
                } footer: {
                    Text(hits.isEmpty && !searching
                        ? "No folders found."
                        : "Type a name, or a path like ~/Developer/. Long-press a folder to create a new one inside it.")
                        .font(.footnote)
                        .foregroundStyle(Theme.muted)
                }
                if let error {
                    Text(error)
                        .font(.footnote)
                        .foregroundStyle(.red)
                        .listRowBackground(Theme.background)
                }
            }
            .listStyle(.plain)
            .scrollDismissesKeyboard(.immediately)
            .scrollContentBackground(.hidden)
            .background(Theme.background)
            .searchable(text: $query, placement: .navigationBarDrawer(displayMode: .always), prompt: "Search folders or enter a path")
            .textInputAutocapitalization(.never)
            .autocorrectionDisabled()
            .navigationTitle("Add folder")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { onDone(nil); dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    if searching { ProgressView().controlSize(.small) }
                }
            }
            .task(id: query) {
                // Debounce keystrokes; the first load runs at once.
                if !query.isEmpty { try? await Task.sleep(for: .milliseconds(180)) }
                guard !Task.isCancelled else { return }
                searching = true
                defer { searching = false }
                do {
                    hits = try await store.searchDirs(query)
                    error = nil
                } catch {
                    self.error = error.localizedDescription
                }
            }
            .alert("New folder in \(creatingIn?.display ?? "")", isPresented: Binding(
                get: { creatingIn != nil }, set: { if !$0 { creatingIn = nil } }
            )) {
                TextField("Name", text: $newName)
                    .textInputAutocapitalization(.never)
                Button("Cancel", role: .cancel) {}
                Button("Create") {
                    guard let parent = creatingIn?.path else { return }
                    let name = newName
                    Task {
                        do {
                            let path = try await store.makeFolder(in: parent, named: name)
                            add(path)
                        } catch {
                            self.error = error.localizedDescription
                        }
                    }
                }
            }
        }
    }

    private func add(_ dir: String) {
        Task {
            do {
                try await store.addFolder(dir)
                UINotificationFeedbackGenerator().notificationOccurred(.success)
                onDone(dir)
                dismiss()
            } catch {
                self.error = error.localizedDescription
            }
        }
    }
}

extension String {
    /// `/Users/me/x` → `~/x` (best effort; the Mac's home is usually /Users/<name>).
    var tildePath: String {
        let parts = split(separator: "/", omittingEmptySubsequences: false)
        if parts.count >= 3, parts[1] == "Users" {
            return "~/" + parts.dropFirst(3).joined(separator: "/")
        }
        return self
    }
}
