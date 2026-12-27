import Foundation

/// What a user message holds besides plain words, as the desktop reads it.
public enum UserPrompt: Hashable, Sendable {
    /// Something the user wrote, with the passage it answers (the desktop's
    /// "Add to chat" puts that in front as a Markdown quote).
    case written(quote: String?, text: String)
    /// Cetus continued the run by itself; the prompt is for the agent.
    case continuation(String)

    public init(_ raw: String) {
        let text = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        if let notice = Self.notices.first(where: { text == $0.prompt }) {
            self = .continuation(notice.label)
            return
        }
        let lines = text.components(separatedBy: "\n")
        let quoted = lines.prefix { $0 == ">" || $0.hasPrefix("> ") || $0.hasPrefix(">\t") }
        let quote = quoted.map { String($0.dropFirst($0.hasPrefix("> ") ? 2 : 1)) }
            .joined(separator: "\n")
            .trimmingCharacters(in: .whitespacesAndNewlines)
        guard !quote.isEmpty else {
            self = .written(quote: nil, text: text)
            return
        }
        self = .written(
            quote: quote,
            text: lines.dropFirst(quoted.count).joined(separator: "\n").trimmingCharacters(in: .whitespacesAndNewlines))
    }

    /// Long enough to fold behind "Show more" (the desktop's bounds).
    public static func folds(_ text: String) -> Bool {
        text.count > 1400 || text.reduce(into: 1) { if $1 == "\n" { $0 += 1 } } > 14
    }

    /// Keep in step with src/lib/continuation-prompts.ts.
    private static let notices: [(prompt: String, label: String)] = [
        ("The previous turn stopped early due to a transient provider error (rate limited or "
            + "overloaded). This is an automatic retry: review what has already been done in this "
            + "conversation, then continue the original task from where it left off. Don't redo work "
            + "that has already completed.", "Auto-retried after a transient provider error"),
        ("The previous run was interrupted by an app restart. Review the conversation and the "
            + "current workspace state, then continue the original task from where it left off. "
            + "Don't redo work that has already completed.", "Resumed after an app restart"),
    ]
}
