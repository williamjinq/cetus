import CetusRemoteKit
import SwiftUI

/// The RSI tab: what needs the human first, then every project.
struct RsiView: View {
    @Environment(RemoteStore.self) private var store
    @State private var path: [Route] = []

    var body: some View {
        NavigationStack(path: $path) {
            ScrollView {
                VStack(alignment: .leading, spacing: 24) {
                    HostHeader().padding(.horizontal, 8).padding(.top, 6)
                    if store.rsi.waitingCount > 0 { waiting }
                    if store.rsi.projects.isEmpty { placeholder } else { projects }
                }
                .padding(.horizontal, 12)
                .padding(.bottom, 24)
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
        // A tapped notification.
        .onChange(of: store.pendingRsi, initial: true) { _, id in
            guard let id else { return }
            store.pendingRsi = nil
            path = [.rsiReview(id)]
        }
        // Another Mac, other projects.
        .onChange(of: store.selectedHostId) { path = [] }
    }

    private func title(_ text: String) -> some View {
        Text(text)
            .font(Theme.meta)
            .foregroundStyle(Theme.muted)
            .padding(.leading, 8)
            .accessibilityAddTraits(.isHeader)
    }

    // MARK: Waiting

    private var waiting: some View {
        VStack(alignment: .leading, spacing: 8) {
            title("Waiting on you")
            // A run that stopped mid-turn costs the most; it goes first.
            ForEach(store.rsi.blocked) { p in
                WaitingCard(name: p.name, kind: "Needs your reply", title: "Its current run is stopped until you answer", urgent: true) {
                    if let run = p.lastConversationId { path.append(.chat(run)) }
                }
            }
            ForEach(store.rsi.open) { item in
                WaitingCard(
                    name: store.rsi.project(item.projectId)?.name ?? "", kind: item.kindLabel, title: item.title,
                    detail: item.body, at: item.createdAt, urgent: item.kind == "blocker"
                ) { path.append(.rsiReview(item.id)) }
            }
        }
    }

    // MARK: Projects

    private var projects: some View {
        VStack(alignment: .leading, spacing: 8) {
            title("Projects")
            VStack(spacing: 0) {
                ForEach(store.rsi.projects) { p in
                    if p.id != store.rsi.projects.first?.id {
                        Rectangle().fill(Theme.border).frame(height: 0.5).padding(.leading, 14)
                    }
                    Button { path.append(.rsiProject(p.id)) } label: { ProjectRow(project: p) }
                        .buttonStyle(RowButtonStyle())
                }
            }
            .rsiPanel()
        }
    }

    private var placeholder: some View {
        VStack(spacing: 10) {
            Image("RsiGlyph")
                .resizable()
                .frame(width: 44, height: 44)
                .foregroundStyle(Theme.faint)
                .accessibilityHidden(true)
            if store.rsi.unsupported {
                Text("Update Cetus on your Mac").font(.headline)
                Text("This Mac’s version can’t show its RSI projects here yet.")
            } else if store.rsi.loaded {
                Text("Hand off a goal, not a task").font(.headline)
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

private struct WaitingCard: View {
    let name: String
    let kind: String
    let title: String
    var detail = ""
    var at: Date?
    var urgent = false
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            VStack(alignment: .leading, spacing: 6) {
                HStack(spacing: 6) {
                    Text(name).foregroundStyle(Theme.muted).lineLimit(1)
                    Text(kind).foregroundStyle(urgent ? Theme.danger : Theme.warning).fixedSize()
                    Spacer(minLength: 8)
                    if let at { Text(at.shortAgo).foregroundStyle(Theme.faint).fixedSize() }
                }
                .font(Theme.meta.weight(.medium))
                Text(title)
                    .font(Theme.row.weight(.medium))
                    .foregroundStyle(Theme.text)
                    .lineLimit(3)
                if !detail.isEmpty {
                    Text(InlineMarkdown.line(detail.replacingOccurrences(of: #"\s*\n\s*"#, with: " ", options: .regularExpression)))
                        .font(Theme.label)
                        .foregroundStyle(Theme.muted)
                        .lineLimit(2)
                }
            }
            .multilineTextAlignment(.leading)
            .padding(14)
            .frame(maxWidth: .infinity, alignment: .leading)
            .rsiPanel()
            .contentShape(Rectangle())
        }
        .buttonStyle(PressScaleStyle(scale: 0.98))
    }
}

private struct ProjectRow: View {
    let project: RsiProject
    @Environment(RemoteStore.self) private var store

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 8) {
                Text(project.name)
                    .font(Theme.row.weight(.medium))
                    .foregroundStyle(Theme.text)
                    .lineLimit(1)
                Spacer(minLength: 8)
                RsiStatus(project: project)
            }
            if let metric = store.rsi.records[project.id]?.metrics.first, let last = metric.points.last {
                HStack(spacing: 10) {
                    Text(RsiFormat.number(last.value))
                        .font(.title3.weight(.semibold).monospacedDigit())
                        .foregroundStyle(Theme.text)
                    Text(metric.name).lineLimit(1)
                    Spacer(minLength: 0)
                    RsiTrend(points: metric.points, line: 1.4, filled: false).frame(width: 88, height: 24)
                }
                .font(Theme.meta)
                .foregroundStyle(Theme.muted)
                .accessibilityElement(children: .combine)
            }
            Text(project.lastReport?.summary ?? project.goal)
                .font(Theme.label)
                .foregroundStyle(Theme.muted)
                .lineLimit(2)
                .multilineTextAlignment(.leading)
        }
        .padding(14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .contentShape(Rectangle())
    }
}

/// Dot and words: state is never color alone.
struct RsiStatus: View {
    let project: RsiProject
    @Environment(RemoteStore.self) private var store

    var body: some View {
        HStack(spacing: 5) {
            if running {
                ProgressView().controlSize(.mini).tint(Theme.accent)
            } else {
                Circle().fill(state.color).frame(width: 6, height: 6)
            }
            Text(running ? "Running" : state.label)
        }
        .font(Theme.meta)
        .foregroundStyle(Theme.muted)
        .fixedSize()
    }

    private var running: Bool { store.isRunning(project) && !store.rsi.blocked.contains(project) }

    private var state: (label: String, color: Color) {
        if store.rsi.blocked.contains(project) { return ("Waiting on you", Theme.warning) }
        if project.status == "paused" { return ("Paused", Theme.faint) }
        if store.rsi.open.contains(where: { $0.projectId == project.id }) { return ("Waiting on you", Theme.warning) }
        if project.status == "onboarding" { return ("Setting up", Theme.info) }
        if project.stalled { return ("Stalled", Theme.danger) }
        if let next = project.nextRunAt { return ("Next \(RsiFormat.next(next))", Theme.success) }
        return ("Active", Theme.success)
    }
}
