import Foundation

/// Foundation's inline Markdown, made to work with Chinese, Japanese and
/// Korean text.
///
/// CommonMark decides whether `**` opens or closes by the characters around
/// it, assuming words are separated by spaces. In `**注意：**我` the closing
/// run sits between punctuation and a letter, so it doesn't count as closing
/// and the asterisks show up literally. The desktop fixes this with
/// remark-cjk-friendly; here an invisible word joiner goes between the run and
/// the punctuation before parsing, and comes out again afterwards.
enum InlineMarkdown {
    private static let joiner: Character = "\u{2060}"

    static func attributed(
        _ source: String,
        options: AttributedString.MarkdownParsingOptions = .init()
    ) -> AttributedString {
        let prepared = cjkFriendly(source)
        guard var out = try? AttributedString(markdown: prepared, options: options) else {
            return AttributedString(source)
        }
        if prepared != source {
            while let i = out.characters.firstIndex(of: joiner) {
                out.characters.remove(at: i)
            }
        }
        return out
    }

    /// One line of text with inline styles only: a result such as "118. Better
    /// than predicted" keeps its number instead of reading as a list.
    static func line(_ source: String) -> AttributedString {
        attributed(source, options: .init(interpretedSyntax: .inlineOnlyPreservingWhitespace))
    }

    /// Adds a joiner beside each `*` / `~~` run that touches CJK text and that
    /// punctuation alone keeps from opening or closing.
    static func cjkFriendly(_ s: String) -> String {
        guard s.contains("*") || s.contains("~~"), s.unicodeScalars.contains(where: isCJK) else { return s }
        let c = Array(s)
        var out = ""
        var open: [String] = []
        var i = 0
        while i < c.count {
            let ch = c[i]
            if ch == "\\", i + 1 < c.count {
                out.append(ch)
                out.append(c[i + 1])
                i += 2
                continue
            }
            guard ch == "`" || ch == "*" || ch == "~" else {
                out.append(ch)
                i += 1
                continue
            }
            var end = i
            while end < c.count, c[end] == ch { end += 1 }
            let run = String(c[i..<end])
            if ch == "`" {
                // Copy a code span through untouched.
                let stop = closingBackticks(c, from: end, count: end - i) ?? end
                out += String(c[i..<stop])
                i = stop
                continue
            }
            let before = i > 0 ? c[i - 1] : " "
            let after = end < c.count ? c[end] : " "
            let touchesCJK = isCJK(before) || isCJK(after)
            if open.last == run, !before.isWhitespace {
                open.removeLast()
                if touchesCJK, isPunctuation(before), !after.isWhitespace, !isPunctuation(after) {
                    out.append(joiner)
                }
                out += run
            } else if !after.isWhitespace {
                open.append(run)
                out += run
                if touchesCJK, isPunctuation(after), !before.isWhitespace, !isPunctuation(before) {
                    out.append(joiner)
                }
            } else {
                out += run
            }
            i = end
        }
        return out
    }

    private static func closingBackticks(_ c: [Character], from start: Int, count: Int) -> Int? {
        var i = start
        while i < c.count {
            guard c[i] == "`" else { i += 1; continue }
            var end = i
            while end < c.count, c[end] == "`" { end += 1 }
            if end - i == count { return end }
            i = end
        }
        return nil
    }

    private static func isPunctuation(_ c: Character) -> Bool { c.isPunctuation || c.isSymbol }

    private static func isCJK(_ c: Character) -> Bool { c.unicodeScalars.contains(where: isCJK) }

    private static func isCJK(_ u: Unicode.Scalar) -> Bool {
        switch u.value {
        case 0x1100...0x11FF, 0x2E80...0x9FFF, 0xAC00...0xD7AF, 0xF900...0xFAFF, 0xFE30...0xFE4F,
             0xFF00...0xFFEF, 0x20000...0x3FFFF:
            return true
        default:
            return false
        }
    }
}
