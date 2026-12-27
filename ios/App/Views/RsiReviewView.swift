import CetusRemoteKit
import SwiftUI

/// One thing a project needs, what to judge it by, and the controls under the
/// thumb. Deciding moves on to the next one.
struct RsiReviewView: View {
    /// The item this screen opened with.
    let first: String
    let open: (Route) -> Void

    @Environment(RemoteStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var current: String?
    /// Kept per item, so looking at another one doesn't lose it.
    @State private var notes: [String: String] = [:]
    @State private var writingNote = false
    @State private var rejecting = false
    @State private var problem: String?

    private var id: String { current ?? first }

    var body: some View {
        let items = store.rsi.open
        let index = items.firstIndex { $0.id == id }
        Group {
            if let index {
                let item = items[index]
                ScrollView { content(item).padding(.horizontal, 20).padding(.top, 8).padding(.bottom, 24).id(item.id) }
                    .safeAreaInset(edge: .bottom, spacing: 0) { controls(item) }
                    .toolbar { toolbar(item, index: index, items: items) }
            } else if store.rsi.loaded, store.link == .online || store.rsi.inbox.contains(where: { $0.id == id }) {
                handled
            } else {
                ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .scrollDismissesKeyboard(.interactively)
        .background(Theme.background.ignoresSafeArea())
        .navigationTitle(index.map { items.count > 1 ? "\($0 + 1) of \(items.count)" : "Review" } ?? "Review")
        .navigationBarTitleDisplayMode(.inline)
        .toolbarBackground(Theme.background, for: .navigationBar)
        .alert("Couldn’t Send Your Decision", isPresented: Binding(get: { problem != nil }, set: { if !$0 { problem = nil } })) {
            Button("OK", role: .cancel) {}
        } message: { Text(problem ?? "") }
    }

    private var handled: some View {
        ContentUnavailableView {
            Label("Already handled", systemImage: "checkmark.circle")
        } description: {
            if let item = store.rsi.inbox.first(where: { $0.id == id }) { Text(item.title) }
        }
    }

    @ToolbarContentBuilder
    private func toolbar(_ item: RsiInboxItem, index: Int, items: [RsiInboxItem]) -> some ToolbarContent {
        ToolbarItemGroup(placement: .topBarTrailing) {
            if items.count > 1 {
                Button("Next", systemImage: "chevron.down") { current = items[(index + 1) % items.count].id }
            }
            Menu {
                if let run = item.conversationId {
                    Button("Open the Run That Asked", systemImage: "bubble.left") { open(.chat(run)) }
                }
                Button("Dismiss Without Answering", systemImage: "xmark.circle") { decide(item, "dismiss") }
            } label: { Image(systemName: "ellipsis") }
                .accessibilityLabel("More")
        }
    }

    // MARK: What it wants

    private func content(_ item: RsiInboxItem) -> some View {
        VStack(alignment: .leading, spacing: 20) {
            if let p = store.rsi.project(item.projectId) {
                HStack(spacing: 10) {
                    RsiMark(project: p, size: 36)
                    VStack(alignment: .leading, spacing: 1) {
                        Text(p.name).font(Theme.label.weight(.medium)).foregroundStyle(Theme.text).lineLimit(1)
                        HStack(spacing: 4) {
                            Text(item.kindLabel).foregroundStyle(item.color)
                            if let at = item.createdAt { Text("· \(RsiFormat.ago(at))").foregroundStyle(Theme.muted) }
                        }
                        .font(Theme.meta)
                    }
                }
            }
            Text(item.title)
                .font(.title2.weight(.semibold))
                .tracking(-0.3)
                .foregroundStyle(Theme.text)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityAddTraits(.isHeader)
            if !item.body.isEmpty { MarkdownText(text: item.body, selectable: true) }
            if !item.schedules.isEmpty { schedules(item) }
            if let p = store.rsi.project(item.projectId) { evidence(p) }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func schedules(_ item: RsiInboxItem) -> some View {
        RsiSection(title: "Schedules created on approval") {
            VStack(spacing: 0) {
                ForEach(Array(item.schedules.enumerated()), id: \.offset) { i, s in
                    HStack(spacing: 12) {
                        RsiBadge(icon: s.watches ? "eye" : "clock", color: s.watches ? Theme.accent : Theme.muted, size: 28)
                        VStack(alignment: .leading, spacing: 1) {
                            Text(s.name).font(Theme.label.weight(.medium)).foregroundStyle(Theme.text)
                            Text(s.watches ? "Looks \(s.when.prefix(1).lowercased() + s.when.dropFirst())" : s.when).font(Theme.meta).foregroundStyle(Theme.muted)
                            // It runs unattended, so approving means having seen it.
                            if s.watches {
                                Text(s.check)
                                    .font(.system(.caption, design: .monospaced))
                                    .foregroundStyle(Theme.muted)
                                    .fixedSize(horizontal: false, vertical: true)
                                    .padding(.top, 3)
                            }
                        }
                        Spacer(minLength: 0)
                    }
                    .padding(.horizontal, 16)
                    .padding(.vertical, 11)
                    .overlay(alignment: .top) { if i > 0 { RsiDivider(inset: 56) } }
                }
            }
            .rsiCard()
        }
    }

    /// Where its number stands, for a project that has one.
    @ViewBuilder
    private func evidence(_ p: RsiProject) -> some View {
        if let metric = store.rsi.records[p.id]?.metrics.first, let last = metric.points.last {
            Button { open(.rsiProject(p.id)) } label: {
                HStack(spacing: 14) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(metric.name).font(Theme.meta).foregroundStyle(Theme.muted)
                        Text(RsiFormat.number(last.value)).font(.title3.weight(.semibold).monospacedDigit()).foregroundStyle(Theme.text)
                    }
                    .lineLimit(1)
                    .layoutPriority(1)
                    Spacer(minLength: 0)
                    RsiTrend(points: metric.points, line: 1.5).frame(minWidth: 40, maxWidth: 130).frame(height: 36)
                }
                .padding(16)
                .frame(maxWidth: .infinity, alignment: .leading)
                .rsiCard()
                .contentShape(Rectangle())
            }
            .buttonStyle(PressScaleStyle(scale: 0.98))
            .accessibilityHint("Opens \(p.name)")
        }
    }

    // MARK: Controls

    private func note(_ item: RsiInboxItem) -> Binding<String> {
        Binding(get: { notes[item.id] ?? "" }, set: { notes[item.id] = $0 })
    }

    private func controls(_ item: RsiInboxItem) -> some View {
        let charter = item.kind == "charter"
        return Group {
            if item.isDecision {
                VStack(spacing: 10) {
                    noteRow(notes[item.id] ?? "")
                    HStack(spacing: 10) {
                        Button { rejecting = true } label: {
                            Text(charter ? "Changes" : "Reject")
                                .font(.body.weight(.medium))
                                .foregroundStyle(Theme.text)
                                .padding(.horizontal, 24)
                                .frame(minHeight: 54)
                                .background(Theme.raised, in: Capsule())
                        }
                        .buttonStyle(PressScaleStyle(scale: 0.96))
                        HoldButton(label: charter ? "Hold to start" : "Hold to approve") { decide(item, "approve") }
                            .id(item.id)
                    }
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 8)
            } else {
                RsiField(prompt: "Your answer", label: "Send answer", text: note(item)) { decide(item, "answer") }
                    .padding(.vertical, 8)
            }
        }
        .frame(maxWidth: .infinity)
        .rsiBottomFade()
        .sheet(isPresented: $writingNote) { NoteSheet(text: note(item)) }
        .confirmationDialog(
            charter ? "Ask for changes to this charter?" : "Reject this?", isPresented: $rejecting, titleVisibility: .visible
        ) {
            Button(charter ? "Request Changes" : "Reject", role: charter ? nil : .destructive) { decide(item, "reject") }
            if (notes[item.id] ?? "").isEmpty { Button("Add a Note First") { writingNote = true } }
        } message: {
            Text((notes[item.id] ?? "").isEmpty ? "A note tells the agent what to do instead." : "Your note goes with it.")
        }
    }

    /// The note that goes along, or the way to add one.
    private func noteRow(_ text: String) -> some View {
        Button { writingNote = true } label: {
            HStack(spacing: 10) {
                Image(systemName: "square.and.pencil").foregroundStyle(text.isEmpty ? Theme.muted : Theme.accent)
                Text(text.isEmpty ? "Add a note for the agent" : text)
                    .foregroundStyle(text.isEmpty ? Theme.muted : Theme.text)
                    .lineLimit(2)
                    .multilineTextAlignment(.leading)
                Spacer(minLength: 0)
            }
            .font(Theme.label)
            .padding(.horizontal, 16)
            .padding(.vertical, 8)
            .frame(minHeight: 46)
            .rsiCard(23)
            .contentShape(Rectangle())
        }
        .buttonStyle(RsiRowStyle())
        .accessibilityLabel(text.isEmpty ? "Add a note" : "Your note: \(text)")
    }

    private func decide(_ item: RsiInboxItem, _ decision: String) {
        let response = decision == "dismiss" ? "" : (notes[item.id] ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        if decision == "answer", response.isEmpty { return }
        let items = store.rsi.open
        let index = items.firstIndex { $0.id == item.id } ?? 0
        let next = items.count > 1 ? items[(index + 1) % items.count].id : nil
        withAnimation(.smooth(duration: 0.3)) { current = next ?? item.id }
        // The note stays until the Mac has it, in case it must be sent again.
        Task {
            do {
                try await store.resolve(item, decision, response: response)
                notes[item.id] = nil
                if next == nil, store.rsi.open.isEmpty { dismiss() }
            } catch {
                withAnimation(.smooth(duration: 0.3)) { current = item.id }
                problem = error.localizedDescription
            }
        }
    }
}

/// One growing text field with its send button inside, like the chat composer.
struct RsiField: View {
    let prompt: String
    let label: String
    @Binding var text: String
    var sending = false
    let send: () -> Void

    private var empty: Bool { text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }

    var body: some View {
        HStack(alignment: .bottom, spacing: 8) {
            TextField(prompt, text: $text, axis: .vertical)
                .lineLimit(1...6)
                .font(Theme.content)
                .foregroundStyle(Theme.text)
                .padding(.vertical, 7)
            Button(action: send) {
                Group {
                    if sending { ProgressView().controlSize(.small).tint(.white) } else { Image(systemName: "arrow.up").font(.system(size: 15, weight: .semibold)) }
                }
                .foregroundStyle(.white)
                .frame(width: 36, height: 36)
                .background(empty && !sending ? Theme.faint.opacity(0.45) : Theme.accent, in: Circle())
            }
            .buttonStyle(PressScaleStyle())
            .disabled(empty || sending)
            .accessibilityLabel(label)
        }
        .padding(.leading, 18)
        .padding(.trailing, 8)
        .padding(.vertical, 8)
        .composerSurface(26)
        .padding(.horizontal, 12)
    }
}

private struct NoteSheet: View {
    @Binding var text: String
    @Environment(\.dismiss) private var dismiss
    @FocusState private var focused: Bool

    var body: some View {
        NavigationStack {
            TextField("Goes to the agent with your decision", text: $text, axis: .vertical)
                .focused($focused)
                .font(Theme.content)
                .lineLimit(4...)
                .padding(20)
                .frame(maxHeight: .infinity, alignment: .top)
                .navigationTitle("Note")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
        }
        .presentationDetents([.height(240), .large])
        .onAppear { focused = true }
    }
}
