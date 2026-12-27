import XCTest
@testable import CetusRemoteKit

final class TimelineIdTests: XCTestCase {
    private func snapshot(_ pairs: [(String, String)], total: Int? = nil) -> JSON {
        let messages: [JSON] = pairs.flatMap { q, a -> [JSON] in
            [["role": "user", "content": .string(q)],
             ["role": "assistant", "content": [["type": "text", "text": .string(a)]]]]
        }
        return ["messages": .array(messages), "totalMessages": .number(Double(total ?? messages.count))]
    }

    private func allIds(_ t: ChatTimeline) -> [Int] {
        t.messages.flatMap { [$0.id] + $0.blocks.map(\.id) }
    }

    func testReloadAfterALiveTurnKeepsRows() {
        var live = ChatTimeline(snapshot: snapshot([("one", "1")]))
        live.appendUser("two", images: [])
        _ = live.apply(["type": "message_start", "message": ["role": "assistant"]])
        _ = live.apply(["type": "message_update", "assistantMessageEvent": ["type": "text_delta", "contentIndex": 0, "delta": "2"]])
        var fresh = ChatTimeline(snapshot: snapshot([("one", "1"), ("two", "2")]))
        fresh.adoptIds(from: live)
        XCTAssertEqual(fresh.items(running: false).map(\.id), live.items(running: false).map(\.id))
        guard case .assistant(let a) = fresh.items(running: false).last, case .assistant(let b) = live.items(running: false).last
        else { return XCTFail("no reply row") }
        XCTAssertEqual(a.segments.map(\.id), b.segments.map(\.id))
        XCTAssertEqual(Set(allIds(fresh)).count, allIds(fresh).count)
    }

    func testUserPromptReadsLikeTheDesktop() {
        XCTAssertEqual(UserPrompt("hi\n> not a lead"), .written(quote: nil, text: "hi\n> not a lead"))
        XCTAssertEqual(UserPrompt("> one\n> two\n\nand this?"), .written(quote: "one\ntwo", text: "and this?"))
        XCTAssertEqual(UserPrompt(">nospace"), .written(quote: nil, text: ">nospace"))
        guard case .continuation = UserPrompt(
            "The previous run was interrupted by an app restart. Review the conversation and the current workspace state, then continue the original task from where it left off. Don't redo work that has already completed.")
        else { return XCTFail("shown as the user's words") }
        XCTAssertFalse(UserPrompt.folds(String(repeating: "a", count: 1400)))
        XCTAssertTrue(UserPrompt.folds(String(repeating: "a\n", count: 14)))
    }

    func testMessagesKeepTheirTime() {
        let t = ChatTimeline(snapshot: ["messages": [
            ["role": "user", "content": "q", "timestamp": 1_000_000], ["role": "assistant", "content": "a", "timestamp": 2_000_000],
        ]])
        XCTAssertEqual(t.messages.first?.createdAt, Date(timeIntervalSince1970: 1000))
        guard case .assistant(let turn) = t.items(running: false).last else { return XCTFail("no reply") }
        XCTAssertEqual(turn.createdAt, Date(timeIntervalSince1970: 2000))
    }

    func testMovedTailAndNewTurnsStayUnique() {
        let old = ChatTimeline(snapshot: snapshot([("a", "1"), ("ok", "2"), ("ok", "3")]))
        var fresh = ChatTimeline(snapshot: snapshot([("ok", "2"), ("ok", "3"), ("new", "4")], total: 8))
        fresh.adoptIds(from: old)
        let ids = fresh.items(running: false).map(\.id)
        XCTAssertEqual(Array(ids.prefix(4)), Array(old.items(running: false).map(\.id).suffix(4)))
        XCTAssertEqual(Set(allIds(fresh)).count, allIds(fresh).count)
        fresh.appendUser("next", images: [])
        XCTAssertEqual(Set(allIds(fresh)).count, allIds(fresh).count)
    }

    func testUnrelatedHistorySharesNothing() {
        let old = ChatTimeline(snapshot: snapshot([("a", "1")]))
        var fresh = ChatTimeline(snapshot: snapshot([("b", "1")]))
        fresh.adoptIds(from: old)
        XCTAssertTrue(Set(allIds(old)).isDisjoint(with: allIds(fresh)))
    }

    func testUnsentEchoIsTakenBack() {
        var t = ChatTimeline(snapshot: snapshot([("a", "1")]))
        t.appendUser("lost", images: [])
        XCTAssertEqual(t.lastUserText, "lost")
        t.removeMessage(t.messages.last!.id, running: false)
        XCTAssertEqual(t.lastUserText, "a")
        XCTAssertFalse(t.running)
    }
}
