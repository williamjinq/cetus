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
                ScrollView { content(item).padding(16).id(item.id) }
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
        VStack(alignment: .leading, spacing: 14) {
            VStack(alignment: .leading, spacing: 6) {
                HStack(spacing: 6) {
                    Text(store.rsi.project(item.projectId)?.name ?? "").foregroundStyle(Theme.muted).lineLimit(1)
                    Text(item.kindLabel).foregroundStyle(item.kind == "blocker" ? Theme.danger : Theme.warning).fixedSize()
                    Spacer(minLength: 8)
                    if let at = item.createdAt { Text(at.shortAgo).foregroundStyle(Theme.faint) }
                }
                .font(Theme.meta.weight(.medium))
                Text(item.title)
                    .font(.title3.weight(.semibold))
                    .foregroundStyle(Theme.text)
                    .fixedSize(horizontal: false, vertical: true)
            }
            if !item.body.isEmpty { MarkdownText(text: item.body, selectable: true) }
            if !item.schedules.isEmpty { schedules(item) }
            if let p = store.rsi.project(item.projectId) { evidence(p) }
            if item.isDecision, let note = notes[item.id], !note.isEmpty {
                Text(note)
                    .font(Theme.label)
                    .foregroundStyle(Theme.text)
                    .padding(.leading, 10)
                    .overlay(alignment: .leading) { Capsule().fill(Theme.accent).frame(width: 2) }
                    .accessibilityLabel("Your note: \(note)")
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func schedules(_ item: RsiInboxItem) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Schedules created on approval").font(Theme.meta).foregroundStyle(Theme.muted)
            ForEach(item.schedules, id: \.self) { s in
                HStack(alignment: .firstTextBaseline) {
                    Text(s.name).foregroundStyle(Theme.text)
                    Spacer(minLength: 12)
                    Text(s.when).foregroundStyle(Theme.muted).multilineTextAlignment(.trailing)
                }
                .font(Theme.label)
            }
        }
        .padding(14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .rsiPanel()
    }

    /// Where its number stands and how often it has been right.
    @ViewBuilder
    private func evidence(_ p: RsiProject) -> some View {
        let record = store.rsi.records[p.id]
        let metric = record?.metrics.first
        let predictions: (right: Int, settled: Int) = record?.predictions ?? (0, 0)
        if metric != nil || predictions.settled > 0 {
            Button { open(.rsiProject(p.id)) } label: {
                HStack(spacing: 14) {
                    if let metric, let last = metric.points.last {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(metric.name).font(.caption).foregroundStyle(Theme.muted)
                            Text(RsiFormat.number(last.value)).font(.callout.weight(.semibold).monospacedDigit()).foregroundStyle(Theme.text)
                        }
                        .lineLimit(1)
                        RsiTrend(points: metric.points, line: 1.4).frame(height: 30)
                    }
                    if predictions.settled > 0 {
                        VStack(alignment: metric == nil ? .leading : .trailing, spacing: 2) {
                            Text("Predictions right").font(.caption).foregroundStyle(Theme.muted)
                            Text("\(predictions.right) of \(predictions.settled)").font(.callout.weight(.semibold).monospacedDigit()).foregroundStyle(Theme.text)
                        }
                        .fixedSize()
                    }
                }
                .padding(14)
                .frame(maxWidth: .infinity, alignment: .leading)
                .rsiPanel()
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
                HStack(alignment: .bottom, spacing: 0) {
                    RoundControl(title: charter ? "Changes" : "Reject", icon: charter ? "arrow.uturn.backward" : "xmark") { rejecting = true }
                        .frame(maxWidth: .infinity)
                    HoldRing(label: charter ? "Hold to start" : "Hold to approve") { decide(item, "approve") }
                        .id(item.id)
                    RoundControl(title: "Note", icon: "text.alignleft", active: !(notes[item.id] ?? "").isEmpty) { writingNote = true }
                        .frame(maxWidth: .infinity)
                }
                .padding(.horizontal, 24)
                .padding(.vertical, 14)
            } else {
                RsiField(prompt: "Your answer", label: "Send answer", text: note(item)) { decide(item, "answer") }
            }
        }
        .frame(maxWidth: .infinity)
        .background(Theme.background)
        .overlay(alignment: .top) { Rectangle().fill(Theme.border).frame(height: 0.5) }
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

private struct RoundControl: View {
    let title: String
    let icon: String
    var active = false
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            VStack(spacing: 8) {
                Image(systemName: icon)
                    .font(.system(size: 17, weight: .medium))
                    .foregroundStyle(active ? Theme.accent : Theme.text)
                    .frame(width: 52, height: 52)
                    .background(Theme.surface, in: Circle())
                    .overlay(Circle().strokeBorder(active ? Theme.accent : Theme.borderAccent))
                Text(title).font(Theme.meta).foregroundStyle(Theme.muted)
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(PressScaleStyle())
        .accessibilityLabel(title)
    }
}

/// One growing text field with a send button.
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
                .padding(.horizontal, 16)
                .padding(.vertical, 10)
                .rsiPanel(22)
            Button(action: send) {
                Group {
                    if sending { ProgressView().tint(Theme.background) } else { Image(systemName: "arrow.up").font(.system(size: 17, weight: .semibold)) }
                }
                .foregroundStyle(empty ? Theme.faint : Theme.background)
                .frame(width: 44, height: 44)
                .background(empty ? Theme.surface : Theme.text, in: Circle())
            }
            .buttonStyle(PressScaleStyle())
            .disabled(empty || sending)
            .accessibilityLabel(label)
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 8)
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
