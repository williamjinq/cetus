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
                    HostHeader().padding(.horizontal, 4).padding(.top, 6)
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
                        icon: "message-circle-question", color: Theme.danger, divided: p.id != store.rsi.blocked.first?.id
                    ) {
                        if let run = p.lastConversationId { path.append(.chat(run)) }
                    }
                }
                ForEach(store.rsi.open) { item in
                    WaitingRow(
                        title: item.title,
                        about: [store.rsi.project(item.projectId)?.name, item.kindLabel].compactMap { $0 }.joined(separator: " · "),
                        at: item.createdAt, icon: item.icon, color: item.color,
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
            VStack(spacing: 10) {
                ForEach(store.rsi.projects) { p in
                    Button { path.append(.rsiProject(p.id)) } label: { ProjectCard(project: p) }
                        .buttonStyle(PressScaleStyle(scale: 0.98))
                }
            }
        }
    }

    private var placeholder: some View {
        VStack(spacing: 10) {
            if store.rsi.unsupported || store.rsi.loaded || store.link.problem != nil {
                GlyphGlow().padding(.bottom, 28)
            }
            if store.rsi.unsupported {
                Text("Update Cetus on your Mac").font(.headline).foregroundStyle(Theme.text)
                Text("This Mac’s version can’t show its RSI projects here yet.")
            } else if store.rsi.loaded {
                Text("Hand off a goal, not a task").font(.headline).foregroundStyle(Theme.text)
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
    let icon: String
    let color: Color
    let divided: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(alignment: .top, spacing: 12) {
                RsiBadge(icon: icon, color: color)
                VStack(alignment: .leading, spacing: 3) {
                    Text(title)
                        .font(.callout.weight(.medium))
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
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 14)
            .frame(maxWidth: .infinity, alignment: .leading)
            .overlay(alignment: .top) { if divided { RsiDivider(inset: 60) } }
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

private struct ProjectCard: View {
    let project: RsiProject
    @Environment(RemoteStore.self) private var store

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack(spacing: 12) {
                RsiMark(project: project, size: 36)
                VStack(alignment: .leading, spacing: 2) {
                    Text(project.name).font(.callout.weight(.semibold)).foregroundStyle(Theme.text).lineLimit(1)
                    RsiStatus(project: project)
                }
                Spacer(minLength: 0)
            }
            if let metric = store.rsi.records[project.id]?.metrics.first, let last = metric.points.last {
                HStack(alignment: .bottom, spacing: 20) {
                    VStack(alignment: .leading, spacing: 1) {
                        Text(RsiFormat.number(last.value))
                            .font(.title2.weight(.semibold).monospacedDigit())
                            .tracking(-0.5)
                            .foregroundStyle(Theme.text)
                        Text(metric.name).font(Theme.meta).foregroundStyle(Theme.muted).lineLimit(1)
                    }
                    .layoutPriority(1)
                    Spacer(minLength: 0)
                    RsiTrend(points: metric.points, line: 1.5).frame(minWidth: 80, maxWidth: 140).frame(height: 36)
                }
                .accessibilityElement(children: .combine)
            }
            Text(InlineMarkdown.line(project.lastReport?.summary ?? project.goal))
                .font(Theme.label)
                .foregroundStyle(Theme.muted)
                .lineSpacing(2)
                .lineLimit(2)
                .multilineTextAlignment(.leading)
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .rsiCard()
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
