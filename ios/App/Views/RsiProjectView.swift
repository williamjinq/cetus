import CetusRemoteKit
import SwiftUI

/// One RSI project: what it last did, what will wake it next, its number if it
/// has one, what it learned, how it works, and a line to its agent.
struct RsiProjectView: View {
    let id: String
    let open: (Route) -> Void

    @Environment(RemoteStore.self) private var store
    @State private var message = ""
    @State private var sending = false
    /// The run a message just started.
    @State private var sent: String?
    @State private var problem: String?
    @State private var wholeGoal = false
    /// Sections opened past their first rows.
    @State private var expanded: Set<String> = []

    var body: some View {
        if let p = store.rsi.project(id) {
            let record = store.rsi.records[id]
            ScrollView {
                VStack(alignment: .leading, spacing: 32) {
                    VStack(alignment: .leading, spacing: 20) {
                        top(p)
                        waiting(p)
                    }
                    if let report = p.lastReport { latest(report, p) }
                    if let record {
                        if p.status != "paused" { wakes(record.wakes) }
                        pulse(record)
                        lessons(record.lessons)
                        method(record.method)
                        runs(record.runs)
                    }
                    decided(p)
                }
                .padding(.horizontal, 16)
                .padding(.top, 8)
                .padding(.bottom, 24)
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
        VStack(alignment: .leading, spacing: 14) {
            HStack(spacing: 12) {
                RsiMark(project: p, size: 44)
                VStack(alignment: .leading, spacing: 3) {
                    RsiStatus(project: p)
                    HStack(spacing: 5) {
                        RuntimeIcon(id: p.backend, size: 14)
                        Text("\(Runtime.label(for: p.backend)) · \(p.runsToday) of \(p.maxRunsPerDay) runs today").lineLimit(1)
                    }
                    .font(Theme.meta.monospacedDigit())
                    .foregroundStyle(Theme.muted)
                }
            }
            Text(p.goal)
                .font(Theme.content)
                .lineSpacing(3)
                .foregroundStyle(Theme.text)
                .lineLimit(wholeGoal ? nil : 3)
                .contentShape(Rectangle())
                .onTapGesture { withAnimation(.smooth(duration: 0.25)) { wholeGoal.toggle() } }
        }
        .padding(.horizontal, 4)
    }

    @ViewBuilder
    private func waiting(_ p: RsiProject) -> some View {
        let items = store.rsi.open.filter { $0.projectId == p.id }
        let blocked = store.rsi.blocked.contains(p) ? p.lastConversationId : nil
        if blocked != nil || !items.isEmpty {
            VStack(spacing: 0) {
                if let run = blocked {
                    ask("Answer it so the run can go on", icon: "exclamationmark", color: Theme.danger, divided: false) { open(.chat(run)) }
                }
                ForEach(items) { item in
                    ask(item.title, icon: item.icon, color: item.color, divided: blocked != nil || item.id != items.first?.id) { open(.rsiReview(item.id)) }
                }
            }
            .background(Theme.warning.opacity(0.1), in: RoundedRectangle(cornerRadius: 20, style: .continuous))
        }
    }

    private func ask(_ title: String, icon: String, color: Color, divided: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: 12) {
                RsiBadge(icon: icon, color: color, size: 28)
                Text(title).foregroundStyle(Theme.text).lineLimit(2).multilineTextAlignment(.leading)
                Spacer(minLength: 8)
                chevron
            }
            .font(Theme.label.weight(.medium))
            .padding(.horizontal, 14)
            .padding(.vertical, 12)
            .overlay(alignment: .top) { if divided { RsiDivider(inset: 54) } }
            .contentShape(Rectangle())
        }
        .buttonStyle(RsiRowStyle())
    }

    private var chevron: some View {
        Image(systemName: "chevron.right").font(.caption.weight(.semibold)).foregroundStyle(Theme.faint).accessibilityHidden(true)
    }

    @ViewBuilder
    private func pulse(_ r: RsiRecord) -> some View {
        if let metric = r.metrics.first {
            VStack(alignment: .leading, spacing: 20) {
                // The line runs to both edges of the screen.
                RsiHero(metric: metric).padding(.horizontal, -16)
                let others = r.metrics.dropFirst().prefix(4).filter { !$0.points.isEmpty }
                if !others.isEmpty {
                    LazyVGrid(columns: [GridItem(.flexible(), spacing: 10), GridItem(.flexible())], spacing: 10) {
                        ForEach(others) { tile($0) }
                    }
                }
            }
        }
    }

    private func tile(_ m: RsiMetric) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(m.name).font(Theme.meta).foregroundStyle(Theme.muted).lineLimit(1)
            HStack(spacing: 10) {
                Text(m.points.last.map { RsiFormat.number($0.value) } ?? "")
                    .font(.title3.weight(.semibold).monospacedDigit())
                    .foregroundStyle(Theme.text)
                    .fixedSize()
                Spacer(minLength: 0)
                RsiTrend(points: m.points, line: 1.4, filled: false).frame(maxWidth: 60).frame(height: 22)
            }
        }
        .padding(14)
        .rsiCard(16)
        .accessibilityElement(children: .combine)
    }

    private func latest(_ report: RsiReport, _ p: RsiProject) -> some View {
        RsiSection(title: "Latest report", aside: report.at.map(RsiFormat.ago) ?? "") {
            VStack(alignment: .leading, spacing: 0) {
                VStack(alignment: .leading, spacing: 14) {
                    MarkdownText(text: report.summary)
                    if !report.next.isEmpty {
                        VStack(alignment: .leading, spacing: 3) {
                            Text("Next").font(Theme.meta.weight(.medium)).foregroundStyle(Theme.muted)
                            Text(InlineMarkdown.line(report.next)).font(Theme.label).lineSpacing(2).foregroundStyle(Theme.text)
                        }
                    }
                }
                .padding(16)
                if let run = p.lastConversationId {
                    RsiDivider()
                    Button { open(.chat(run)) } label: {
                        HStack {
                            Text("Open Run").foregroundStyle(Theme.text)
                            Spacer()
                            chevron
                        }
                        .font(Theme.label.weight(.medium))
                        .padding(.horizontal, 16)
                        .frame(minHeight: 48)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(RsiRowStyle())
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .rsiCard()
        }
    }

    // MARK: Wake-ups

    @ViewBuilder
    private func wakes(_ all: [RsiWake]) -> some View {
        let timed = all.filter { $0.monitor == nil }, monitors = all.filter { $0.monitor != nil }
        if !timed.isEmpty {
            RsiSection(title: "Coming up") {
                VStack(spacing: 0) {
                    more(timed, id: "timed", first: 3) { i, wake in
                        row(icon: "clock", color: Theme.muted, title: wake.name, detail: wake.when, divided: i > 0) {
                            if let at = wake.nextAt { Text(RsiFormat.soon(at)) }
                        }
                    }
                }
                .rsiCard()
            }
        }
        if !monitors.isEmpty {
            RsiSection(title: "Keeping an eye on") {
                VStack(spacing: 0) {
                    more(monitors, id: "monitors", first: 3) { i, wake in
                        let failing = wake.monitor?.failing ?? false
                        row(
                            icon: failing ? "exclamationmark" : "eye", color: failing ? Theme.warning : Theme.accent, title: wake.name,
                            detail: failing ? "The latest check didn’t run" : "Looks \(wake.when.prefix(1).lowercased() + wake.when.dropFirst())", divided: i > 0
                        ) {
                            if let at = wake.monitor?.wokeAt { Text("Woke \(at.shortAgo)") } else if wake.monitor?.checkedAt != nil { Text("All quiet") }
                        }
                    }
                }
                .rsiCard()
            }
        }
    }

    private func row(icon: String, color: Color, title: String, detail: String, divided: Bool, @ViewBuilder aside: () -> some View) -> some View {
        HStack(spacing: 12) {
            RsiBadge(icon: icon, color: color, size: 30)
            VStack(alignment: .leading, spacing: 2) {
                Text(title).font(Theme.label.weight(.medium)).foregroundStyle(Theme.text).lineLimit(2)
                Text(detail).font(Theme.meta).foregroundStyle(Theme.muted).lineLimit(1)
            }
            Spacer(minLength: 8)
            aside().font(Theme.meta.monospacedDigit()).foregroundStyle(Theme.muted).fixedSize()
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 11)
        .overlay(alignment: .top) { if divided { RsiDivider(inset: 58) } }
        .accessibilityElement(children: .combine)
    }

    // MARK: Lessons

    @ViewBuilder
    private func lessons(_ all: [RsiLesson]) -> some View {
        if !all.isEmpty {
            RsiSection(title: "What it has learned") {
                VStack(spacing: 0) {
                    more(all, id: "lessons", first: 4) { i, lesson in
                        HStack(alignment: .firstTextBaseline, spacing: 12) {
                            Image(systemName: lesson.works ? "checkmark" : "xmark")
                                .font(.footnote.weight(.semibold))
                                .foregroundStyle(lesson.works ? Theme.accent : Theme.faint)
                                .frame(width: 16)
                                .accessibilityLabel(lesson.works ? "Works" : "Does not work")
                            Text(InlineMarkdown.line(lesson.text)).font(Theme.label).lineSpacing(2).foregroundStyle(lesson.works ? Theme.text : Theme.muted)
                        }
                        .padding(.horizontal, 16)
                        .padding(.vertical, 11)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .overlay(alignment: .top) { if i > 0 { RsiDivider(inset: 44) } }
                    }
                }
                .rsiCard()
            }
        }
    }

    // MARK: Method

    @ViewBuilder
    private func method(_ m: RsiMethod) -> some View {
        if !m.rules.isEmpty || m.trial != nil {
            RsiSection(title: "How it works now", aside: m.history.isEmpty ? "" : "\(m.history.count) \(m.history.count == 1 ? "change" : "changes")") {
                VStack(alignment: .leading, spacing: 0) {
                    if !m.history.isEmpty || m.trial != nil {
                        VStack(spacing: 14) {
                            RsiSpiral(method: m, line: 2).frame(height: 176)
                            legend(m)
                        }
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 20)
                    }
                    if let trial = m.trial { trialNote(trial).padding(.horizontal, 12).padding(.bottom, 8) }
                    more(m.rules, id: "rules", first: 4) { i, rule in
                        HStack(alignment: .firstTextBaseline, spacing: 10) {
                            Text("\(i + 1)").foregroundStyle(Theme.faint).monospacedDigit().frame(minWidth: 18, alignment: .leading)
                            Text(InlineMarkdown.line(rule)).lineSpacing(2).foregroundStyle(Theme.text)
                        }
                        .font(Theme.label)
                        .padding(.horizontal, 16)
                        .padding(.vertical, 11)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .overlay(alignment: .top) { if i > 0 { RsiDivider(inset: 44) } }
                    }
                }
                .rsiCard()
            }
            if !m.history.isEmpty {
                RsiSection(title: "Changes to its own rules") {
                    VStack(spacing: 0) { more(m.history.reversed(), id: "changes", first: 3, row: change) }.rsiCard()
                }
            }
        }
    }

    /// What the spiral's dots mean, with how many of each.
    private func legend(_ m: RsiMethod) -> some View {
        let count = { (o: RsiMethod.Outcome) in m.history.filter { $0.outcome == o }.count }
        return HStack(spacing: 16) {
            if count(.kept) > 0 { key("\(count(.kept)) kept") { Circle().fill(Theme.accent) } }
            if count(.reverted) > 0 { key("\(count(.reverted)) reverted") { Circle().strokeBorder(Theme.danger, lineWidth: 1.6) } }
            if count(.extended) > 0 { key("\(count(.extended)) extended") { Circle().strokeBorder(Theme.muted, lineWidth: 1.6) } }
        }
    }

    private func key(_ text: String, @ViewBuilder dot: () -> some View) -> some View {
        HStack(spacing: 6) {
            dot().frame(width: 8, height: 8)
            Text(text).font(Theme.meta.monospacedDigit()).foregroundStyle(Theme.muted)
        }
    }

    private func trialNote(_ trial: RsiMethod.Trial) -> some View {
        VStack(alignment: .leading, spacing: 5) {
            HStack {
                Text("On trial").foregroundStyle(Theme.accent)
                Spacer(minLength: 8)
                if !trial.checkOn.isEmpty { Text("Check on \(RsiFormat.day(trial.checkOn))").foregroundStyle(Theme.muted) }
            }
            .font(Theme.meta.weight(.medium))
            Text(InlineMarkdown.line(trial.rule)).font(Theme.label.weight(.medium)).lineSpacing(2).foregroundStyle(Theme.text)
            if !trial.why.isEmpty { Text(InlineMarkdown.line(trial.why)).font(Theme.meta).lineSpacing(2).foregroundStyle(Theme.muted) }
        }
        .padding(14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Theme.accent.opacity(0.12), in: RoundedRectangle(cornerRadius: 14, style: .continuous))
    }

    private func change(_ i: Int, _ c: RsiMethod.Change) -> some View {
        let mark: (icon: String, color: Color) = switch c.outcome {
        case .kept: ("checkmark", Theme.success)
        case .reverted: ("arrow.uturn.backward", Theme.danger)
        case .extended: ("clock", Theme.muted)
        }
        return record(icon: mark.icon, color: mark.color, title: c.rule, detail: c.evidence, divided: i > 0) {
            Text("\(c.outcome.rawValue.capitalized) · \(RsiFormat.day(c.date))").foregroundStyle(Theme.muted)
        }
    }

    // MARK: Runs, decisions

    @ViewBuilder
    private func runs(_ runs: [RsiRun]) -> some View {
        if !runs.isEmpty {
            RsiSection(title: "Activity") {
                VStack(spacing: 0) {
                    more(runs, id: "runs", first: 5) { i, run in
                        let live = store.running.contains(run.id)
                        Button { open(.chat(run.id)) } label: {
                            VStack(alignment: .leading, spacing: 3) {
                                HStack(alignment: .firstTextBaseline) {
                                    Text(run.kindLabel).font(Theme.label.weight(.medium)).foregroundStyle(Theme.text)
                                    Spacer(minLength: 8)
                                    if let at = run.startedAt { Text(at.shortAgo).font(Theme.meta).foregroundStyle(Theme.faint) }
                                }
                                Text(live ? AttributedString("Running now") : InlineMarkdown.line(run.report?.summary ?? "No report filed"))
                                    .font(Theme.label)
                                    .foregroundStyle(live ? Theme.accent : Theme.muted)
                                    .lineSpacing(2)
                                    .lineLimit(2)
                                    .multilineTextAlignment(.leading)
                            }
                            .padding(.horizontal, 16)
                            .padding(.vertical, 12)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .overlay(alignment: .top) { if i > 0 { RsiDivider() } }
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(RsiRowStyle())
                        .disabled(run.deleted)
                    }
                }
                .rsiCard()
            }
        }
    }

    @ViewBuilder
    private func decided(_ p: RsiProject) -> some View {
        let items = store.rsi.inbox.filter { $0.projectId == p.id && !$0.isOpen }.prefix(5)
        if !items.isEmpty {
            RsiSection(title: "You decided") {
                VStack(spacing: 0) {
                    ForEach(items) { item in
                        let mark: (icon: String, color: Color) = switch item.status {
                        case "approved": ("checkmark", Theme.success)
                        case "rejected": ("xmark", Theme.danger)
                        case "answered": ("text.bubble", Theme.info)
                        default: ("minus", Theme.muted)
                        }
                        record(icon: mark.icon, color: mark.color, title: item.title, detail: item.response, divided: item.id != items.first?.id) {
                            let unseen = !item.delivered && item.status != "dismissed"
                            Text(item.status.capitalized + (unseen ? " · Not yet seen by the agent" : ""))
                                .foregroundStyle(unseen ? Theme.warning : Theme.muted)
                        }
                    }
                }
                .rsiCard()
            }
        }
    }

    /// Something settled or pending: a symbol, what it was, how it stands, why.
    private func record(icon: String, color: Color, title: String, detail: String, divided: Bool, @ViewBuilder status: () -> some View) -> some View {
        HStack(alignment: .top, spacing: 12) {
            RsiBadge(icon: icon, color: color, size: 26)
            VStack(alignment: .leading, spacing: 3) {
                Text(InlineMarkdown.line(title)).font(Theme.label.weight(.medium)).lineSpacing(2).foregroundStyle(Theme.text)
                status().font(Theme.meta)
                if !detail.isEmpty { Text(InlineMarkdown.line(detail)).font(Theme.meta).lineSpacing(2).foregroundStyle(Theme.muted) }
            }
            .padding(.top, 3)
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .overlay(alignment: .top) { if divided { RsiDivider(inset: 54) } }
    }

    /// The first few rows, and a button for the rest.
    @ViewBuilder
    private func more<T, Row: View>(_ all: [T], id: String, first: Int, @ViewBuilder row: @escaping (Int, T) -> Row) -> some View {
        // One hidden row would take the button's own place.
        let whole = expanded.contains(id) || all.count <= first + 1
        ForEach(Array((whole ? all : Array(all.prefix(first))).enumerated()), id: \.offset) { i, item in row(i, item) }
        if !whole {
            RsiDivider()
            Button {
                withAnimation(.smooth(duration: 0.3)) { _ = expanded.insert(id) }
            } label: {
                Text("Show \(all.count - first) more")
                    .font(Theme.label.weight(.medium))
                    .foregroundStyle(Theme.muted)
                    .frame(maxWidth: .infinity, minHeight: 46)
                    .contentShape(Rectangle())
            }
            .buttonStyle(RsiRowStyle())
        }
    }

    // MARK: Message

    private var composer: some View {
        VStack(spacing: 8) {
            if let sent {
                Button {
                    self.sent = nil
                    open(.chat(sent))
                } label: {
                    HStack(spacing: 8) {
                        Text("Sent. The agent is on it.").foregroundStyle(Theme.muted)
                        Text("Open Run").foregroundStyle(Theme.accent).fontWeight(.medium)
                    }
                    .font(Theme.label)
                    .padding(.horizontal, 16)
                    .frame(minHeight: 38)
                    .composerSurface(19)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .transition(.opacity)
            }
            RsiField(prompt: "Message the agent", label: "Send message", text: $message, sending: sending) {
                sending = true
                sent = nil
                let text = message
                Task {
                    do {
                        let run = try await store.messageProject(id, text)
                        withAnimation(.smooth(duration: 0.25)) { sent = run }
                        if message == text { message = "" }
                    } catch { problem = error.localizedDescription }
                    sending = false
                }
            }
        }
        .padding(.bottom, 8)
        .rsiBottomFade()
    }
}
