import CetusRemoteKit
import SwiftUI

/// One RSI project: its number, what it last did, how it works, what it bet
/// on, and a line to its agent.
struct RsiProjectView: View {
    let id: String
    let open: (Route) -> Void

    @Environment(RemoteStore.self) private var store
    @State private var message = ""
    @State private var sending = false
    /// The run a message just started.
    @State private var sent: String?
    @State private var problem: String?

    var body: some View {
        if let p = store.rsi.project(id) {
            let record = store.rsi.records[id]
            ScrollView {
                VStack(alignment: .leading, spacing: 12) {
                    top(p)
                    waiting(p)
                    if let record { pulse(record) }
                    if let report = p.lastReport { latest(report, p) }
                    if let record {
                        method(record.method)
                        bets(record)
                        runs(record.runs)
                    }
                    decided(p)
                }
                .padding(.horizontal, 12)
                .padding(.bottom, 16)
            }
            .refreshable {
                await store.refreshRsi()
                await store.loadRecord(p)
            }
            .scrollDismissesKeyboard(.interactively)
            .background(Theme.background.ignoresSafeArea())
            .safeAreaInset(edge: .bottom, spacing: 0) { composer }
            .navigationTitle(p.name)
            .navigationBarTitleDisplayMode(.inline)
            .toolbarBackground(Theme.background, for: .navigationBar)
            .toolbar { ToolbarItem(placement: .topBarTrailing) { menu(p) } }
            // Its files can be edited by hand without the project changing.
            .task { await store.loadRecord(p) }
            .alert("That Didn’t Work", isPresented: Binding(get: { problem != nil }, set: { if !$0 { problem = nil } })) {
                Button("OK", role: .cancel) {}
            } message: { Text(problem ?? "") }
        } else {
            ContentUnavailableView("This project is gone", systemImage: "folder", description: Text("It was deleted on your Mac."))
        }
    }

    private func attempt(_ work: @escaping () async throws -> Void) {
        Task {
            do { try await work() } catch { problem = error.localizedDescription }
        }
    }

    private func menu(_ p: RsiProject) -> some View {
        Menu {
            if store.isRunning(p), let run = p.lastConversationId {
                Button("Open Current Run", systemImage: "bubble.left") { open(.chat(run)) }
                Button("Stop This Run", systemImage: "stop.circle", role: .destructive) { attempt { try await store.stopRun(run) } }
            } else if p.status == "onboarding" {
                Button("Continue Setup", systemImage: "bubble.left") {
                    if let run = p.lastConversationId { open(.chat(run)) } else { attempt { try await store.runProject(id, kind: "onboard") } }
                }
            } else {
                Button("Run Now", systemImage: "play") { attempt { try await store.runProject(id, kind: "work") } }
                Button("Review Now", systemImage: "arrow.triangle.2.circlepath") { attempt { try await store.runProject(id, kind: "review") } }
            }
            if p.status == "paused" {
                Button("Resume", systemImage: "play.circle") { attempt { try await store.setPaused(id, false) } }
            } else {
                Button("Pause", systemImage: "pause.circle") { attempt { try await store.setPaused(id, true) } }
            }
        } label: {
            Image(systemName: "ellipsis").foregroundStyle(Theme.text).frame(width: 32, height: 32)
        }
        .accessibilityLabel("Actions")
    }

    // MARK: Sections

    private func top(_ p: RsiProject) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 6) {
                RsiStatus(project: p)
                Spacer(minLength: 8)
                Text("\(Runtime.label(for: p.backend)), \(p.runsToday) of \(p.maxRunsPerDay) runs today").lineLimit(1)
            }
            .font(Theme.meta)
            .foregroundStyle(Theme.muted)
            Text(p.goal).font(Theme.label).foregroundStyle(Theme.text)
        }
        .padding(.horizontal, 8)
        .padding(.vertical, 4)
    }

    @ViewBuilder
    private func waiting(_ p: RsiProject) -> some View {
        let items = store.rsi.open.filter { $0.projectId == p.id }
        if store.rsi.blocked.contains(p), let run = p.lastConversationId {
            link("Answer it so the run can go on", icon: "exclamationmark.bubble") { open(.chat(run)) }
        }
        ForEach(items) { item in
            link(item.title, icon: "tray") { open(.rsiReview(item.id)) }
        }
    }

    private func link(_ title: String, icon: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: 10) {
                Image(systemName: icon).foregroundStyle(Theme.warning)
                Text(title).foregroundStyle(Theme.text).lineLimit(2).multilineTextAlignment(.leading)
                Spacer(minLength: 8)
                Image(systemName: "chevron.right").font(.caption.weight(.semibold)).foregroundStyle(Theme.faint)
            }
            .font(Theme.label.weight(.medium))
            .padding(14)
            .rsiPanel()
            .contentShape(Rectangle())
        }
        .buttonStyle(PressScaleStyle(scale: 0.98))
    }

    @ViewBuilder
    private func pulse(_ r: RsiRecord) -> some View {
        if let metric = r.metrics.first, let last = metric.points.last {
            VStack(alignment: .leading, spacing: 2) {
                Text(metric.name).font(Theme.meta).foregroundStyle(Theme.muted)
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    Text(RsiFormat.number(last.value)).font(.largeTitle.weight(.semibold).monospacedDigit()).foregroundStyle(Theme.text)
                    Text(RsiFormat.change(metric.points)).font(Theme.meta).foregroundStyle(Theme.muted)
                }
                if metric.points.count > 1 {
                    RsiTrend(points: metric.points).frame(height: 96).padding(.top, 8)
                }
                ForEach(r.metrics.dropFirst().prefix(4)) { other in
                    if let value = other.points.last?.value {
                        HStack {
                            Text(other.name).foregroundStyle(Theme.muted).lineLimit(1)
                            Spacer(minLength: 12)
                            Text(RsiFormat.number(value)).foregroundStyle(Theme.text).monospacedDigit()
                        }
                        .font(Theme.label)
                        .padding(.top, 8)
                    }
                }
            }
            .padding(14)
            .frame(maxWidth: .infinity, alignment: .leading)
            .rsiPanel()
            .accessibilityElement(children: .combine)
        }
    }

    private func latest(_ report: RsiReport, _ p: RsiProject) -> some View {
        Panel(title: "Latest report", aside: report.at.map(RsiFormat.ago) ?? "") {
            MarkdownText(text: report.summary)
            if !report.next.isEmpty {
                Text("Next: \(report.next)").font(Theme.label).foregroundStyle(Theme.muted)
            }
            if let run = p.lastConversationId {
                Button("Open Run") { open(.chat(run)) }
                    .font(Theme.label.weight(.medium))
                    .foregroundStyle(Theme.accent)
                    .frame(minHeight: 32)
            }
        }
    }

    @ViewBuilder
    private func method(_ m: RsiMethod) -> some View {
        if !m.rules.isEmpty || m.trial != nil {
            Panel(title: "How it works now", aside: m.history.isEmpty ? "" : "\(m.history.count) changes") {
                if !m.history.isEmpty || m.trial != nil {
                    RsiSpiral(method: m).frame(height: 150).frame(maxWidth: .infinity)
                }
                if let trial = m.trial {
                    VStack(alignment: .leading, spacing: 4) {
                        HStack {
                            Text("On trial").foregroundStyle(Theme.accent)
                            Spacer(minLength: 8)
                            if !trial.checkOn.isEmpty { Text("Check on \(RsiFormat.day(trial.checkOn))").foregroundStyle(Theme.muted) }
                        }
                        .font(Theme.meta.weight(.medium))
                        Text(trial.rule).font(Theme.label.weight(.medium)).foregroundStyle(Theme.text)
                        if !trial.why.isEmpty { Text(trial.why).font(Theme.meta).foregroundStyle(Theme.muted) }
                    }
                    .padding(12)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(Theme.accent.opacity(0.1), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                }
                ForEach(Array(m.rules.enumerated()), id: \.offset) { i, rule in
                    HStack(alignment: .firstTextBaseline, spacing: 8) {
                        Text("\(i + 1)").foregroundStyle(Theme.faint).monospacedDigit().frame(minWidth: 16, alignment: .leading)
                        Text(InlineMarkdown.line(rule)).foregroundStyle(Theme.text)
                    }
                    .font(Theme.label)
                }
                if !m.history.isEmpty {
                    DisclosureGroup("Changes to its own rules") {
                        VStack(alignment: .leading, spacing: 0) {
                            ForEach(Array(m.history.reversed().enumerated()), id: \.offset) { _, c in change(c) }
                        }
                    }
                    .font(Theme.label.weight(.medium))
                    .foregroundStyle(Theme.text)
                    .tint(Theme.muted)
                }
            }
        }
    }

    private func change(_ c: RsiMethod.Change) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            HStack {
                Text(c.outcome.rawValue.capitalized)
                    .foregroundStyle(c.outcome == .kept ? Theme.success : c.outcome == .reverted ? Theme.danger : Theme.muted)
                Spacer(minLength: 8)
                Text(RsiFormat.day(c.date)).foregroundStyle(Theme.faint)
            }
            .font(Theme.meta.weight(.medium))
            Text(InlineMarkdown.line(c.rule)).font(Theme.label.weight(.regular)).foregroundStyle(Theme.text)
            if !c.evidence.isEmpty { Text(InlineMarkdown.line(c.evidence)).font(Theme.meta).foregroundStyle(Theme.muted) }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.vertical, 8)
    }

    @ViewBuilder
    private func bets(_ r: RsiRecord) -> some View {
        if !r.bets.isEmpty {
            let p = r.predictions
            Panel(title: "Bets", aside: p.settled > 0 ? "Right \(p.right) of \(p.settled) times" : "") {
                ForEach(Array(r.bets.prefix(8).enumerated()), id: \.offset) { i, bet in
                    if i > 0 { Rectangle().fill(Theme.border).frame(height: 0.5) }
                    VStack(alignment: .leading, spacing: 3) {
                        HStack(alignment: .firstTextBaseline) {
                            Text(InlineMarkdown.line(bet.name)).font(Theme.label.weight(.medium)).foregroundStyle(Theme.text)
                            Spacer(minLength: 12)
                            Text(bet.status == .running && !bet.checkOn.isEmpty ? "Due \(RsiFormat.day(bet.checkOn))" : bet.status.rawValue.capitalized)
                                .font(Theme.meta.weight(.medium))
                                .foregroundStyle(color(bet.status))
                                .fixedSize()
                        }
                        let detail = bet.status == .running ? bet.prediction : bet.result
                        if !detail.isEmpty { Text(InlineMarkdown.line(detail)).font(Theme.meta).foregroundStyle(Theme.muted) }
                    }
                }
            }
        }
    }

    private func color(_ status: RsiBet.Status) -> Color {
        switch status {
        case .won: Theme.success
        case .lost: Theme.danger
        case .running: Theme.info
        case .inconclusive: Theme.muted
        }
    }

    @ViewBuilder
    private func runs(_ runs: [RsiRun]) -> some View {
        if !runs.isEmpty {
            Panel(title: "Activity", aside: "") {
                ForEach(runs.prefix(8)) { run in
                    Button { open(.chat(run.id)) } label: {
                        HStack(alignment: .firstTextBaseline, spacing: 10) {
                            Text(run.kindLabel).foregroundStyle(Theme.muted).frame(width: 72, alignment: .leading)
                            Text(store.running.contains(run.id) ? "Running now" : run.report?.summary ?? "No report filed")
                                .foregroundStyle(run.report == nil ? Theme.muted : Theme.text)
                                .lineLimit(2)
                                .multilineTextAlignment(.leading)
                            Spacer(minLength: 8)
                            if let at = run.startedAt { Text(at.shortAgo).foregroundStyle(Theme.faint).fixedSize() }
                        }
                        .font(Theme.label)
                        .padding(.vertical, 6)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .disabled(run.deleted)
                }
            }
        }
    }

    @ViewBuilder
    private func decided(_ p: RsiProject) -> some View {
        let items = store.rsi.inbox.filter { $0.projectId == p.id && !$0.isOpen }.prefix(5)
        if !items.isEmpty {
            Panel(title: "You decided", aside: "") {
                ForEach(items) { item in
                    VStack(alignment: .leading, spacing: 3) {
                        Text(item.title).font(Theme.label.weight(.medium)).foregroundStyle(Theme.text)
                        Text([item.status.capitalized, item.response].filter { !$0.isEmpty }.joined(separator: ": "))
                            .font(Theme.meta).foregroundStyle(Theme.muted)
                        if !item.delivered, item.status != "dismissed" {
                            Text("Not yet seen by the agent").font(Theme.meta).foregroundStyle(Theme.warning)
                        }
                    }
                    .padding(.vertical, 3)
                }
            }
        }
    }

    // MARK: Message

    private var composer: some View {
        VStack(spacing: 0) {
            if let sent {
                Button {
                    self.sent = nil
                    open(.chat(sent))
                } label: {
                    HStack {
                        Text("Sent. The agent is on it.").foregroundStyle(Theme.muted)
                        Spacer()
                        Text("Open Run").foregroundStyle(Theme.accent).fontWeight(.medium)
                    }
                    .font(Theme.label)
                    .padding(.horizontal, 20)
                    .frame(minHeight: 40)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            }
            RsiField(prompt: "Message the agent", label: "Send message", text: $message, sending: sending) {
                sending = true
                sent = nil
                let text = message
                Task {
                    do {
                        sent = try await store.messageProject(id, text)
                        if message == text { message = "" }
                    } catch { problem = error.localizedDescription }
                    sending = false
                }
            }
        }
        .background(Theme.background)
        .overlay(alignment: .top) { Rectangle().fill(Theme.border).frame(height: 0.5) }
    }
}

private struct Panel<Content: View>: View {
    let title: String
    let aside: String
    @ViewBuilder var content: Content

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .firstTextBaseline) {
                Text(title).font(.headline).foregroundStyle(Theme.text).accessibilityAddTraits(.isHeader)
                Spacer(minLength: 8)
                Text(aside).font(Theme.meta).foregroundStyle(Theme.muted)
            }
            content
        }
        .padding(14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .rsiPanel()
    }
}
