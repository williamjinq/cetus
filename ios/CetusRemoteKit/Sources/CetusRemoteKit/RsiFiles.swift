import Foundation

/// The rules a project works by, the one on trial, and what became of earlier
/// trials.
public struct RsiMethod: Hashable, Sendable {
    public enum Outcome: String, Sendable { case kept, reverted, extended }

    public struct Trial: Hashable, Sendable {
        public var rule: String
        public var why: String
        public var measure: String
        /// YYYY-MM-DD, or "".
        public var checkOn: String
    }

    public struct Change: Hashable, Sendable {
        /// YYYY-MM-DD
        public var date: String
        public var outcome: Outcome
        public var rule: String
        public var evidence: String
    }

    public var rules: [String]
    public var trial: Trial?
    /// Oldest first.
    public var history: [Change]
}

/// A change the project made, with the prediction it wrote down first.
public struct RsiBet: Hashable, Sendable {
    public enum Status: String, Sendable { case running, won, lost, inconclusive }
    public var name: String
    public var status: Status
    public var prediction: String
    /// YYYY-MM-DD, or "".
    public var checkOn: String
    public var result: String
}

/// Reads METHOD.md, EXPERIMENTS.md and GOAL.md the way the desktop does
/// (src/lib/owner-method.ts). Agents write these files by hand, so anything
/// that makes no sense is skipped.
public enum RsiFiles {
    static let hitRateMetric = "prediction_hit_rate"

    public static func method(_ source: String) -> RsiMethod {
        let lines = prose(source)
        let trialItems = items(section(lines, "^(on )?trial\\b"))
        let rule = field(trialItems, "^(new )?rule$")
        // "Started / check on: 2026-12-21 / 2027-01-25" is one line in some files.
        let started = dates(field(trialItems, "^started"))
        let trial = rule.isEmpty ? nil : RsiMethod.Trial(
            rule: rule,
            why: field(trialItems, "^(why|reason)"),
            measure: field(trialItems, "^measure"),
            checkOn: dates(field(trialItems, "^check")).first ?? started.dropFirst().first ?? "")
        let history = items(section(lines, "^history\\b")).compactMap { item -> RsiMethod.Change? in
            let parts = item.components(separatedBy: "\n- ")
            guard let m = match(parts[0], #"^\**(\d{4}-\d{2}-\d{2})\**[\s:—–-]*\**(kept|reverted|extended)\**[\s:—–-]*(.+)$"#),
                  let outcome = RsiMethod.Outcome(rawValue: m[2].lowercased()) else { return nil }
            return .init(date: m[1], outcome: outcome, rule: trim(m[3]), evidence: field(Array(parts.dropFirst()), "^evidence"))
        }
        // A stable sort: two changes on one day stay as written.
        let sorted = history.enumerated().sorted { ($0.element.date, $0.offset) < ($1.element.date, $1.offset) }.map(\.element)
        return RsiMethod(rules: items(section(lines, "^rules\\b")), trial: trial, history: sorted)
    }

    /// Running first, then the settled ones, newest first.
    public static func bets(_ source: String) -> [RsiBet] {
        let lines = prose(source)
        var out: [RsiBet] = []
        for (i, line) in lines.enumerated() {
            guard let m = match(line, #"^##\s+(.*?)[\s:—–(\[*-]*\b(running|won|lost|inconclusive)\b[)\]*\s]*$"#),
                  let status = RsiBet.Status(rawValue: m[2].lowercased()) else { continue }
            let rest = lines[(i + 1)...]
            let body = items(Array(rest.prefix { match($0, #"^#{1,2}\s"#) == nil }))
            out.append(RsiBet(
                name: trim(m[1].replacingOccurrences(of: #"\s*[—–-]*\s*status$"#, with: "", options: [.regularExpression, .caseInsensitive])),
                status: status,
                prediction: field(body, "^(metric|predict)"),
                checkOn: dates(field(body, "^check")).first ?? "",
                result: field(body, "^result")))
        }
        return out.filter { $0.status == .running } + out.filter { $0.status != .running }.reversed()
    }

    /// The metric GOAL.md calls its north star; without one, the first recorded.
    static func headline(_ names: [String], goalFile: String) -> String? {
        let named = normal(section(prose(goalFile), "north[\\s-]*star").joined(separator: " "))
        let own = names.filter { $0 != hitRateMetric }
        return own.first { !normal($0).isEmpty && named.contains(normal($0)) } ?? own.first
    }

    // MARK: Markdown

    /// Drops what is only there as a template: HTML comments and code fences.
    private static func prose(_ source: String) -> [String] {
        let lines = source
            .replacingOccurrences(of: #"\r\n?"#, with: "\n", options: .regularExpression)
            .replacingOccurrences(of: #"<!--[\s\S]*?-->"#, with: "", options: .regularExpression)
            .components(separatedBy: "\n")
        var fenced = false
        return lines.filter { line in
            if match(line, #"^\s*(```|~~~)"#) != nil {
                fenced.toggle()
                return false
            }
            return !fenced
        }
    }

    private static func section(_ lines: [String], _ title: String) -> [String] {
        guard let start = lines.firstIndex(where: { line in
            match(line, #"^##\s+(.*)"#).map { match($0[1], title) != nil } ?? false
        }) else { return [] }
        return Array(lines[(start + 1)...].prefix { match($0, #"^#{1,2}\s"#) == nil })
    }

    /// List items with their wrapped lines joined; nested items stay on their
    /// own line of the parent, as "\n- Key: value".
    private static func items(_ lines: [String]) -> [String] {
        var out: [String] = []
        for line in lines {
            if let top = match(line, #"^(?:[-*]|\d+[.)])\s+(.*)"#) {
                out.append(trim(top[1]))
            } else if out.isEmpty || trim(line).isEmpty {
                continue
            } else if let nested = match(line, #"^\s+[-*]\s+(.*)"#) {
                out[out.count - 1] += "\n- " + trim(nested[1])
            } else {
                out[out.count - 1] += " " + trim(line)
            }
        }
        return out.filter { !$0.isEmpty }
    }

    /// The value of the first "Key: value" whose key matches.
    private static func field(_ list: [String], _ key: String) -> String {
        for item in list {
            if let m = match(item, #"^\**([^:*]+?)\**\s*:\**\s*([\s\S]*)$"#), match(m[1], key) != nil { return trim(m[2]) }
        }
        return ""
    }

    private static func dates(_ text: String) -> [String] {
        var out: [String] = []
        var from = text.startIndex
        while let r = text.range(of: #"\d{4}-\d{2}-\d{2}"#, options: .regularExpression, range: from..<text.endIndex) {
            out.append(String(text[r]))
            from = r.upperBound
        }
        return out
    }

    private static func normal(_ s: String) -> String {
        s.lowercased().components(separatedBy: CharacterSet.alphanumerics.inverted).filter { !$0.isEmpty }.joined(separator: " ")
    }

    private static func trim(_ s: String) -> String { s.trimmingCharacters(in: .whitespacesAndNewlines) }

    /// Case-insensitive match; whole match first, then the groups.
    private static func match(_ text: String, _ pattern: String) -> [String]? {
        guard let re = expression(pattern),
              let m = re.firstMatch(in: text, range: NSRange(text.startIndex..., in: text)) else { return nil }
        return (0..<m.numberOfRanges).map { Range(m.range(at: $0), in: text).map { String(text[$0]) } ?? "" }
    }

    private static let compiled = NSCache<NSString, NSRegularExpression>()

    private static func expression(_ pattern: String) -> NSRegularExpression? {
        if let re = compiled.object(forKey: pattern as NSString) { return re }
        guard let re = try? NSRegularExpression(pattern: pattern, options: .caseInsensitive) else { return nil }
        compiled.setObject(re, forKey: pattern as NSString)
        return re
    }
}
