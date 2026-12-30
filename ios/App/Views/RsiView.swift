import CetusRemoteKit
import SwiftUI

/// The RSI tab: what needs the human first, then every project.
struct RsiView: View {
    @Environment(RemoteStore.self) private var store
    @State private var path: [Route] = []
    @State private var sheet: HostSheet?

    var body: some View {
        NavigationStack(path: $path) {
            ScrollView {
                VStack(alignment: .leading, spacing: 24) {
                    HostHeader(sheet: $sheet).padding(.horizontal, 4).padding(.top, 6)
                    if store.rsi.waitingCount > 0 { waiting }
                    if store.rsi.projects.isEmpty { placeholder } else { projects }
                }
                .padding(.horizontal, 16)
                .padding(.bottom, 28)
            }
            .refreshable {
                await store.pullToRefresh()
                await store.refreshRsi()
            }
            .background(Theme.background)
            .toolbar(.hidden, for: .navigationBar)
            .navigationDestination(for: Route.self) { route in
                Group {
                    switch route {
                    case .chat(let id): ChatView(conversationId: id)
                    case .rsiProject(let id): RsiProjectView(id: id) { path.append($0) }
                    case .rsiReview(let id): RsiReviewView(first: id) { path.append($0) }
                    case .newChat: EmptyView()
                    }
                }
                .toolbar(.hidden, for: .tabBar)
            }
        }
        .tint(Theme.text)
        .hostSheet($sheet)
        // A tapped notification.
        .onChange(of: store.pendingRsi, initial: true) { _, id in
            guard let id else { return }
            store.pendingRsi = nil
            path = [.rsiReview(id)]
        }
        // Another Mac, other projects.
        .onChange(of: store.selectedHostId) { path = [] }
    }

    // MARK: Waiting

    private var waiting: some View {
        RsiSection(title: "Waiting on you", aside: store.rsi.waitingCount > 1 ? "\(store.rsi.waitingCount)" : "") {
            VStack(spacing: 0) {
                // A run that stopped mid-turn costs the most; it goes first.
                ForEach(store.rsi.blocked) { p in
                    WaitingRow(
                        title: "Stopped until you answer", about: "\(p.name) · Needs your reply",
                        divided: p.id != store.rsi.blocked.first?.id
                    ) {
                        if let run = p.lastConversationId { path.append(.chat(run)) }
                    }
                }
                ForEach(store.rsi.open) { item in
                    WaitingRow(
                        title: item.title,
                        about: [store.rsi.project(item.projectId)?.name, item.kindLabel].compactMap { $0 }.joined(separator: " · "),
                        at: item.createdAt,
                        divided: !store.rsi.blocked.isEmpty || item.id != store.rsi.open.first?.id
                    ) { path.append(.rsiReview(item.id)) }
                }
            }
            .rsiCard()
        }
    }

    // MARK: Projects

    private var projects: some View {
        RsiSection(title: "Projects") {
            VStack(spacing: 0) {
                ForEach(store.rsi.projects) { p in
                    Button { path.append(.rsiProject(p.id)) } label: {
                        ProjectRow(project: p, divided: p.id != store.rsi.projects.first?.id)
                    }
                    .buttonStyle(RsiRowStyle())
                }
            }
            .rsiCard()
        }
    }

    private var placeholder: some View {
        VStack(spacing: 10) {
            if store.rsi.unsupported || store.rsi.loaded || store.link.problem != nil {
                GlyphGlow().padding(.bottom, 28)
            }
            if store.rsi.unsupported {
                Text("Update Cetus on your Mac").font(Theme.title).foregroundStyle(Theme.text)
                Text("This Mac’s version can’t show its RSI projects here yet.")
            } else if store.rsi.loaded {
                Text("Hand off a goal, not a task").font(Theme.title).foregroundStyle(Theme.text)
                Text("An RSI project is an agent that keeps working toward one goal and improves how it works. Start one on your Mac and it shows up here.")
            } else if store.link.problem != nil {
                Text("Projects will appear when your Mac is back.")
            } else {
                ProgressView()
            }
        }
        .font(Theme.label)
        .foregroundStyle(Theme.muted)
        .multilineTextAlignment(.center)
        .frame(maxWidth: .infinity)
        .padding(.horizontal, 32)
        .padding(.vertical, 72)
    }
}

private struct WaitingRow: View {
    let title: String
    let about: String
    var at: Date?
    let divided: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            VStack(alignment: .leading, spacing: 3) {
                Text(title)
                    .font(Theme.row.weight(.medium))
                    .foregroundStyle(Theme.text)
                    .lineLimit(2)
                HStack(spacing: 8) {
                    Text(about).foregroundStyle(Theme.muted).lineLimit(1)
                    Spacer(minLength: 0)
                    if let at { Text(at.shortAgo).foregroundStyle(Theme.faint).fixedSize() }
                }
                .font(Theme.meta)
            }
            .multilineTextAlignment(.leading)
            .padding(.horizontal, 16)
            .padding(.vertical, 14)
            .frame(maxWidth: .infinity, alignment: .leading)
            .overlay(alignment: .top) { if divided { RsiDivider(inset: 0) } }
            .contentShape(Rectangle())
        }
        .buttonStyle(RsiRowStyle())
    }
}

/// Rows inside a card dim while pressed; the card itself stays put.
struct RsiRowStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label.opacity(configuration.isPressed ? 0.55 : 1)
    }
}

/// Name and state on one line, then where its number stands and what it did last.
private struct ProjectRow: View {
    let project: RsiProject
    let divided: Bool
    @Environment(RemoteStore.self) private var store

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 12) {
                Text(project.name)
                    .font(Theme.row.weight(.medium))
                    .foregroundStyle(project.status == "paused" ? Theme.muted : Theme.text)
                    .lineLimit(1)
                Spacer(minLength: 0)
                RsiStatus(project: project)
            }
            Text(InlineMarkdown.line(project.lastReport?.summary ?? project.goal))
                .font(Theme.label)
                .foregroundStyle(Theme.muted)
                .lineSpacing(2)
                .lineLimit(2)
                .multilineTextAlignment(.leading)
            if let metric = store.rsi.records[project.id]?.metrics.first, let last = metric.points.last {
                HStack(spacing: 8) {
                    Text(RsiFormat.number(last.value)).font(Theme.label.weight(.semibold).monospacedDigit()).foregroundStyle(Theme.text)
                    Text(metric.name).font(Theme.meta).foregroundStyle(Theme.muted).lineLimit(1)
                    Spacer(minLength: 12)
                    RsiTrend(points: metric.points, line: 1.5, filled: false).frame(width: 96, height: 24)
                }
                .padding(.top, 4)
                .accessibilityElement(children: .combine)
            }
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .overlay(alignment: .top) { if divided { RsiDivider(inset: 0) } }
        .contentShape(Rectangle())
    }
}

/// The state in words, with a dot only when there is something to notice.
struct RsiStatus: View {
    let project: RsiProject
    @Environment(RemoteStore.self) private var store

    var body: some View {
        HStack(spacing: 5) {
            if let color = running ? Theme.accent : state.color {
                Circle().fill(color).frame(width: 6, height: 6)
            }
            Text(running ? "Running" : state.label)
        }
        .font(Theme.meta)
        .foregroundStyle(Theme.muted)
        .fixedSize()
    }

    private var running: Bool { store.isRunning(project) && !store.rsi.blocked.contains(project) }

    private var state: (label: String, color: Color?) {
        if store.rsi.blocked.contains(project) { return ("Waiting on you", Theme.warning) }
        if project.status == "paused" { return ("Paused", nil) }
        if store.rsi.open.contains(where: { $0.projectId == project.id }) { return ("Waiting on you", Theme.warning) }
        if project.status == "onboarding" { return ("Setting up", Theme.info) }
        if project.stalled { return ("Stalled", Theme.danger) }
        if let next = project.nextRunAt { return ("Next \(RsiFormat.next(next))", nil) }
        return ("Active", nil)
    }
}
