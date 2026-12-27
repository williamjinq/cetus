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
                    .fill(LinearGradient(colors: [Theme.accent.opacity(0.22), Theme.accent.opacity(0)], startPoint: .top, endPoint: .bottom))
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
            let reach = min(size.width, size.height) / 2 - line * 4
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
                    path, with: .color(Theme.accent.opacity(0.15 + 0.85 * b)),
                    // Round caps would overlap and show as beads.
                    style: .init(lineWidth: line * (0.55 + 0.45 * b), lineCap: .butt))
            }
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
                    context.fill(dot, with: .color(Theme.surface))
                    context.stroke(dot, with: .color(mark == .reverted ? Theme.danger : Theme.muted), lineWidth: line * 0.8)
                }
            }
        }
        .accessibilityElement()
        .accessibilityLabel("\(method.history.count) changes to its own rules")
    }
}

/// Hold until the ring closes. Letting go early cancels, so a stray tap never
/// approves something that can't be undone.
struct HoldRing: View {
    let label: String
    let onDone: () -> Void

    private static let seconds = 0.85
    private static let size: CGFloat = 76
    @State private var holding = false
    @State private var press: Task<Void, Never>?

    var body: some View {
        VStack(spacing: 8) {
            ZStack {
                Circle().fill(Theme.accent.opacity(holding ? 0.24 : 0.12))
                Circle().strokeBorder(Theme.accent.opacity(0.3), lineWidth: 3)
                Circle()
                    .inset(by: 1.5)
                    .trim(from: 0, to: holding ? 1 : 0)
                    .stroke(Theme.accent, style: .init(lineWidth: 3, lineCap: .round))
                    .rotationEffect(.degrees(-90))
                Image(systemName: "checkmark")
                    .font(.system(size: 24, weight: .semibold))
                    .foregroundStyle(Theme.accent)
            }
            .frame(width: Self.size, height: Self.size)
            .scaleEffect(holding ? 1.06 : 1)
            Text(label)
                .font(Theme.meta.weight(.medium))
                .foregroundStyle(Theme.text)
                .fixedSize()
        }
        .contentShape(Rectangle())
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
    /// A group of related things on the RSI screens.
    func rsiPanel(_ radius: CGFloat = 16) -> some View {
        background(Theme.surface, in: RoundedRectangle(cornerRadius: radius, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: radius, style: .continuous).strokeBorder(Theme.border))
    }
}
