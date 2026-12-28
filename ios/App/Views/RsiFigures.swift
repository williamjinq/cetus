import Charts
import CetusRemoteKit
import SwiftUI

/// A metric over time: one line in the accent color with a dot where it ends.
struct RsiTrend: View {
    let points: [RsiMetric.Point]
    var line: CGFloat = 1.75
    var filled = true

    var body: some View {
        GeometryReader { geo in
            let pts = places(in: geo.size)
            if let first = pts.first, let last = pts.last, pts.count > 1 {
                let path = Path { p in
                    p.move(to: first)
                    pts.dropFirst().forEach { p.addLine(to: $0) }
                }
                if filled {
                    Path { p in
                        p.addPath(path)
                        p.addLine(to: CGPoint(x: last.x, y: geo.size.height))
                        p.addLine(to: CGPoint(x: first.x, y: geo.size.height))
                        p.closeSubpath()
                    }
                    .fill(LinearGradient(colors: [Theme.accent.opacity(0.14), Theme.accent.opacity(0)], startPoint: .top, endPoint: .bottom))
                }
                path.stroke(Theme.accent, style: .init(lineWidth: line, lineCap: .round, lineJoin: .round))
                Circle().fill(Theme.accent).frame(width: line * 3.4, height: line * 3.4).position(last)
            }
        }
        .accessibilityHidden(true)
    }

    /// Spaced by time, like the desktop's chart.
    private func places(in size: CGSize) -> [CGPoint] {
        guard points.count > 1, let lo = points.map(\.value).min(), let hi = points.map(\.value).max(),
              let start = points.first?.at, let end = points.last?.at else { return [] }
        let pad = line * 2
        let time = end.timeIntervalSince(start)
        return points.enumerated().map { i, p in
            let x = time > 0 ? p.at.timeIntervalSince(start) / time : Double(i) / Double(points.count - 1)
            let y = hi > lo ? 1 - (p.value - lo) / (hi - lo) : 0.5
            return CGPoint(x: pad + (size.width - pad * 2) * x, y: pad + (size.height - pad * 2) * y)
        }
    }
}

/// How often the agent rewrote its own rules: one mark per change on a spiral
/// that doubles each lap. Filled was kept, a red ring was reverted, a quiet
/// ring was extended, and the big one at the end is on trial now.
struct RsiSpiral: View {
    let method: RsiMethod
    var line: CGFloat = 1.75

    private enum Mark { case kept, reverted, extended, trial }

    private var marks: [Mark] {
        method.history.suffix(14).map {
            switch $0.outcome {
            case .kept: .kept
            case .reverted: .reverted
            case .extended: .extended
            }
        } + (method.trial == nil ? [] : [.trial])
    }

    var body: some View {
        Canvas { context, size in
            let marks = marks
            let turns = min(2.9, 0.75 + Double(marks.count) * 0.22)
            let point = Self.draw(in: context, size: size, turns: turns, line: line, inset: line * 4, color: Theme.accent)
            for (i, mark) in marks.enumerated() {
                let p = point(turns * Double(i + 1) / Double(marks.count))
                let r = line * (mark == .trial ? 3 : 2)
                let dot = Path(ellipseIn: CGRect(x: p.x - r, y: p.y - r, width: r * 2, height: r * 2))
                switch mark {
                case .kept:
                    context.fill(dot, with: .color(Theme.accent))
                case .trial:
                    let h = r * 2
                    context.fill(Path(ellipseIn: CGRect(x: p.x - h, y: p.y - h, width: h * 2, height: h * 2)), with: .color(Theme.accent.opacity(0.22)))
                    context.fill(dot, with: .color(Theme.accent))
                case .reverted, .extended:
                    context.fill(dot, with: .color(Theme.card))
                    context.stroke(dot, with: .color(mark == .reverted ? Theme.danger : Theme.muted), lineWidth: line * 0.8)
                }
            }
        }
        .accessibilityElement()
        .accessibilityLabel("\(method.history.count) changes to its own rules")
    }

    /// Strokes the spiral, fading toward its center, and returns where each
    /// turn falls.
    @discardableResult
    static func draw(in context: GraphicsContext, size: CGSize, turns: Double, line: CGFloat, inset: CGFloat, color: Color) -> (Double) -> CGPoint {
        let reach = min(size.width, size.height) / 2 - inset
        let center = CGPoint(x: size.width / 2, y: size.height / 2)
        func point(_ turn: Double) -> CGPoint {
            let r = reach * pow(2, turn - turns)
            let a = 2.1 - turn * 2 * .pi
            return CGPoint(x: center.x + r * cos(a), y: center.y - r * sin(a))
        }
        let count = 150
        for i in 0..<count {
            let a = Double(i) / Double(count), b = Double(i + 1) / Double(count)
            var path = Path()
            path.move(to: point(a * turns))
            path.addLine(to: point(b * turns))
            context.stroke(
                path, with: .color(color.opacity(0.15 + 0.85 * b)),
                // Round caps would overlap and show as beads.
                style: .init(lineWidth: line * (0.55 + 0.45 * b), lineCap: .butt))
        }
        return point
    }
}

/// A project's own mark: its spiral, longer the more it has changed how it
/// works. It turns while the project runs.
struct RsiMark: View {
    let project: RsiProject
    var size: CGFloat = 40

    @Environment(RemoteStore.self) private var store
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        let changes = store.rsi.records[project.id]?.method.history.count ?? 0
        let color = project.status == "paused" ? Theme.faint : Theme.accent
        let turning = store.isRunning(project) && !store.rsi.blocked.contains(project) && !reduceMotion
        TimelineView(.animation(minimumInterval: 1 / 30, paused: !turning)) { time in
            Canvas { context, canvas in
                let line = size * 0.055
                let turns = min(2.6, 1.3 + Double(changes) * 0.16)
                let end = RsiSpiral.draw(in: context, size: canvas, turns: turns, line: line, inset: size * 0.2, color: color)(turns)
                let r = line * 1.5
                context.fill(Path(ellipseIn: CGRect(x: end.x - r, y: end.y - r, width: r * 2, height: r * 2)), with: .color(color))
            }
            .rotationEffect(.degrees(turning ? time.date.timeIntervalSinceReferenceDate.truncatingRemainder(dividingBy: 5) * -72 : 0))
        }
        .background(Theme.text.opacity(0.05), in: Circle())
        .frame(width: size, height: size)
        .accessibilityHidden(true)
    }
}

/// The project's number as the screen's headline, over its whole history.
/// Drag along the line to read an earlier day.
struct RsiHero: View {
    let metric: RsiMetric
    @State private var day: Date?
    @ScaledMetric(relativeTo: .largeTitle) private var numberSize: CGFloat = 52

    private var picked: RsiMetric.Point? {
        guard let day else { return nil }
        return metric.points.min { abs($0.at.timeIntervalSince(day)) < abs($1.at.timeIntervalSince(day)) }
    }

    var body: some View {
        if let last = metric.points.last {
            let shown = picked ?? last
            VStack(alignment: .leading, spacing: 0) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(metric.name).font(Theme.label).foregroundStyle(Theme.muted)
                    Text(RsiFormat.number(shown.value))
                        .font(.system(size: numberSize, weight: .semibold).monospacedDigit())
                        .tracking(-1.5)
                        .foregroundStyle(Theme.text)
                        .lineLimit(1)
                        .minimumScaleFactor(0.6)
                    Text(picked.map { $0.at.formatted(.dateTime.weekday(.abbreviated).month(.abbreviated).day()) } ?? RsiFormat.change(metric.points))
                        .font(Theme.label.monospacedDigit())
                        .foregroundStyle(Theme.muted)
                }
                .padding(.horizontal, 20)
                .accessibilityElement(children: .combine)
                if metric.points.count > 1 { chart(shown, last).padding(.top, 14) }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .sensoryFeedback(.selection, trigger: picked) { _, now in now != nil }
        }
    }

    private func chart(_ shown: RsiMetric.Point, _ last: RsiMetric.Point) -> some View {
        let values = metric.points.map(\.value)
        let lo = values.min() ?? 0, hi = values.max() ?? 1
        let room = hi > lo ? (hi - lo) * 0.12 : 1
        let start = metric.points[0].at
        return VStack(spacing: 6) {
            Chart {
                ForEach(Array(metric.points.enumerated()), id: \.offset) { _, p in
                    AreaMark(x: .value("Day", p.at), yStart: .value("Base", lo - room), yEnd: .value(metric.name, p.value))
                        .foregroundStyle(LinearGradient(colors: [Theme.accent.opacity(0.24), Theme.accent.opacity(0)], startPoint: .top, endPoint: .bottom))
                    LineMark(x: .value("Day", p.at), y: .value(metric.name, p.value))
                        .foregroundStyle(Theme.accent)
                        .lineStyle(.init(lineWidth: 2.25, lineCap: .round, lineJoin: .round))
                }
                .interpolationMethod(.monotone)
                if picked != nil {
                    RuleMark(x: .value("Day", shown.at)).foregroundStyle(Theme.faint.opacity(0.6)).lineStyle(.init(lineWidth: 1))
                }
                PointMark(x: .value("Day", shown.at), y: .value(metric.name, shown.value))
                    .symbol {
                        Circle().fill(Theme.accent).frame(width: 9, height: 9)
                            .overlay(Circle().stroke(Theme.background, lineWidth: 2.5))
                    }
            }
            .chartXSelection(value: $day)
            // Room on the right for the last point's dot.
            .chartXScale(domain: start...max(last.at, start.addingTimeInterval(1)), range: .plotDimension(startPadding: 0, endPadding: 20))
            .chartYScale(domain: (lo - room)...(hi + room))
            .chartXAxis(.hidden)
            .chartYAxis(.hidden)
            .chartLegend(.hidden)
            .frame(height: 150)
            .accessibilityLabel("\(metric.name) over time")
            HStack {
                Text(start.formatted(.dateTime.month(.abbreviated).day()))
                Spacer()
                Text(Calendar.current.isDateInToday(last.at) ? "Today" : last.at.formatted(.dateTime.month(.abbreviated).day()))
            }
            .font(.caption)
            .foregroundStyle(Theme.faint)
            .padding(.horizontal, 20)
            .accessibilityHidden(true)
        }
    }
}

/// Hold until the button fills. Letting go early cancels, so a stray tap never
/// approves something that can't be undone.
struct HoldButton: View {
    let label: String
    let onDone: () -> Void

    private static let seconds = 0.85
    @State private var holding = false
    @State private var press: Task<Void, Never>?
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        Text(label)
            .font(.body.weight(.semibold))
            .foregroundStyle(Theme.background)
            .lineLimit(1)
            .minimumScaleFactor(0.8)
            .padding(.horizontal, 16)
            .frame(maxWidth: .infinity, minHeight: 54)
            .background {
                ZStack {
                    Theme.text
                    Theme.accent.scaleEffect(x: holding ? 1 : 0, anchor: .leading)
                }
            }
            .clipShape(Capsule())
            .scaleEffect(holding && !reduceMotion ? 0.98 : 1)
            .contentShape(Capsule())
            .gesture(
                DragGesture(minimumDistance: 0)
                    .onChanged {
                        if hypot($0.translation.width, $0.translation.height) > 60 { cancel() } else if $0.translation == .zero { start() }
                    }
                    .onEnded { _ in cancel() }
            )
            .onDisappear { cancel() }
            .accessibilityElement()
            .accessibilityLabel(label.replacingOccurrences(of: "Hold to ", with: "").capitalized)
            .accessibilityHint("Hold for one second")
            .accessibilityAddTraits(.isButton)
            .accessibilityIdentifier("hold")
            .accessibilityAction { onDone() }
    }

    private func start() {
        guard press == nil else { return }
        withAnimation(.linear(duration: Self.seconds)) { holding = true }
        let tick = UIImpactFeedbackGenerator(style: .soft)
        tick.prepare()
        press = Task {
            let steps = 9
            for i in 1...steps {
                try? await Task.sleep(for: .seconds(Self.seconds / Double(steps)))
                if Task.isCancelled { return }
                tick.impactOccurred(intensity: 0.25 + 0.75 * Double(i) / Double(steps))
            }
            UINotificationFeedbackGenerator().notificationOccurred(.success)
            press = nil
            withAnimation(.easeOut(duration: 0.2)) { holding = false }
            onDone()
        }
    }

    private func cancel() {
        guard let press else { return }
        press.cancel()
        self.press = nil
        withAnimation(.easeOut(duration: 0.2)) { holding = false }
    }
}

enum RsiFormat {
    /// "12.3k", "0.58"
    static func number(_ v: Double) -> String {
        if abs(v) >= 1_000_000 { return String(format: "%.1fM", v / 1_000_000) }
        if abs(v) >= 10_000 { return String(format: "%.1fk", v / 1000) }
        return v.formatted(.number.precision(.fractionLength(0...2)))
    }

    /// "+27 since Oct 12"
    static func change(_ points: [RsiMetric.Point]) -> String {
        guard let first = points.first, let last = points.last, points.count > 1 else { return "" }
        let d = last.value - first.value
        return "\(d < 0 ? "−" : "+")\(number(abs(d))) since \(first.at.formatted(.dateTime.month(.abbreviated).day()))"
    }

    /// "Dec 24" from YYYY-MM-DD; anything else as written.
    static func day(_ text: String) -> String {
        guard let date = try? Date(String(text.prefix(10)), strategy: .iso8601.year().month().day()) else { return text }
        var style = Date.FormatStyle.dateTime.month(.abbreviated).day()
        style.timeZone = .gmt
        return date.formatted(style)
    }

    static func ago(_ date: Date) -> String {
        Date.now.timeIntervalSince(date) < 60 ? "just now" : date.formatted(.relative(presentation: .named))
    }

    /// "10:00", "Tomorrow", "Thu", then a short date.
    static func soon(_ date: Date) -> String {
        if Calendar.current.isDateInToday(date) { return date.formatted(date: .omitted, time: .shortened) }
        if Calendar.current.isDateInTomorrow(date) { return "Tomorrow" }
        if date.timeIntervalSinceNow < 6 * 86400 { return date.formatted(.dateTime.weekday(.abbreviated)) }
        return date.formatted(.dateTime.month(.abbreviated).day())
    }

    /// "today at 10:00"
    static func next(_ date: Date) -> String {
        let time = date.formatted(date: .omitted, time: .shortened)
        if Calendar.current.isDateInToday(date) { return "today at \(time)" }
        if Calendar.current.isDateInTomorrow(date) { return "tomorrow at \(time)" }
        return "\(date.formatted(.dateTime.month(.abbreviated).day())) at \(time)"
    }
}

extension RsiInboxItem {
    var kindLabel: String {
        switch kind {
        case "charter": "Charter"
        case "approval": "Wants approval"
        case "blocker": "Is blocked"
        default: "Has a question"
        }
    }
}

extension View {
    /// A group of related things on the RSI screens, edged with a hairline.
    func rsiCard(_ radius: CGFloat = 14) -> some View {
        let shape = RoundedRectangle(cornerRadius: radius, style: .continuous)
        return background(Theme.card, in: shape)
            .overlay { shape.strokeBorder(Theme.text.opacity(0.06), lineWidth: 1).allowsHitTesting(false) }
    }

    /// Behind controls at the bottom: the page fades out under them instead of
    /// showing through below or meeting a line.
    func rsiBottomFade() -> some View {
        background {
            VStack(spacing: 0) {
                LinearGradient(colors: [Theme.background.opacity(0), Theme.background], startPoint: .top, endPoint: .bottom).frame(height: 32)
                Theme.background
            }
            .padding(.top, -16)
            .ignoresSafeArea()
            .allowsHitTesting(false)
        }
    }
}

/// A titled part of an RSI screen; the title sits on the page, not in the card.
struct RsiSection<Content: View>: View {
    let title: String
    var aside = ""
    @ViewBuilder var content: Content

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .firstTextBaseline) {
                Text(title).font(Theme.label.weight(.medium)).foregroundStyle(Theme.muted).accessibilityAddTraits(.isHeader)
                Spacer(minLength: 8)
                Text(aside).font(Theme.label.monospacedDigit()).foregroundStyle(Theme.muted)
            }
            .padding(.horizontal, 4)
            content
        }
    }
}

/// A hairline between rows, starting where their text does.
struct RsiDivider: View {
    var inset: CGFloat = 16
    var body: some View {
        Rectangle().fill(Theme.text.opacity(0.08)).frame(height: 0.5).padding(.leading, inset)
    }
}

/// A small round symbol leading a row.
struct RsiBadge: View {
    let icon: String
    let color: Color
    var size: CGFloat = 32

    var body: some View {
        LucideIcon(icon, size: size * 0.5)
            .foregroundStyle(color)
            .frame(width: size, height: size)
            .background(color.opacity(0.12), in: Circle())
            .accessibilityHidden(true)
    }
}

extension RsiInboxItem {
    var icon: String {
        switch kind {
        case "charter": "file-text"
        case "approval": "hand"
        case "blocker": "octagon-alert"
        default: "message-circle-question"
        }
    }

    var color: Color { kind == "blocker" ? Theme.danger : Theme.warning }
}
