import CetusRemoteKit
import PhotosUI
import SwiftUI

struct ChatView: View {
    @Environment(RemoteStore.self) private var store
    let conversationId: String
    var initialModel: ChatModel? = nil
    @State private var model: ChatModel?

    var body: some View {
        Group {
            if let model = model ?? initialModel ?? store.recentChat(conversationId) {
                ChatContent(model: model)
            } else {
                Theme.background.ignoresSafeArea()
            }
        }
        .task(id: conversationId) {
            let recent = store.recentChat(conversationId)
            let m = initialModel ?? recent ?? ChatModel(conversationId: conversationId, store: store)
            model = m
            store.activeChat = m
            store.remember(m)
            store.markRead(conversationId)
            if initialModel != nil { return }
            if recent != nil { m.resume() }
            await m.showCached()
            await m.load()
        }
        .onDisappear {
            if store.activeChat?.conversationId == conversationId { store.activeChat = nil }
        }
        .onChange(of: store.remoteDraft) { _, remote in model?.remoteDraftChanged(remote) }
    }
}

private struct ChatContent: View {
    @Environment(\.dismiss) private var dismiss
    @Environment(RemoteStore.self) private var store
    @Bindable var model: ChatModel
    @State private var renaming = false
    @State private var newTitle = ""
    @State private var disclosure = Disclosure()
    @State private var feed = FeedFollow()
    @State private var jumps = 0
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    private static let bottomId = "bottom"

    var body: some View {
        ScrollViewReader { proxy in
            GeometryReader { viewport in
                ScrollView {
                    // Not lazy: a lazy stack only guesses the height of rows it
                    // hasn't drawn, so jumps land short and scrolling back
                    // stutters as the real heights come in. The Mac sends a
                    // bounded tail, and settled rows don't redraw.
                    VStack(alignment: .leading, spacing: 24) {
                        if model.timeline.truncated {
                            Text("Showing recent messages. Earlier ones are on your Mac.")
                                .font(.caption)
                                .foregroundStyle(.tertiary)
                                .frame(maxWidth: .infinity)
                        }
                        let items = model.timeline.items(running: model.running)
                        let pending = model.pending
                        ForEach(items) { item in row(item) }
                        ForEach(pending) { item in
                            PendingBubble(
                                item: item,
                                link: store.link,
                                onResend: { model.resend(item) },
                                onEdit: { model.editPending(item) },
                                onDelete: { model.discard(item) }
                            )
                        }
                        // From the moment of the send, as on the desktop; an
                        // open turn carries the line itself.
                        if !(items.last?.isActiveTurn ?? false) {
                            if let next = pending.first(where: { !$0.isFailed }) {
                                // Not with the Mac yet, but nothing is wrong either.
                                if store.link.pendingNote == nil {
                                    WorkingIndicator(startedAt: next.createdAt, sending: true)
                                }
                            } else if model.sending || (model.loaded && model.running) {
                                WorkingIndicator(startedAt: model.turnStartedAt)
                            }
                        }
                        if let error = model.error {
                            MessageErrorRow(
                                message: error,
                                retrying: model.retrying,
                                onRetry: { Task { await model.retry() } },
                                onDismiss: { model.error = nil }
                            )
                        }
                        if items.isEmpty, pending.isEmpty, model.error == nil, !model.running, !model.sending {
                            emptyTranscript(height: viewport.size.height)
                        }
                        FeedEnd(feed: feed).id(Self.bottomId)
                    }
                    // At least a screen tall, from the top: a short chat reads
                    // down from under the title instead of sitting on the
                    // composer, and only sticks to the bottom once it fills
                    // the screen.
                    .frame(maxWidth: .infinity, minHeight: max(0, viewport.size.height - 12), alignment: .topLeading)
                    .padding(.horizontal, 16)
                    .padding(.top, 12)
                    .background(FeedScrollGrabber(feed: feed))
                }
                .tracksFeed(feed)
                // Past every safe area, the keyboard's included: otherwise the
                // black window shows behind the keyboard's rounded top corners
                // and under the dock while the keyboard slides.
                .background(Theme.background.ignoresSafeArea())
                .scrollDismissesKeyboard(.interactively)
                .tapDismissesKeyboard()
                .onAppear {
                    feed.scrollToEnd = { animation in
                        withAnimation(animation) { proxy.scrollTo(Self.bottomId, anchor: .bottom) }
                    }
                }
                // Sending always brings the reader down, and the reply
                // follows. No screen-tall spacer under it: a short reply
                // shouldn't leave room to scroll into nothing.
                .onChange(of: model.sentTurn) { feed.jump(reduceMotion ? nil : .smooth(duration: 0.3)) }
                // Open at the latest message, whether the cached copy or the
                // Mac's answer drew first.
                .onChange(of: model.loaded) { _, loaded in
                    if loaded, feed.following { feed.jump(nil) }
                }
            }
            // On the transcript's own frame, which ends at the dock's top
            // edge: the button floats just above the composer, never under
            // it, and stays inside its parent's bounds so taps land.
            .overlay(alignment: .bottom) {
                if feed.showsJump {
                    Button {
                        jumps += 1
                        feed.jump()
                    } label: {
                        Image(systemName: "arrow.down")
                            .font(.system(size: 15, weight: .semibold))
                            .foregroundStyle(Theme.text)
                            .frame(width: 40, height: 40)
                            .floatingCircle()
                            .overlay(alignment: .topTrailing) {
                                if feed.hasNews {
                                    Circle().fill(Theme.accent).frame(width: 10, height: 10)
                                        .transition(.scale.combined(with: .opacity))
                                }
                            }
                            .contentShape(Circle())
                    }
                    .buttonStyle(PressScaleStyle())
                    .accessibilityLabel("Jump to latest")
                    .accessibilityValue(feed.hasNews ? "New messages" : "")
                    .padding(.bottom, 12)
                    .transition(.opacity.combined(with: .scale(scale: 0.6)))
                }
            }
            .animation(reduceMotion ? nil : Theme.spring, value: feed.showsJump)
            .animation(reduceMotion ? nil : Theme.spring, value: feed.hasNews)
            .sensoryFeedback(.impact(weight: .light), trigger: jumps)
            // What happens without a tap: news below while reading back, a
            // reply done, a run that failed or waits for an answer.
            .sensoryFeedback(.impact(weight: .light), trigger: feed.hasNews) { _, news in news }
            .sensoryFeedback(.success, trigger: model.finishedTurns)
            .sensoryFeedback(.error, trigger: model.error) { _, error in error != nil }
            .sensoryFeedback(.warning, trigger: model.timeline.controls.first?.requestKey) { _, key in key != nil }
            .safeAreaInset(edge: .bottom, spacing: 0) {
                VStack(spacing: 8) {
                    // Pinned over the composer, not in the transcript: the
                    // follow-ups are part of what's about to be sent.
                    if !model.queued.isEmpty {
                        QueuedMessagesView(
                            items: model.queued,
                            onSteer: model.steer,
                            onEdit: model.editQueued,
                            onRemove: model.removeQueued
                        )
                        .transition(.move(edge: .bottom).combined(with: .opacity))
                    }
                    if let control = model.timeline.controls.first {
                        ControlCard(control: control) { allow, answers in
                            await model.respond(control, allow: allow, answers: answers)
                        }
                        .id(control.requestKey)
                    }
                    if let reason = model.timeline.compacting {
                        CompactionBar(reason: reason)
                    }
                    ComposerBar(
                        text: $model.draft,
                        images: $model.images,
                        placeholder: model.running ? "Queue a follow-up" : "Message",
                        running: model.running,
                        canStop: store.state == .connected,
                        onSend: model.send,
                        onStop: { Task { await model.abort() } }
                    ) {
                        RuntimeMenu(selected: model.conversation?.backend ?? "pi") { r in
                            Task { try? await store.update(model.conversationId, ["backend": .string(r.rawValue)]) }
                        } label: {
                            RuntimeChip(backend: model.conversation?.backend ?? "pi")
                        }
                        if let c = model.conversation, let tuning = store.tunings[c.backend], !tuning.isEmpty,
                           let summary = tuning.summary(model: c.model, effort: c.effort)
                        {
                            TuningMenu(tuning: tuning, model: c.model, effort: c.effort) { choice in
                                choice.save(c.backend)
                                Task {
                                    do {
                                        try await store.update(c.id, store.tuningParams(choice, backend: c.backend))
                                    } catch {
                                        model.problem = .init(title: "Couldn’t Switch Model", message: error.localizedDescription)
                                    }
                                }
                            } label: {
                                TuningChip(text: summary)
                            }
                            // A new model restarts the runtime's process, which
                            // would cut a run short.
                            .disabled(model.running)
                        }
                    }
                }
                .animation(reduceMotion ? nil : Theme.spring, value: model.queued.map(\.id))
                .composerDock()
            }
        }
        .task(id: "\(model.conversation?.backend ?? "") \(store.state == .connected)") {
            if let backend = model.conversation?.backend { await store.loadTuning(backend) }
        }
        .navigationBarTitleDisplayMode(.inline)
        .toolbarBackground(Theme.background, for: .navigationBar)
        .toolbar {
            ToolbarItem(placement: .principal) {
                VStack(spacing: 1) {
                    Text(model.conversation?.displayTitle ?? "Chat")
                        .font(.headline)
                        .foregroundStyle(Theme.text)
                        .lineLimit(1)
                    if let c = model.conversation {
                        HStack(spacing: 4) {
                            Text(store.folderName(c.workspaceDir))
                            Text("·")
                            Image(systemName: "laptopcomputer").font(.system(size: 9))
                            // Changes only when there is something to know:
                            // reconnecting and refreshing go unmentioned.
                            Text(store.link.problem ?? store.selectedHost?.macName ?? "Mac")
                        }
                        .animation(.easeInOut(duration: 0.25), value: store.link)
                        .font(Theme.meta)
                        .foregroundStyle(Theme.muted)
                        .lineLimit(1)
                    }
                }
            }
            ToolbarItem(placement: .topBarTrailing) {
                Menu {
                    Button("Rename", systemImage: "pencil") {
                        newTitle = model.conversation?.title ?? ""
                        renaming = true
                    }
                    RuntimeMenu(selected: model.conversation?.backend ?? "pi") { r in
                        Task { try? await store.update(model.conversationId, ["backend": .string(r.rawValue)]) }
                    } label: {
                        Label("Switch Runtime", systemImage: "arrow.left.arrow.right")
                    }
                    Button("Fork Chat", systemImage: "arrow.triangle.branch") {
                        Task { await model.fork() }
                    }
                    .disabled(!model.canFork || model.running)
                    if let c = model.conversation {
                        Button(c.archived ? "Unarchive" : "Archive", systemImage: "archivebox") {
                            let archiving = !c.archived
                            Task {
                                guard (try? await store.update(c.id, ["archived": .bool(archiving)])) != nil else { return }
                                // An archived chat leaves the list; go back to it.
                                if archiving { dismiss() }
                            }
                        }
                    }
                    if model.running {
                        Button("Stop", systemImage: "stop.circle", role: .destructive) {
                            Task { await model.abort() }
                        }
                    }
                } label: {
                    Image(systemName: "ellipsis")
                        .foregroundStyle(Theme.text)
                        .frame(width: 32, height: 32)
                }
            }
        }
        .alert("Rename Chat", isPresented: $renaming) {
            TextField("Title", text: $newTitle)
            Button("Cancel", role: .cancel) {}
            Button("Save") {
                Task { try? await store.update(model.conversationId, ["title": .string(newTitle)]) }
            }
        }
        .alert(
            model.problem?.title ?? "",
            isPresented: Binding(get: { model.problem != nil }, set: { if !$0 { model.problem = nil } })
        ) {
            Button("OK", role: .cancel) {}
        } message: {
            Text(model.problem?.message ?? "")
        }
        #if DEBUG
        // `-demoExpand YES` (with `-demoSnapshot`): open every activity group.
        .task(id: model.loaded) {
            guard UserDefaults.standard.bool(forKey: "demoExpand") else { return }
            for case .assistant(let turn) in model.timeline.items(running: model.running) {
                for case .activity(let key, let steps, _) in turn.segments {
                    disclosure.open.insert(key)
                    // `-demoExpandSteps YES`: open the tool rows too.
                    guard UserDefaults.standard.bool(forKey: "demoExpandSteps") else { continue }
                    for case .tool(_, let callId, _, _, _) in steps { disclosure.open.insert("st\(callId)") }
                }
            }
        }
        #endif
    }
    /// Nothing to show yet: say which nothing it is. Loading (or reaching
    /// the Mac) draws the skeleton; a chat that really has no messages says
    /// so; offline with nothing cached says when history will come.
    @ViewBuilder
    private func emptyTranscript(height: CGFloat) -> some View {
        if model.loaded && !model.stale {
            VStack(spacing: 8) {
                Image(systemName: "bubble.left.and.text.bubble.right")
                    .font(.system(size: 28, weight: .light))
                    .foregroundStyle(Theme.faint)
                Text("No messages yet")
                    .font(.headline)
                    .foregroundStyle(Theme.text)
                Text("Send a message to get started.")
                    .font(.subheadline)
                    .foregroundStyle(Theme.muted)
            }
            .frame(maxWidth: .infinity, minHeight: max(0, height * 0.6))
            .accessibilityElement(children: .combine)
        } else if let problem = store.link.problem {
            VStack(spacing: 8) {
                Text(problem)
                    .font(.headline)
                    .foregroundStyle(Theme.text)
                Text("Messages show up here once it’s back.")
                    .font(.subheadline)
                    .foregroundStyle(Theme.muted)
            }
            .frame(maxWidth: .infinity, minHeight: max(0, height * 0.6))
            .accessibilityElement(children: .combine)
        } else {
            TranscriptSkeleton()
        }
    }

    @ViewBuilder
    private func row(_ item: TimelineItem) -> some View {
        switch item {
        case .user(let message):
            UserBubble(
                message: message,
                canFork: model.canFork && !model.running && message.historyIndex != nil,
                onFork: { Task { await model.fork(at: message.historyIndex) } }
            )
            .equatable()
        case .assistant(let turn):
            AssistantTurnView(
                turn: turn,
                startedAt: model.turnStartedAt,
                disclosure: disclosure,
                canFork: model.canFork && !turn.active && turn.historyIndex != nil,
                onFork: { Task { await model.fork(at: turn.historyIndex) } }
            )
            .equatable()
        }
    }
}

/// Which activity groups and steps are open. An object rather than a binding,
/// so a settled row can skip redrawing and still react to its own toggle.
@MainActor
@Observable
final class Disclosure {
    var open: Set<String> = []
}

/// A message the Mac hasn't taken yet: in place like any other, with a word
/// on when it goes out once that isn't obvious.
private struct PendingBubble: View {
    let item: OutgoingMessage
    let link: LinkStatus
    let onResend: () -> Void
    let onEdit: () -> Void
    let onDelete: () -> Void

    private var failure: String? {
        if case .failed(let why) = item.status { return why }
        return nil
    }

    private var message: ChatMessage {
        var preview = ChatTimeline()
        preview.appendUser(item.text, images: item.images.map(\.jpeg))
        return preview.messages[0]
    }

    var body: some View {
        VStack(alignment: .trailing, spacing: 6) {
            UserBubble(message: message, onEdit: onEdit, onDelete: onDelete)
            if let failure {
                VStack(alignment: .trailing, spacing: 6) {
                    Text("Not sent. \(failure)")
                        .font(.caption)
                        .foregroundStyle(Theme.danger)
                        .multilineTextAlignment(.trailing)
                    HStack(spacing: 16) {
                        Button("Edit", action: onEdit).foregroundStyle(Theme.muted)
                        Button("Try Again", action: onResend).foregroundStyle(Theme.text)
                    }
                    .font(.system(size: 13, weight: .medium))
                    .buttonStyle(.borderless)
                }
                .padding(.leading, 48)
            } else if let note = link.pendingNote {
                Label(note, systemImage: "clock")
                    .font(.caption)
                    .foregroundStyle(Theme.muted)
                    .transition(.opacity)
            }
        }
        .frame(maxWidth: .infinity, alignment: .trailing)
        .animation(.easeInOut(duration: 0.25), value: link)
    }
}

private extension TimelineItem {
    var isActiveTurn: Bool {
        if case .assistant(let turn) = self { return turn.active }
        return false
    }
}

// MARK: - Messages

/// Stands in for the transcript while the history loads: the shape of a
/// question and a reply, breathing gently, instead of a spinner.
private struct TranscriptSkeleton: View {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var dim = false
    /// Most opens draw from the cache within a few frames; don't flash.
    @State private var visible = false

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            HStack {
                Spacer(minLength: 48)
                RoundedRectangle(cornerRadius: 16, style: .continuous)
                    .fill(Theme.prompt)
                    .frame(width: 180, height: 40)
            }
            VStack(alignment: .leading, spacing: 10) {
                bar(width: 72, height: 10)
                bar(fraction: 1)
                bar(fraction: 0.92)
                bar(fraction: 0.64)
            }
        }
        .opacity(dim ? 0.45 : 1)
        .onAppear {
            guard !reduceMotion else { return }
            withAnimation(.easeInOut(duration: 0.9).repeatForever(autoreverses: true)) { dim = true }
        }
        .opacity(visible ? 1 : 0)
        .task {
            try? await Task.sleep(for: .milliseconds(300))
            withAnimation(.easeOut(duration: 0.25)) { visible = true }
        }
        .transition(.opacity)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Loading messages")
    }

    private func bar(width: CGFloat, height: CGFloat = 12) -> some View {
        Capsule().fill(Theme.raised).frame(width: width, height: height)
    }

    private func bar(fraction: CGFloat) -> some View {
        GeometryReader { geo in
            Capsule().fill(Theme.raised).frame(width: geo.size.width * fraction)
        }
        .frame(height: 12)
    }
}

/// The user's message on the right, drawn as the desktop does: a quoted
/// passage above it, a long prompt folded, Cetus's own continuations as a
/// notice across the page.
struct UserBubble: View, Equatable {
    let message: ChatMessage
    var canFork = false
    var onFork: () -> Void = {}
    /// Only for a message that hasn't gone out.
    var onEdit: (() -> Void)?
    var onDelete: (() -> Void)?
    @State private var expanded = false
    @State private var selecting = false

    nonisolated static func == (a: Self, b: Self) -> Bool {
        a.message == b.message && a.canFork == b.canFork
    }

    private var source: String {
        message.blocks.compactMap { b -> String? in
            if case .text(_, let t, _) = b { return t }
            return nil
        }
        .joined(separator: "\n\n")
    }

    var body: some View {
        switch UserPrompt(source) {
        case .continuation(let label):
            HStack(spacing: 12) {
                Rectangle().fill(Theme.border).frame(height: 1)
                Label(label, systemImage: "arrow.clockwise")
                    .font(.caption)
                    .foregroundStyle(Theme.muted)
                    .fixedSize()
                Rectangle().fill(Theme.border).frame(height: 1)
            }
            .accessibilityElement(children: .combine)
        case .written(let quote, let text):
            HStack {
                Spacer(minLength: 48)
                VStack(alignment: .trailing, spacing: 6) {
                    if let quote {
                        HStack(alignment: .firstTextBaseline, spacing: 6) {
                            Image(systemName: "arrow.turn.down.right").font(.system(size: 11))
                            Text(quote.split(whereSeparator: \.isWhitespace).joined(separator: " ")).lineLimit(2)
                        }
                        .font(Theme.label)
                        .foregroundStyle(Theme.muted)
                        .padding(.horizontal, 4)
                    }
                    // Photos sit above the bubble, as in Messages.
                    ForEach(message.blocks) { block in
                        if case .image(let id, let data) = block {
                            MessageImage(id: id, data: data, maxSide: 200)
                        }
                    }
                    if !text.isEmpty { bubble(text) }
                }
            }
            .sheet(isPresented: $selecting) { SelectTextSheet(text: source) }
        }
    }

    @ViewBuilder
    private func bubble(_ text: String) -> some View {
        let folds = UserPrompt.folds(text)
        let folded = folds && !expanded
        let shape = RoundedRectangle(cornerRadius: 16, style: .continuous)
        Text(text)
            .font(Theme.content)
            .lineSpacing(Theme.contentLeading)
            .foregroundStyle(Theme.text)
            .padding(.horizontal, 14)
            .padding(.vertical, 9)
            .frame(maxHeight: folded ? 320 : nil, alignment: .top)
            .fixedSize(horizontal: false, vertical: !folded)
            .mask {
                LinearGradient(
                    stops: [.init(color: .black, location: folded ? 0.7 : 1), .init(color: folded ? .clear : .black, location: 1)],
                    startPoint: .top, endPoint: .bottom)
            }
            .background(Theme.prompt, in: shape)
            // Opaque underneath: lifted off the page it floats over other text.
            .background(Theme.background, in: shape)
            .contentShape(.contextMenuPreview, shape)
            .contextMenu {
                MessageMenu(
                    title: "Copy", text: source, date: message.createdAt,
                    onSelect: { selecting = true }, onFork: canFork ? onFork : nil)
                if let onEdit { Button("Edit", systemImage: "pencil", action: onEdit) }
                if let onDelete { Button("Delete", systemImage: "trash", role: .destructive, action: onDelete) }
            }
        if folds {
            Button(expanded ? "Show less" : "Show more") { expanded.toggle() }
                .font(.footnote)
                .foregroundStyle(Theme.muted)
                .buttonStyle(.borderless)
        }
    }
}

/// The desktop's row under a message (copy, fork, the time), as a long press.
private struct MessageMenu: View {
    let title: String
    let text: String
    let date: Date?
    let onSelect: () -> Void
    let onFork: (() -> Void)?

    private var time: String {
        guard let date else { return "" }
        return Calendar.current.isDateInToday(date)
            ? date.formatted(date: .omitted, time: .shortened)
            : date.formatted(date: .abbreviated, time: .shortened)
    }

    var body: some View {
        Section(time) {
            if !text.isEmpty {
                Button(title, systemImage: "doc.on.doc") { UIPasteboard.general.string = text }
                Button("Select Text", systemImage: "selection.pin.in.out", action: onSelect)
            }
            if let onFork { Button("Fork from Here", systemImage: "arrow.triangle.branch", action: onFork) }
        }
    }
}

/// A message's words to pick a part from. In the transcript itself a long
/// press opens the menu, and the two would fight over it.
private struct SelectTextSheet: View {
    let text: String
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            SelectableText(text: text)
                .background(Theme.background)
                .navigationTitle("Select Text")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } }
                }
        }
        .presentationDetents([.medium, .large])
    }
}

/// SwiftUI's selectable Text only copies all of itself on iOS.
private struct SelectableText: UIViewRepresentable {
    let text: String

    func makeUIView(context: Context) -> UITextView {
        let v = UITextView()
        v.isEditable = false
        v.backgroundColor = .clear
        v.font = .preferredFont(forTextStyle: .body)
        v.adjustsFontForContentSizeCategory = true
        v.textColor = UIColor(Theme.text)
        v.textContainerInset = UIEdgeInsets(top: 12, left: 12, bottom: 24, right: 12)
        v.text = text
        return v
    }

    func updateUIView(_ v: UITextView, context: Context) {}
}

/// A whole assistant turn: process steps fold into one-line summaries, the
/// answer stays open — the desktop's AssistantGroup.
///
/// Equatable, so a reply streaming in below doesn't redraw every turn above.
private struct AssistantTurnView: View, Equatable {
    let turn: AssistantTurn
    let startedAt: Date
    let disclosure: Disclosure
    let canFork: Bool
    let onFork: () -> Void
    @State private var selecting = false

    nonisolated static func == (a: Self, b: Self) -> Bool {
        a.canFork == b.canFork && a.turn == b.turn && (!a.turn.active || a.startedAt == b.startedAt)
    }

    private var expanded: Binding<Set<String>> {
        Binding(get: { disclosure.open }, set: { disclosure.open = $0 })
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            ForEach(turn.segments) { seg in
                switch seg {
                case .activity(let key, let steps, let trailing):
                    // Pure thinking at the live edge has nothing to sum up
                    // yet; the working line below says it.
                    if !(turn.active && trailing && !seg.hasTool) {
                        ActivityGroupView(
                            steps: steps,
                            turnEnded: !turn.active && trailing,
                            active: turn.active,
                            open: Binding(
                                get: { disclosure.open.contains(key) },
                                set: { if $0 { disclosure.open.insert(key) } else { disclosure.open.remove(key) } }
                            ),
                            expanded: expanded
                        )
                    }
                case .answer(let block):
                    if case .text(_, let text, _) = block {
                        MarkdownText(text: text)
                    } else {
                        StepView(block: block, active: turn.active, expanded: expanded)
                    }
                }
            }
            if turn.active {
                WorkingIndicator(startedAt: startedAt)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .contentShape(Rectangle())
        // Room around the words, and a page of their own, once they lift off.
        .background { Theme.background.padding(-10) }
        .contentShape(.contextMenuPreview, RoundedRectangle(cornerRadius: 16, style: .continuous).inset(by: -10))
        .contextMenu {
            if !turn.active, canFork || !answerText.isEmpty {
                MessageMenu(
                    title: "Copy Reply", text: answerText, date: turn.createdAt,
                    onSelect: { selecting = true }, onFork: canFork ? onFork : nil)
            }
        }
        .sheet(isPresented: $selecting) { SelectTextSheet(text: answerText) }
    }

    private var answerText: String {
        turn.segments.compactMap { seg -> String? in
            if case .answer(.text(_, let t, _)) = seg { return t }
            return nil
        }
        .joined(separator: "\n\n")
        .trimmingCharacters(in: .whitespacesAndNewlines)
    }
}

/// Light Markdown: fenced code and pipe tables as horizontally scrolling
/// boxes, `#` headings in semibold, rules, quotes and lists, everything
/// else through Foundation's inline Markdown.
struct MarkdownText: View {
    let text: String
    var color: Color = Theme.text
    /// Documents size headings by level; chat replies keep them compact.
    var headings = false
    /// Off in the transcript, where a long press opens the message's menu.
    var selectable = false

    private enum Part: Hashable {
        case prose(String)
        case code(String, language: String?)
        case table([[String]])
        case rule
    }

    /// Parsed text, shared by every row: scrolling, reopening a chat and each
    /// batch of streamed words would otherwise parse the same prose again.
    private final class Cached<T> { let value: T; init(_ v: T) { value = v } }
    private static let partCache = cache(Cached<[Part]>.self)
    private static let proseCache = cache(Cached<AttributedString>.self)

    private static func cache<T>(_: T.Type) -> NSCache<NSString, T> {
        let c = NSCache<NSString, T>()
        c.countLimit = 600
        return c
    }

    private var parts: [Part] {
        let key = text as NSString
        if let hit = Self.partCache.object(forKey: key) { return hit.value }
        let parsed = parse()
        Self.partCache.setObject(Cached(parsed), forKey: key)
        return parsed
    }

    private static func prose(_ s: String, headings: Bool) -> AttributedString {
        let key = "\(headings ? "h" : "p")\(s)" as NSString
        if let hit = proseCache.object(forKey: key) { return hit.value }
        let rendered = render(s, headings: headings)
        proseCache.setObject(Cached(rendered), forKey: key)
        return rendered
    }

    private func parse() -> [Part] {
        var out: [Part] = []
        var prose: [Substring] = []
        var code: [Substring] = []
        var table: [[String]] = []
        var inCode = false
        var language: String?
        func flushProse() {
            // Drop blank edges so spacing comes from the stack, not "\n\n".
            while let f = prose.first, f.trimmingCharacters(in: .whitespaces).isEmpty { prose.removeFirst() }
            while let l = prose.last, l.trimmingCharacters(in: .whitespaces).isEmpty { prose.removeLast() }
            if !prose.isEmpty { out.append(.prose(prose.joined(separator: "\n"))) }
            prose = []
        }
        func flushTable() {
            if !table.isEmpty { out.append(.table(table)) }
            table = []
        }
        for line in text.split(separator: "\n", omittingEmptySubsequences: false) {
            let trimmed = line.trimmingCharacters(in: .whitespaces)
            if trimmed.hasPrefix("```") {
                if inCode {
                    out.append(.code(code.joined(separator: "\n"), language: language))
                    code = []
                } else {
                    flushProse()
                    flushTable()
                    // "```ts title=…" names the language first.
                    language = trimmed.dropFirst(3).split(whereSeparator: { $0 == " " || $0 == "{" || $0 == "," })
                        .first.map { $0.lowercased() }
                }
                inCode.toggle()
            } else if inCode {
                code.append(line)
            } else if trimmed.hasPrefix("|") && trimmed.count > 1 {
                flushProse()
                // Skip the |---|:---:| separator row.
                if trimmed.allSatisfy({ "|-: ".contains($0) }) { continue }
                var cells = trimmed.split(separator: "|", omittingEmptySubsequences: false)
                    .map { $0.trimmingCharacters(in: .whitespaces) }
                if cells.first == "" { cells.removeFirst() }
                if cells.last == "" { cells.removeLast() }
                table.append(cells)
            } else if trimmed.count >= 3, trimmed.allSatisfy({ $0 == "-" || $0 == "*" || $0 == "_" }),
                      Set(trimmed).count == 1
            {
                flushProse()
                flushTable()
                out.append(.rule)
            } else {
                flushTable()
                prose.append(line)
            }
        }
        if inCode { out.append(.code(code.joined(separator: "\n"), language: language)) }
        flushTable()
        flushProse()
        return out
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            ForEach(Array(parts.enumerated()), id: \.offset) { _, part in
                switch part {
                case .prose(let s):
                    Text(Self.prose(s, headings: headings))
                        .font(Theme.content)
                        .foregroundStyle(color)
                        .lineSpacing(Theme.contentLeading)
                        .selectable(selectable)
                        .fixedSize(horizontal: false, vertical: true)
                        .frame(maxWidth: .infinity, alignment: .leading)
                case .code(let s, let language):
                    ScrollView(.horizontal, showsIndicators: false) {
                        Text(SyntaxHighlighter.attributed(s, language: language))
                            .font(Theme.code)
                            .foregroundStyle(Theme.text)
                            .selectable(selectable)
                            .fixedSize()
                            .padding(12)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(Theme.surface, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                case .table(let rows):
                    TableBox(rows: rows)
                case .rule:
                    Rectangle().fill(Theme.border).frame(height: 1).padding(.vertical, 2)
                }
            }
        }
    }

    private static func render(_ s: String, headings: Bool) -> AttributedString {
        var result = AttributedString()
        let lines = s.split(separator: "\n", omittingEmptySubsequences: false)
        for (i, raw) in lines.enumerated() {
            var line = String(raw)
            var heading = 0
            var quote = false
            if let m = line.firstMatch(of: /^(#{1,6})\s+/) {
                heading = m.1.count
                line.removeSubrange(m.range)
            } else if let m = line.firstMatch(of: /^\s*>\s?/) {
                line.removeSubrange(m.range)
                quote = true
            } else if let m = line.firstMatch(of: /^(\s*)[-*+]\s+\[( |x|X)\]\s+/) {
                line.replaceSubrange(m.range, with: "\(m.1)\(m.2 == " " ? "☐" : "☑︎") ")
            } else if let m = line.firstMatch(of: /^(\s*)[-*+]\s+/) {
                line.replaceSubrange(m.range, with: "\(m.1)•  ")
            }
            var piece = InlineMarkdown.attributed(
                line,
                options: .init(interpretedSyntax: .inlineOnlyPreservingWhitespace, failurePolicy: .returnPartiallyParsedIfPossible)
            )
            for run in piece.runs where run.inlinePresentationIntent?.contains(.code) == true {
                piece[run.range].font = .system(size: 14, design: .monospaced)
                piece[run.range].backgroundColor = Theme.surface
            }
            if heading > 0 {
                let size: CGFloat = headings ? [22, 19, 17, 16, 15, 15][heading - 1] : 16
                piece.font = .system(size: size, weight: headings && heading <= 2 ? .bold : .semibold)
            }
            if quote { piece.foregroundColor = Theme.muted }
            result += piece
            if i < lines.count - 1 { result += AttributedString("\n") }
        }
        return result
    }
}

/// A Markdown pipe table, first row as the header.
private struct TableBox: View {
    let rows: [[String]]

    private static let maxColumn: CGFloat = 240

    private static func cellText(_ cell: String) -> AttributedString {
        InlineMarkdown.attributed(cell)
    }

    /// Each column gets an explicit width (its widest single-line cell,
    /// capped). Grid inside a horizontal ScrollView sizes rows from the
    /// cells' ideal single-line height, so a `maxWidth` cap alone lets long
    /// cells wrap past their row and draw over the next one.
    private static func columnWidths(_ rows: [[String]], count: Int) -> [CGFloat] {
        (0..<count).map { c in
            var widest: CGFloat = 0
            for (r, row) in rows.enumerated() where c < row.count {
                let plain = String(cellText(row[c]).characters)
                let font = UIFont.systemFont(ofSize: 15, weight: r == 0 ? .semibold : .regular)
                let w = (plain as NSString).size(withAttributes: [.font: font]).width
                widest = max(widest, ceil(w) + 2)
            }
            return min(max(widest, 12), maxColumn)
        }
    }

    var body: some View {
        let width = rows.map(\.count).max() ?? 0
        let columns = Self.columnWidths(rows, count: width)
        ScrollView(.horizontal, showsIndicators: false) {
            Grid(alignment: .leading, horizontalSpacing: 0, verticalSpacing: 0) {
                ForEach(Array(rows.enumerated()), id: \.offset) { r, row in
                    GridRow(alignment: .top) {
                        ForEach(0..<width, id: \.self) { c in
                            let cell = c < row.count ? row[c] : ""
                            Text(Self.cellText(cell))
                                .font(.system(size: 15, weight: r == 0 ? .semibold : .regular))
                                .foregroundStyle(Theme.text)
                                .fixedSize(horizontal: false, vertical: true)
                                .frame(width: columns[c], alignment: .leading)
                                .padding(.horizontal, 10)
                                .padding(.vertical, 7)
                        }
                    }
                    .background(r == 0 ? Theme.surface : Color.clear)
                    if r < rows.count - 1 {
                        Rectangle().fill(Theme.border).frame(height: 0.5).gridCellUnsizedAxes(.horizontal)
                    }
                }
            }
            .overlay(RoundedRectangle(cornerRadius: 10, style: .continuous).strokeBorder(Theme.border, lineWidth: 1))
            .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
        }
    }
}

private extension View {
    @ViewBuilder
    func selectable(_ on: Bool) -> some View {
        if on { textSelection(.enabled) } else { textSelection(.disabled) }
    }
}

// MARK: - Queue

/// Follow-ups waiting for the run to end, stacked above the composer. Steer
/// sends one into the running turn now.
private struct QueuedMessagesView: View {
    let items: [OutgoingMessage]
    let onSteer: (OutgoingMessage) -> Void
    let onEdit: (OutgoingMessage) -> Void
    let onRemove: (OutgoingMessage) -> Void

    var body: some View {
        VStack(spacing: 0) {
            ForEach(Array(items.enumerated()), id: \.element.id) { i, item in
                if i > 0 { Divider().overlay(Theme.border) }
                row(item)
            }
        }
        .background(Theme.surface, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).strokeBorder(Theme.border, lineWidth: 0.5))
        .sensoryFeedback(.impact(weight: .light), trigger: items.count)
    }

    private func row(_ item: OutgoingMessage) -> some View {
        HStack(spacing: 6) {
            Image(systemName: "clock")
                .font(.system(size: 12))
                .foregroundStyle(Theme.faint)
                .accessibilityLabel("Queued")
            Text(item.text.isEmpty ? "\(item.images.count) image\(item.images.count == 1 ? "" : "s")" : item.text)
                .font(Theme.label)
                .foregroundStyle(Theme.text)
                .lineLimit(2)
                .frame(maxWidth: .infinity, alignment: .leading)
            if !item.images.isEmpty && !item.text.isEmpty {
                Image(systemName: "photo")
                    .font(.system(size: 12))
                    .foregroundStyle(Theme.muted)
            }
            Button {
                onSteer(item)
            } label: {
                Label("Steer", systemImage: "arrow.turn.down.right")
                    .font(.system(size: 13, weight: .medium))
                    .foregroundStyle(Theme.text)
                    .padding(.horizontal, 10)
                    .frame(height: 28)
                    .background(Theme.raised, in: Capsule())
            }
            .buttonStyle(.plain)
            Menu {
                Button("Edit", systemImage: "pencil") { onEdit(item) }
                Button("Remove", systemImage: "trash", role: .destructive) { onRemove(item) }
            } label: {
                Image(systemName: "ellipsis")
                    .font(.system(size: 14))
                    .foregroundStyle(Theme.muted)
                    .frame(width: 30, height: 30)
                    .contentShape(Rectangle())
            }
        }
        .padding(.leading, 12)
        .padding(.trailing, 4)
        .padding(.vertical, 6)
    }
}

// MARK: - Control card

/// A tool call waiting for approval, or a question the agent asked. Pinned
/// over the composer. Colours are explicit throughout: the app tint is the
/// text colour (white in dark mode), so system prominent buttons would draw
/// white labels on a white fill.
private struct ControlCard: View {
    let control: ControlRequest
    let respond: (Bool, [String: String]) async -> Void
    @State private var answers: [String: String] = [:]
    @State private var responded = false
    @FocusState private var focused: String?

    private var tone: Color { control.isQuestion ? Theme.accent : Theme.warning }

    private var title: String {
        if control.isQuestion { return "Question" }
        return control.toolName.isEmpty ? "Needs your approval" : control.toolName
    }

    private var subtitle: String {
        control.isQuestion ? "The agent is waiting for your answer" : "Wants to run on your Mac"
    }

    private var preview: String {
        control.input.argumentPreview.isEmpty ? control.input.prettyText : control.input.argumentPreview
    }

    private var questions: [ControlRequest.Question] {
        control.isQuestion ? control.questions : []
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            header
            if control.isQuestion {
                ForEach(questions, id: \.id) { q in question(q) }
            } else if !preview.isEmpty {
                ScrollView(.vertical, showsIndicators: false) {
                    Text(preview)
                        .font(.system(size: 12, design: .monospaced))
                        .foregroundStyle(Theme.text.opacity(0.85))
                        .textSelection(.enabled)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(10)
                }
                .frame(maxHeight: 120)
                .fixedSize(horizontal: false, vertical: true)
                .background(Theme.background.opacity(0.6), in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: 10, style: .continuous).strokeBorder(Theme.border, lineWidth: 1))
            }
            HStack(spacing: 8) {
                Button {
                    send(allow: false)
                } label: {
                    Text(control.isQuestion ? "Decline" : "Deny")
                        .foregroundStyle(control.isQuestion ? Theme.text : Theme.danger)
                        .cardButton(fill: Theme.raised)
                }
                Button {
                    send(allow: true)
                } label: {
                    Text(control.isQuestion ? "Submit" : "Allow")
                        .foregroundStyle(.white)
                        .cardButton(fill: Theme.accent)
                }
            }
            .buttonStyle(PressScaleStyle(scale: 0.96))
            .disabled(responded)
            .opacity(responded ? 0.5 : 1)
        }
        .padding(14)
        .background(Theme.surface, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 20, style: .continuous)
                .strokeBorder(tone.opacity(0.28), lineWidth: 1)
        )
        .shadow(color: .black.opacity(0.08), radius: 12, y: 4)
        .sensoryFeedback(.impact(weight: .light), trigger: responded)
    }

    private var header: some View {
        HStack(spacing: 10) {
            Image(systemName: control.isQuestion ? "questionmark.bubble.fill" : "hand.raised.fill")
                .font(.system(size: 13, weight: .semibold))
                .foregroundStyle(tone)
                .frame(width: 30, height: 30)
                .background(tone.opacity(0.14), in: RoundedRectangle(cornerRadius: 9, style: .continuous))
            VStack(alignment: .leading, spacing: 1) {
                Text(title)
                    .font(.system(size: 15, weight: .semibold))
                    .foregroundStyle(Theme.text)
                    .lineLimit(1)
                Text(subtitle)
                    .font(.system(size: 12))
                    .foregroundStyle(Theme.muted)
                    .lineLimit(1)
            }
            Spacer(minLength: 0)
        }
    }

    private func question(_ q: ControlRequest.Question) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            if !q.text.isEmpty {
                Text(q.text)
                    .font(.system(size: 14))
                    .foregroundStyle(Theme.text)
                    .fixedSize(horizontal: false, vertical: true)
            }
            if !q.options.isEmpty {
                VStack(spacing: 6) {
                    ForEach(q.options, id: \.self) { opt in option(opt, of: q) }
                }
            }
            // Free text, or "something else" next to the options. A picked
            // option isn't echoed here.
            TextField(q.options.isEmpty ? "Your answer" : "Or type something else", text: Binding(
                get: {
                    let value = answers[q.id] ?? ""
                    return q.options.contains(value) ? "" : value
                },
                set: { text in
                    if !text.isEmpty || !q.options.contains(answers[q.id] ?? "") { answers[q.id] = text }
                }
            ), axis: .vertical)
            .lineLimit(1...4)
            .font(.system(size: 14))
            .foregroundStyle(Theme.text)
            .tint(Theme.accent)
            .focused($focused, equals: q.id)
            .padding(.horizontal, 12)
            .padding(.vertical, 9)
            .background(Theme.background.opacity(0.6), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: 12, style: .continuous)
                    .strokeBorder(focused == q.id ? Theme.accent.opacity(0.6) : Theme.border, lineWidth: 1)
            )
        }
    }

    private func option(_ opt: String, of q: ControlRequest.Question) -> some View {
        let selected = answers[q.id] == opt
        return Button {
            answers[q.id] = selected ? "" : opt
        } label: {
            HStack(spacing: 10) {
                Text(opt)
                    .font(.system(size: 14, weight: selected ? .medium : .regular))
                    .foregroundStyle(Theme.text)
                    .multilineTextAlignment(.leading)
                    .frame(maxWidth: .infinity, alignment: .leading)
                Image(systemName: selected ? "checkmark.circle.fill" : "circle")
                    .font(.system(size: 17))
                    .foregroundStyle(selected ? Theme.accent : Theme.faint)
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 10)
            .background(
                selected ? Theme.accent.opacity(0.12) : Theme.background.opacity(0.6),
                in: RoundedRectangle(cornerRadius: 12, style: .continuous)
            )
            .overlay(
                RoundedRectangle(cornerRadius: 12, style: .continuous)
                    .strokeBorder(selected ? Theme.accent.opacity(0.55) : Theme.border, lineWidth: 1)
            )
            .contentShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
        }
        .buttonStyle(PressScaleStyle(scale: 0.98))
        .sensoryFeedback(.selection, trigger: selected)
        .animation(.snappy(duration: 0.18), value: selected)
    }

    private func send(allow: Bool) {
        guard !responded else { return }
        responded = true
        focused = nil
        // On success the card goes away; on failure it comes back to life.
        Task {
            await respond(allow, answers)
            responded = false
        }
    }
}

private extension View {
    /// The card's two equal-width actions.
    func cardButton(fill: Color) -> some View {
        font(.system(size: 15, weight: .semibold))
            .frame(maxWidth: .infinity, minHeight: 42)
            .background(fill, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
            .contentShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
    }
}

private extension View {
    /// The jump-to-latest button: glass like the composer on iOS 26.
    @ViewBuilder
    func floatingCircle() -> some View {
        if #available(iOS 26, *) {
            glassEffect(.regular.interactive(), in: Circle())
        } else {
            background(Theme.surface, in: Circle())
                .overlay(Circle().strokeBorder(Theme.borderAccent, lineWidth: 1))
                .shadow(color: .black.opacity(0.12), radius: 6, y: 2)
        }
    }
}
