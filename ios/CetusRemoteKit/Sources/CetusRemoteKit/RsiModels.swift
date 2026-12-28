import Foundation

// RSI projects as the Mac sends them (`owners.list`, `owners.get`). The Mac's
// code calls a project an owner; people see "RSI project".

/// A project: an agent that keeps working toward one goal.
public struct RsiProject: Identifiable, Hashable, Sendable {
    public var id: String
    public var name: String
    public var goal: String
    /// onboarding | active | paused
    public var status: String
    public var backend: String
    public var stalled: Bool
    public var runsToday: Int
    public var maxRunsPerDay: Int
    public var nextRunAt: Date?
    public var lastConversationId: String?
    public var lastReport: RsiReport?
    /// Changes whenever the project's record may have.
    public var version: String

    public init?(_ j: JSON) {
        guard let id = j["id"].string else { return nil }
        self.id = id
        name = j["name"].string ?? ""
        goal = j["goal"].string ?? ""
        status = j["status"].string ?? "active"
        backend = j["backend"].string ?? Runtime.claudeCode.rawValue
        stalled = j["stalled"].bool ?? false
        runsToday = j["runsToday"].int ?? 0
        maxRunsPerDay = j["maxRunsPerDay"].int ?? 0
        nextRunAt = Date(ms: j["nextRunAt"])
        lastConversationId = j["lastConversationId"].string
        lastReport = RsiReport(j["lastReport"])
        version = [j["updatedAt"], j["runCount"], j["lastReport"]["at"]].map(\.compactText).joined(separator: ":")
    }
}

/// What a run says it did, filed at its end.
public struct RsiReport: Hashable, Sendable {
    public var summary: String
    public var next: String
    public var progressed: Bool
    public var at: Date?

    public init?(_ j: JSON) {
        guard let summary = j["summary"].string else { return nil }
        self.summary = summary
        next = j["next"].string ?? ""
        progressed = j["progressed"].bool ?? true
        at = Date(ms: j["at"])
    }
}

/// Something a project needs from the human.
public struct RsiInboxItem: Identifiable, Hashable, Sendable {
    public var id: String
    public var projectId: String
    /// question | approval | blocker | charter
    public var kind: String
    public var title: String
    public var body: String
    /// open | approved | rejected | answered | dismissed
    public var status: String
    public var response: String
    public var conversationId: String?
    public var createdAt: Date?
    /// The agent has read the decision.
    public var delivered: Bool
    /// What approving a charter puts on the calendar.
    public var schedules: [Schedule]

    public struct Schedule: Hashable, Sendable {
        public var name: String
        public var when: String
        /// A monitor: `when` is how often it looks, not how often it runs.
        public var watches: Bool { !check.isEmpty }
        /// The shell command a monitor runs; empty for a plain schedule.
        public var check: String
    }

    public init?(_ j: JSON) {
        guard let id = j["id"].string, let projectId = j["ownerId"].string else { return nil }
        self.id = id
        self.projectId = projectId
        kind = j["kind"].string ?? "question"
        title = j["title"].string ?? ""
        body = j["body"].string ?? ""
        status = j["status"].string ?? "open"
        response = j["response"].string ?? ""
        conversationId = j["conversationId"].string
        createdAt = Date(ms: j["createdAt"])
        delivered = !j["deliveredAt"].isNull
        schedules = (j["payload"]["schedules"].array ?? []).compactMap { s in
            s["name"].string.map { Schedule(name: $0, when: Self.describe(s["schedule"]), check: (s["check"].string ?? "").trimmingCharacters(in: .whitespacesAndNewlines)) }
        }
    }

    public var isOpen: Bool { status == "open" }
    /// Approve or reject, rather than answer in words.
    public var isDecision: Bool { kind == "approval" || kind == "charter" }

    static func describe(_ s: JSON) -> String {
        switch s["kind"].string {
        case "once":
            return Date(ms: s["atMs"])?.formatted(.dateTime.month(.abbreviated).day().hour().minute()) ?? "Once"
        case "interval":
            let m = s["everyMinutes"].int ?? 0
            if m > 0, m % 60 == 0 { return m == 60 ? "Every hour" : "Every \(m / 60) hours" }
            return "Every \(m) minutes"
        case "daily":
            let time = s["time"].string ?? ""
            let days = Set((s["weekdays"].array ?? []).compactMap(\.int))
            if days.isEmpty || days.count == 7 { return "Every day at \(time)" }
            if days == [1, 2, 3, 4, 5] { return "Weekdays at \(time)" }
            let names = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
            return "\(days.sorted().filter(names.indices.contains).map { names[$0] }.joined(separator: ", ")) at \(time)"
        case "cron":
            return "Cron \(s["expr"].string ?? "")"
        default:
            return ""
        }
    }
}

/// One run of a project; its transcript is the chat `id`.
public struct RsiRun: Identifiable, Hashable, Sendable {
    public var id: String
    public var kind: String
    public var startedAt: Date?
    public var report: RsiReport?
    /// Its chat was deleted on the Mac.
    public var deleted: Bool

    public init?(_ j: JSON) {
        guard let id = j["conversationId"].string else { return nil }
        self.id = id
        kind = j["kind"].string ?? "work"
        startedAt = Date(ms: j["startedAt"])
        report = RsiReport(j["report"])
        deleted = j["title"].isNull
    }

    public var kindLabel: String {
        switch kind {
        case "onboard": "Setup"
        case "review": "Review"
        case "followup": "Follow-up"
        case "monitor": "Monitor"
        case "message": "Message"
        case "inbox": "Inbox"
        default: "Work"
        }
    }
}

public struct RsiMetric: Identifiable, Hashable, Sendable {
    public struct Point: Hashable, Sendable {
        public var at: Date
        public var value: Double
    }
    public var id: String { name }
    public var name: String
    /// Oldest first.
    public var points: [Point]
}

/// Something that will wake a project: a time, or a monitor that looks on a
/// schedule and starts a run only when it finds something.
public struct RsiWake: Identifiable, Hashable, Sendable {
    public var id: String
    public var name: String
    public var when: String
    public var nextAt: Date?
    public var monitor: Monitor?

    public struct Monitor: Hashable, Sendable {
        public var checkedAt: Date?
        public var wokeAt: Date?
        /// Its latest check could not run.
        public var failing: Bool
    }

    /// Nil when it is switched off or spent.
    public init?(_ j: JSON) {
        guard let id = j["id"].string, j["enabled"].bool ?? true else { return nil }
        self.id = id
        name = j["name"].string ?? ""
        when = RsiInboxItem.describe(j["schedule"])
        nextAt = Date(ms: j["nextRunAt"])
        let m = j["monitor"]
        monitor = m.isNull ? nil : Monitor(checkedAt: Date(ms: m["checkedAt"]), wokeAt: Date(ms: m["wokeAt"]), failing: m["failing"].bool ?? false)
    }
}

/// How a project is doing: its numbers if it has any, what will wake it, what
/// it learned, and what it changed about the way it works.
public struct RsiRecord: Hashable, Sendable {
    /// The goal's own metric first.
    public var metrics: [RsiMetric]
    public var method: RsiMethod
    public var lessons: [RsiLesson]
    /// The soonest first, then monitors.
    public var wakes: [RsiWake]
    public var runs: [RsiRun]

    public init(_ j: JSON) {
        var order: [String] = []
        var by: [String: [RsiMetric.Point]] = [:]
        for p in j["metrics"].array ?? [] {
            guard let name = p["name"].string, let value = p["value"].number, let at = Date(ms: p["ts"]) else { continue }
            if by[name] == nil { order.append(name) }
            by[name, default: []].append(.init(at: at, value: value))
        }
        let main = RsiFiles.headline(order, goalFile: j["goalFile"].string ?? "")
        metrics = ([main].compactMap { $0 } + order.filter { $0 != main }).map { name in
            RsiMetric(name: name, points: by[name, default: []].sorted { $0.at < $1.at })
        }
        if main == nil { metrics.removeAll() } else { metrics.removeAll { $0.name == RsiFiles.hitRateMetric } }
        method = RsiFiles.method(j["methodFile"].string ?? "")
        lessons = RsiFiles.lessons(j["playbookFile"].string ?? "")
        let all = (j["schedules"].array ?? []).compactMap(RsiWake.init)
        wakes = all.filter { $0.monitor == nil }.sorted { ($0.nextAt ?? .distantFuture) < ($1.nextAt ?? .distantFuture) }
            + all.filter { $0.monitor != nil }
        runs = (j["runs"].array ?? []).compactMap(RsiRun.init)
    }
}

extension Date {
    init?(ms j: JSON) {
        guard let ms = j.number, ms > 0 else { return nil }
        self.init(timeIntervalSince1970: ms / 1000)
    }
}
