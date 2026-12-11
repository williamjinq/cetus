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
            if let model = model ?? initialModel {
                ChatContent(model: model)
            } else {
                Theme.background.ignoresSafeArea()
            }
        }
        .task(id: conversationId) {
            let m = initialModel ?? ChatModel(conversationId: conversationId, store: store)
            model = m
            store.activeChat = m
            store.markRead(conversationId)
            if initialModel != nil { return }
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
    /// Open activity groups, kept here so they survive LazyVStack recycling.
    @State private var expanded: Set<String> = []
    /// The bottom of the transcript is on screen.
    @State private var atBottom = true
    @State private var jumps = 0
    /// iOS 18+: the end is within `jumpSlack` of the visible bottom.
    @State private var nearBottom = true
    /// The reader dragged the transcript since opening it or jumping back.
    @State private var userScrolled = false

    /// Only after the reader scrolled away themselves: never while a chat
    /// opens or its history settles in.
    private var showJump: Bool {
        guard model.loaded else { return false }
        if #available(iOS 18, *) { return userScrolled && !nearBottom }
        return !atBottom
    }
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    /// How far the end of the transcript may sit below the visible area
    /// before the jump button shows: a peek of scrolling isn't "away".
    private static let jumpSlack: CGFloat = 120
    private static let latestTurnId = "latest-turn"
    private static let bottomId = "bottom"

    /// From far up the lazy stack only has estimated row heights, so one
    /// scroll lands short; correct once the real rows have laid out.
    private func jumpToLatest(_ proxy: ScrollViewProxy) {
        // The marker sits inside a row the lazy stack may not have built yet;
        // its last direct child is always addressable.
        withAnimation(.snappy) { proxy.scrollTo(Self.latestTurnId, anchor: .bottom) }
        Task { @MainActor in
            for delay in [350, 250] {
                try? await Task.sleep(for: .milliseconds(delay))
                withAnimation(.snappy) { proxy.scrollTo(Self.bottomId, anchor: .bottom) }
            }
        }
    }

    /// The reader is at the end of the transcript (iOS 18+: within the jump
    /// slack of it).
    private var followsBottom: Bool {
        if #available(iOS 18, *) { return nearBottom || atBottom }
        return atBottom
    }

    /// The keyboard came up while the reader was at the end: keep the end in
    /// view by pushing the transcript up with it instead of letting the
    /// keyboard and the raised composer cover the last lines. Again once the
    /// keyboard has finished sliding in and the viewport has its final size.
    private func keepBottomAboveKeyboard(_ proxy: ScrollViewProxy) {
        withAnimation(.easeOut(duration: 0.25)) { proxy.scrollTo(Self.bottomId, anchor: .bottom) }
        Task { @MainActor in
            try? await Task.sleep(for: .milliseconds(300))
            guard KeyboardState.shared.visible else { return }
            withAnimation(.snappy) { proxy.scrollTo(Self.bottomId, anchor: .bottom) }
        }
    }

    /// After the new rows have laid out.
    private func scrollToBottomSoon(_ proxy: ScrollViewProxy) {
        proxy.scrollTo(Self.bottomId, anchor: .bottom)
        Task { @MainActor in
            try? await Task.sleep(for: .milliseconds(60))
            proxy.scrollTo(Self.bottomId, anchor: .bottom)
        }
    }

    var body: some View {
        ScrollViewReader { proxy in
            GeometryReader { viewport in
                ScrollView {
                    LazyVStack(alignment: .leading, spacing: 24) {
                        if model.timeline.truncated {
                            Text("Showing recent messages. Earlier ones are on your Mac.")
                                .font(.caption)
                                .foregroundStyle(.tertiary)
                                .frame(maxWidth: .infinity)
                        }
                        let items = model.timeline.items(running: model.running)
                        if !model.loaded, model.error == nil, !items.isEmpty, store.state == .connected {
                            Text("Loading earlier messages…")
                                .font(.caption)
                                .foregroundStyle(Theme.muted)
                                .frame(maxWidth: .infinity)
                        }
                        // The latest turn sits in one addressable stack so a
                        // jump from far up can land on it before its rows exist.
                        let split = items.lastIndex(where: { item in
                            if case .user = item { return true }
                            return false
                        }) ?? items.endIndex
                        ForEach(items[..<split]) { item in row(item) }
                        VStack(alignment: .leading, spacing: 24) {
                            ForEach(items[split...]) { item in row(item) }
                            // Between the send and the first block of the reply; an
                            // open turn carries the line itself.
                            if model.sending, !(items.last?.isActiveTurn ?? false) {
                                ProgressView("Sending…").font(.caption).foregroundStyle(Theme.muted)
                            } else if model.loaded, model.running, !(items.last?.isActiveTurn ?? false) {
                                WorkingIndicator(startedAt: model.turnStartedAt)
                            }
                            if let error = model.error {
                                MessageErrorRow(
                                    message: error,
                                    retrying: model.retrying,
                                    onRetry: { Task { await model.retry() } },
                                    onDismiss: { model.error = nil }
                                )
                            }
                            if items.isEmpty, model.error == nil, !model.running, !model.sending {
                                emptyTranscript(height: viewport.size.height)
                            }
                            bottomMarker(height: viewport.size.height)
                        }
                        .frame(maxWidth: .infinity, alignment: .topLeading)
                        .id(Self.latestTurnId)
                    }
                    // At least a screen tall, from the top: a short chat reads
                    // down from under the title instead of sitting on the
                    // composer, and only sticks to the bottom once it fills
                    // the screen.
                    .frame(maxWidth: .infinity, minHeight: max(0, viewport.size.height - 24), alignment: .topLeading)
                    .padding(.horizontal, 16)
                    .padding(.vertical, 12)
                }
                .coordinateSpace(name: "transcriptViewport")
                .trackJump(near: $nearBottom, scrolled: $userScrolled, slack: Self.jumpSlack)
                // Past every safe area, the keyboard's included: otherwise the
                // black window shows behind the keyboard's rounded top corners
                // and under the dock while the keyboard slides.
                .background(Theme.background.ignoresSafeArea())
                .defaultScrollAnchor(.bottom)
                .scrollDismissesKeyboard(.immediately)
                .tapDismissesKeyboard()
                // A sent message lands at the bottom like any chat, and the
                // reply follows it down. No screen-tall spacer under it: a
                // short reply shouldn't leave room to scroll into nothing.
                .onChange(of: model.sentTurn) { _, turn in
                    if turn > 0 {
                        userScrolled = false
                        scrollToBottomSoon(proxy)
                    }
                }
                // Open at the latest message, whether the cached copy or the
                // Mac's answer drew first, and stay there when the fresh copy
                // replaces the cached one (unless the reader scrolled up).
                .onChange(of: model.loaded) { _, loaded in
                    if loaded { scrollToBottomSoon(proxy) }
                }
                .onChange(of: model.stale) { was, now in
                    if was, !now, atBottom { scrollToBottomSoon(proxy) }
                }
                // Flips on the keyboard's will-change notification, before
                // the viewport shrinks, so `followsBottom` still describes
                // where the reader was with the keyboard down.
                .onChange(of: KeyboardState.shared.visible) { _, up in
                    if up, model.loaded, followsBottom { keepBottomAboveKeyboard(proxy) }
                }
            }
            // On the transcript's own frame, which ends at the dock's top
            // edge: the button floats just above the composer, never under
            // it, and stays inside its parent's bounds so taps land.
            .overlay(alignment: .bottom) {
                if showJump {
                    Button {
                        jumps += 1
                        userScrolled = false
                        jumpToLatest(proxy)
                    } label: {
                        Image(systemName: "arrow.down")
                            .font(.system(size: 15, weight: .semibold))
                            .foregroundStyle(Theme.text)
                            .frame(width: 40, height: 40)
                            .floatingCircle()
                            .contentShape(Circle())
                    }
                    .buttonStyle(PressScaleStyle())
                    .accessibilityLabel("Jump to latest")
                    .padding(.bottom, 12)
                    .transition(.opacity.combined(with: .scale(scale: 0.6)))
                }
            }
            .animation(reduceMotion ? nil : Theme.spring, value: showJump)
            .sensoryFeedback(.impact(weight: .light), trigger: jumps)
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
                    if let message = model.sendError {
                        Text("Delivery unconfirmed. Check the conversation before resending. \(message)")
                            .font(.footnote)
                            .foregroundStyle(Theme.danger)
                            .frame(maxWidth: .infinity, alignment: .leading)
                    }
                    ComposerBar(
                        text: $model.draft,
                        images: $model.images,
                        placeholder: model.running ? "Queue a follow-up" : "Message",
                        running: model.running,
                        busy: model.sending,
                        connected: store.state == .connected,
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
                                        model.error = error.localizedDescription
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
                            if store.state == .connected, model.stale {
                                Text("Updating…")
                            } else if store.state == .connected {
                                Text(store.selectedHost?.macName ?? "Mac")
                            } else {
                                Text(store.state == .connecting ? "Connecting…" : "Offline")
                            }
                        }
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
        #if DEBUG
        // `-demoExpand YES` (with `-demoSnapshot`): open every activity group.
        .task(id: model.loaded) {
            guard UserDefaults.standard.bool(forKey: "demoExpand") else { return }
            for case .assistant(let turn) in model.timeline.items(running: model.running) {
                for case .activity(let key, let steps, _) in turn.segments {
                    expanded.insert(key)
                    // `-demoExpandSteps YES`: open the tool rows too.
                    guard UserDefaults.standard.bool(forKey: "demoExpandSteps") else { continue }
                    for case .tool(_, let callId, _, _, _) in steps { expanded.insert("st\(callId)") }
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
        } else if store.state == .connected || store.state == .connecting {
            VStack(alignment: .leading, spacing: 16) {
                TranscriptSkeleton()
                if store.state == .connecting {
                    Text("Connecting to your Mac…")
                        .font(.caption)
                        .foregroundStyle(Theme.muted)
                        .frame(maxWidth: .infinity)
                }
            }
        } else {
            Label("Message history will appear when your Mac connects.", systemImage: "wifi.slash")
                .font(.subheadline)
                .foregroundStyle(Theme.muted)
                .frame(maxWidth: .infinity, minHeight: max(0, height * 0.6))
        }
    }

    private func bottomMarker(height: CGFloat) -> some View {
        Color.clear
            .frame(height: 1)
            .id(Self.bottomId)
            .onGeometryChange(for: Bool.self) { geometry in
                let y = geometry.frame(in: .named("transcriptViewport")).midY
                return y >= 0 && y <= height
            } action: { visible in atBottom = visible }
            .onDisappear { atBottom = false }
    }

    @ViewBuilder
    private func row(_ item: TimelineItem) -> some View {
        switch item {
        case .user(let message):
            UserBubble(message: message)
        case .assistant(let turn):
            AssistantTurnView(turn: turn, startedAt: model.turnStartedAt, expanded: $expanded)
        }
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

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            HStack {
                Spacer(minLength: 48)
                UnevenRoundedRectangle(
                    topLeadingRadius: 18, bottomLeadingRadius: 18, bottomTrailingRadius: 18, topTrailingRadius: 4,
                    style: .continuous)
                    .fill(Theme.raised)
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

struct UserBubble: View {
    let message: ChatMessage

    private var text: String {
        message.blocks.compactMap { b -> String? in
            if case .text(_, let t, _) = b { return t }
            return nil
        }
        .joined(separator: "\n\n")
        .trimmingCharacters(in: .whitespacesAndNewlines)
    }

    var body: some View {
        HStack {
            Spacer(minLength: 48)
            VStack(alignment: .trailing, spacing: 6) {
                // Photos sit above the bubble, as in Messages.
                ForEach(message.blocks) { block in
                    if case .image(let id, let data) = block {
                        MessageImage(id: id, data: data, maxSide: 200)
                    }
                }
                if !text.isEmpty {
                    Text(text)
                        .font(Theme.content)
                        .lineSpacing(Theme.contentLeading)
                        .foregroundStyle(Theme.text)
                        .textSelection(.enabled)
                        .padding(.horizontal, 16)
                        .padding(.vertical, 11)
                        .background(Theme.raised, in: UnevenRoundedRectangle(
                            topLeadingRadius: 20, bottomLeadingRadius: 20, bottomTrailingRadius: 20, topTrailingRadius: 6,
                            style: .continuous))
                }
            }
        }
    }
}

/// A whole assistant turn: process steps fold into one-line summaries, the
/// answer stays open — the desktop's AssistantGroup.
private struct AssistantTurnView: View {
    let turn: AssistantTurn
    let startedAt: Date
    @Binding var expanded: Set<String>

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
                                get: { expanded.contains(key) },
                                set: { if $0 { expanded.insert(key) } else { expanded.remove(key) } }
                            ),
                            expanded: $expanded
                        )
                    }
                case .answer(let block):
                    if case .text(_, let text, _) = block {
                        AssistantBubble(text: text)
                    } else {
                        StepView(block: block, active: turn.active, expanded: $expanded)
                    }
                }
            }
            if turn.active {
                WorkingIndicator(startedAt: startedAt)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .contentShape(Rectangle())
        .contextMenu {
            if !turn.active, !answerText.isEmpty {
                Button("Copy Reply", systemImage: "doc.on.doc") {
                    UIPasteboard.general.string = answerText
                }
            }
        }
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

/// A reply's prose in a light bubble spanning the full transcript width; its
/// tight corner points back at the sender.
private struct AssistantBubble: View {
    let text: String

    var body: some View {
        MarkdownText(text: text)
            .environment(\.onBubble, true)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 16)
            .padding(.vertical, 12)
            .background(Theme.surface, in: UnevenRoundedRectangle(
                topLeadingRadius: 6, bottomLeadingRadius: 20, bottomTrailingRadius: 20, topTrailingRadius: 20,
                style: .continuous))
    }
}

extension EnvironmentValues {
    /// Inside a gray bubble, insets (code, table headers) flip to the page
    /// color so they still read as boxes.
    @Entry var onBubble = false
}

/// Light Markdown: fenced code and pipe tables as horizontally scrolling
/// boxes, `#` headings in semibold, rules, quotes and lists, everything
/// else through Foundation's inline Markdown.
struct MarkdownText: View {
    let text: String
    var color: Color = Theme.text
    /// Documents size headings by level; chat replies keep them compact.
    var headings = false
    @Environment(\.onBubble) private var onBubble

    private enum Part: Hashable {
        case prose(String)
        case code(String, language: String?)
        case table([[String]])
        case rule
    }

    private var parts: [Part] {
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
                    Text(Self.render(s, headings: headings))
                        .font(Theme.content)
                        .foregroundStyle(color)
                        .lineSpacing(Theme.contentLeading)
                        .textSelection(.enabled)
                        .fixedSize(horizontal: false, vertical: true)
                        .frame(maxWidth: .infinity, alignment: .leading)
                case .code(let s, let language):
                    ScrollView(.horizontal, showsIndicators: false) {
                        Text(SyntaxHighlighter.attributed(s, language: language))
                            .font(Theme.code)
                            .foregroundStyle(Theme.text)
                            .textSelection(.enabled)
                            .fixedSize()
                            .padding(12)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(onBubble ? Theme.background : Theme.surface, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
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
            var piece = (try? AttributedString(
                markdown: line,
                options: .init(interpretedSyntax: .inlineOnlyPreservingWhitespace, failurePolicy: .returnPartiallyParsedIfPossible)
            )) ?? AttributedString(line)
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
    @Environment(\.onBubble) private var onBubble

    private static let maxColumn: CGFloat = 240

    private static func cellText(_ cell: String) -> AttributedString {
        (try? AttributedString(markdown: cell)) ?? AttributedString(cell)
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
            .background(onBubble ? Theme.background : Color.clear)
            .overlay(RoundedRectangle(cornerRadius: 10, style: .continuous).strokeBorder(Theme.border, lineWidth: 1))
            .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
        }
    }
}

// MARK: - Queue

/// Follow-ups waiting for the run to end, stacked above the composer. Steer
/// sends one into the running turn now.
private struct QueuedMessagesView: View {
    let items: [QueuedMessage]
    let onSteer: (QueuedMessage) -> Void
    let onEdit: (QueuedMessage) -> Void
    let onRemove: (QueuedMessage) -> Void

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

    private func row(_ item: QueuedMessage) -> some View {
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

private extension View {
    /// iOS 18+: whether the end of the transcript is within `slack` of the
    /// visible bottom, read off the scroll geometry, and whether the reader
    /// has dragged it. Back near the end clears the drag.
    @ViewBuilder
    func trackJump(near: Binding<Bool>, scrolled: Binding<Bool>, slack: CGFloat) -> some View {
        if #available(iOS 18, *) {
            onScrollGeometryChange(for: Bool.self) { g in
                // SwiftUI counts the bottom safe-area padding (the dock) into
                // the content size, and the container already stops at the dock.
                let distance = g.contentSize.height - g.contentInsets.bottom - (g.contentOffset.y + g.containerSize.height)
                return distance <= slack
            } action: { _, isNear in
                near.wrappedValue = isNear
                if isNear { scrolled.wrappedValue = false }
            }
            .onScrollPhaseChange { _, phase in
                if phase == .interacting { scrolled.wrappedValue = true }
            }
        } else {
            self
        }
    }
}
