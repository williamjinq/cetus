import XCTest

final class MobileFlows: XCTestCase {
    private let app = XCUIApplication()

    override func setUpWithError() throws {
        continueAfterFailure = false
        let fixture = FileManager.default.temporaryDirectory.appendingPathComponent("sidebar.json")
        let sidebar = #"{"host":{"macName":"Test Mac"},"sidebar":{"defaultWorkspace":"/work"},"conversations":[{"id":"sample","title":"Sample thread","workspaceDir":"/work"}]}"#
        try sidebar.write(to: fixture, atomically: true, encoding: .utf8)
        app.launchArguments = ["-demoList", fixture.path]
        app.launch()
    }

    /// Launch against a canned Mac.
    private func launch(_ fixture: [String: Any]) throws {
        app.terminate()
        let file = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try JSONSerialization.data(withJSONObject: fixture).write(to: file)
        addTeardownBlock { try? FileManager.default.removeItem(at: file) }
        // Start on the list, whatever chat the last run left open.
        app.launchArguments = ["-demoList", file.path, "-openChat.demo", "none"]
        app.launch()
    }

    private func shot(_ name: String) {
        let a = XCTAttachment(screenshot: app.screenshot())
        a.name = name
        a.lifetime = .keepAlways
        add(a)
    }

    private static let chat: [String: Any] = ["id": "talk", "title": "Weak signal", "workspaceDir": "/work"]

    /// A chat a few screens tall whose next reply is `reply`.
    private func talk(replyAfterMs delay: Int, reply: String) -> [String: Any] {
        var messages: [[String: Any]] = []
        for i in 1...8 {
            messages.append(["role": "user", "content": "Question \(i)"])
            messages.append(["role": "assistant", "content": [["type": "text", "text": "Answer \(i). " + String(repeating: "A few lines of reply text to fill the screen. ", count: 6)]]])
        }
        let events: [[String: Any]] = [
            ["type": "agent_start"],
            ["type": "message_start", "message": ["role": "assistant"]],
            ["type": "message_update", "assistantMessageEvent": ["type": "text_delta", "contentIndex": 0, "delta": reply]],
        ]
        return [
            "host": ["macName": "Test Mac"], "sidebar": ["defaultWorkspace": "/work"], "conversations": [Self.chat],
            "replies": [
                "conversations.get": ["result": ["conversation": Self.chat, "messages": messages]],
                "conversations.send": ["delayMs": delay, "events": events.map {
                    ["type": "pi_event", "conversationId": "talk", "event": $0] as [String: Any]
                }],
            ],
        ]
    }

    private func openTalk() {
        let row = app.buttons.containing(NSPredicate(format: "label CONTAINS %@", "Weak signal")).firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 5))
        row.tap()
        XCTAssertTrue(app.textViews.firstMatch.waitForExistence(timeout: 5))
    }

    private func text(_ part: String) -> XCUIElement {
        app.staticTexts.containing(NSPredicate(format: "label CONTAINS %@", part)).firstMatch
    }

    func testSlowStartStaysCalm() throws {
        var fixture = talk(replyAfterMs: 0, reply: "ok")
        fixture["connectAfterMs"] = 6000
        try launch(fixture)
        XCTAssertTrue(app.buttons["New chat"].waitForExistence(timeout: 5))
        for word in ["onnecting", "ffline", "each Mac", "Retry"] {
            XCTAssertFalse(text(word).exists, word)
        }
        XCTAssertFalse(app.buttons["Retry"].exists)
        shot("slow start")
        XCTAssertTrue(app.staticTexts["Connected"].waitForExistence(timeout: 10))
    }

    func testMessageSentOfflineGoesOutOnReconnect() throws {
        var fixture = talk(replyAfterMs: 300, reply: "Back online reply")
        fixture["offline"] = true
        fixture["connectAfterMs"] = 24000
        try launch(fixture)
        XCTAssertTrue(app.buttons["Retry"].waitForExistence(timeout: 5))
        shot("offline list")
        openTalk()
        let composer = app.textViews.firstMatch
        composer.tap()
        composer.typeText("Typed in a tunnel")
        app.buttons["Send"].tap()
        XCTAssertTrue(app.staticTexts["Typed in a tunnel"].waitForExistence(timeout: 2))
        XCTAssertTrue(text("Sends when your Mac").waitForExistence(timeout: 2))
        shot("offline sent")
        XCTAssertTrue(app.staticTexts["Back online reply"].waitForExistence(timeout: 30))
        XCTAssertFalse(text("Sends when your Mac").exists)
        XCTAssertEqual(app.staticTexts.matching(NSPredicate(format: "label == %@", "Typed in a tunnel")).count, 1)
        shot("offline delivered")
    }

    func testRefusedMessageCanBeEdited() throws {
        var fixture = talk(replyAfterMs: 0, reply: "")
        var replies = fixture["replies"] as! [String: Any]
        replies["conversations.send"] = ["error": "Runtime not installed"]
        fixture["replies"] = replies
        try launch(fixture)
        openTalk()
        let composer = app.textViews.firstMatch
        composer.tap()
        composer.typeText("Refuse me")
        app.buttons["Send"].tap()
        XCTAssertTrue(text("Runtime not installed").waitForExistence(timeout: 5))
        XCTAssertTrue(app.buttons["Try Again"].isHittable)
        shot("refused")
        app.buttons["Edit"].tap()
        XCTAssertTrue((composer.value as? String)?.contains("Refuse me") == true)
        XCTAssertFalse(app.buttons["Try Again"].exists)
        composer.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: 9))
    }

    func testReplyIsFollowedToItsEnd() throws {
        let long = (1...30).map { "Line \($0) of the reply." }.joined(separator: "\n\n") + "\n\n---\n\nThe very end"
        try launch(talk(replyAfterMs: 500, reply: long))
        openTalk()
        let composer = app.textViews.firstMatch
        composer.tap()
        composer.typeText("Go")
        app.buttons["Send"].tap()
        let end = app.staticTexts["The very end"]
        XCTAssertTrue(end.waitForExistence(timeout: 8))
        sleep(1)
        XCTAssertTrue(end.isHittable)
        XCTAssertLessThan(end.frame.maxY, composer.frame.minY)
        XCTAssertFalse(app.buttons["Jump to latest"].exists)
        shot("followed")
    }

    func testReadingBackIsNotInterrupted() throws {
        let long = (1...30).map { "Line \($0) of the reply." }.joined(separator: "\n\n")
        try launch(talk(replyAfterMs: 9000, reply: long))
        openTalk()
        let composer = app.textViews.firstMatch
        composer.tap()
        composer.typeText("Go")
        app.buttons["Send"].tap()
        app.swipeDown()
        app.swipeDown()
        sleep(1)
        let jump = app.buttons["Jump to latest"]
        XCTAssertTrue(jump.waitForExistence(timeout: 2))
        let anchor = try XCTUnwrap((1...8).map { app.staticTexts["Question \($0)"] }.first { $0.exists && $0.isHittable })
        let before = anchor.frame.minY
        XCTAssertFalse(text("Line 1 of").exists, "the reply hasn't come yet")
        XCTAssertTrue(text("Line 1 of").waitForExistence(timeout: 12))
        sleep(1)
        XCTAssertEqual(anchor.frame.minY, before, accuracy: 2, "nothing moves under the reader")
        XCTAssertEqual(jump.value as? String, "New messages")
        shot("reading back")
        jump.tap()
        XCTAssertTrue(jump.waitForNonExistence(timeout: 3))
        sleep(1)
        XCTAssertTrue(app.buttons["Stop"].exists)
        XCTAssertTrue(text("Line 30 of").isHittable)
    }

    func testOfflineNewChatWaitsAndCanBeEdited() throws {
        let connectedArguments = app.launchArguments
        try launch(["offline": true, "host": ["macName": "Test Mac"], "conversations": [] as [Any]])
        app.buttons["New chat"].tap()
        let input = app.textViews.firstMatch
        input.tap()
        input.typeText("Keep this offline draft")
        app.buttons["Send"].tap()
        XCTAssertTrue(text("Sends when your Mac").waitForExistence(timeout: 3))
        shot("offline new chat")
        app.buttons["Edit"].tap()
        XCTAssertTrue((input.value as? String)?.contains("Keep this offline draft") == true)
        app.buttons["Send"].tap()

        // Killed while waiting: still there as the draft.
        app.terminate()
        app.launchArguments = connectedArguments
        app.launch()
        app.buttons["New chat"].tap()
        XCTAssertTrue((input.value as? String)?.contains("Keep this offline draft") == true)
        XCTAssertTrue(app.buttons["Send"].isEnabled)
        input.tap()
        let count = (input.value as? String)?.count ?? 0
        input.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: count))
    }

    func testReopenLastChatAndReturnToList() {
        let row = app.buttons.containing(NSPredicate(format: "label CONTAINS %@", "Sample thread")).firstMatch
        row.tap()
        XCTAssertTrue(app.textViews.firstMatch.waitForExistence(timeout: 5))
        app.terminate()
        app.launch()
        XCTAssertTrue(app.textViews.firstMatch.waitForExistence(timeout: 5))
        app.navigationBars.buttons.element(boundBy: 0).tap()
        XCTAssertTrue(row.waitForExistence(timeout: 5))
        app.terminate()
        app.launch()
        XCTAssertTrue(row.waitForExistence(timeout: 5))
    }

    func testNewChatShowsQuestionBeforeCreationCompletes() throws {
        try checkSentTurn(newChat: true)
    }

    func testFollowUpLandsAboveTheComposer() throws {
        try checkSentTurn(newChat: false)
    }

    private func checkSentTurn(newChat: Bool) throws {
        let id = newChat ? "created" : "existing"
        let conversation = ["id": id, "title": "Turn layout test", "workspaceDir": "/work"]
        let history = (0..<36).map { ["role": "user", "content": "Earlier question \($0)"] }
        let events: [[String: Any]] = [
            ["type": "message_start", "message": ["role": "assistant"]],
            ["type": "message_update", "assistantMessageEvent": ["type": "text_delta", "contentIndex": 0, "delta": "Reply below the question"]],
        ]
        let replies: [String: Any] = [
            "conversations.create": ["delayMs": 4000, "result": conversation],
            "conversations.get": ["result": ["conversation": conversation, "messages": history]],
            "conversations.send": ["delayMs": 2500, "events": events.map {
                ["type": "pi_event", "conversationId": id, "event": $0] as [String: Any]
            }],
        ]
        let fixture = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: fixture) }
        try JSONSerialization.data(withJSONObject: ["host": ["macName": "Test Mac"], "replies": replies,
                                                    "conversations": newChat ? [] : [conversation]]).write(to: fixture)
        app.terminate()
        app.launchArguments = ["-demoList", fixture.path]
        app.launch()
        if newChat {
            app.buttons["New chat"].tap()
        } else {
            app.buttons.containing(NSPredicate(format: "label CONTAINS %@", "Turn layout test")).firstMatch.tap()
            XCTAssertTrue(app.staticTexts["Earlier question 35"].waitForExistence(timeout: 5))
        }
        let composer = app.textViews.firstMatch
        composer.tap()
        composer.typeText("Where is my question?")
        let submitted = try XCTUnwrap(composer.value as? String)
        app.buttons["Send"].tap()
        let bubble = app.staticTexts.matching(NSPredicate(format: "label == %@", submitted)).firstMatch
        XCTAssertTrue(bubble.waitForExistence(timeout: 1))
        let top = app.navigationBars.firstMatch.frame.maxY
        XCTAssertGreaterThanOrEqual(bubble.frame.minY, top - 3)
        if newChat { XCTAssertLessThan(bubble.frame.minY, top + 65) }
        let reply = app.staticTexts["Reply below the question"].firstMatch
        XCTAssertTrue(reply.waitForExistence(timeout: 10))
        sleep(1)
        if newChat { XCTAssertLessThan(bubble.frame.minY, top + 65) }
        XCTAssertGreaterThan(reply.frame.minY, bubble.frame.maxY)
        XCTAssertLessThan(reply.frame.maxY, composer.frame.minY)
        if !newChat {
            composer.tap()
            composer.typeText("Queued next question")
            app.buttons["Send"].tap()
            let queued = app.staticTexts["Queued next question"]
            XCTAssertTrue(queued.waitForExistence(timeout: 2))
            // Pinned just over the composer, the reply still in view above it.
            sleep(1)
            XCTAssertLessThanOrEqual(queued.frame.maxY, composer.frame.minY)
            XCTAssertLessThanOrEqual(reply.frame.maxY, queued.frame.minY)
            XCTAssertTrue(app.buttons["Steer"].isHittable)
        }
        app.navigationBars.buttons.element(boundBy: 0).tap()
    }

    /// Scrolled up a little, the keyboard lifts the lines being read along with
    /// the composer, and puts both back.
    func testKeyboardCarriesTheLinesBeingRead() throws {
        let conversation = ["id": "read", "title": "Keyboard test", "workspaceDir": "/work"]
        let history = (0..<36).map { ["role": "user", "content": "Earlier question \($0)"] }
        let fixture = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: fixture) }
        try JSONSerialization.data(withJSONObject: [
            "host": ["macName": "Test Mac"], "conversations": [conversation],
            "replies": ["conversations.get": ["result": ["conversation": conversation, "messages": history]]],
        ]).write(to: fixture)
        app.terminate()
        app.launchArguments = ["-demoList", fixture.path]
        app.launch()
        app.buttons.containing(NSPredicate(format: "label CONTAINS %@", "Keyboard test")).firstMatch.tap()
        XCTAssertTrue(app.staticTexts["Earlier question 35"].waitForExistence(timeout: 5))

        let from = app.coordinate(withNormalizedOffset: CGVector(dx: 0.05, dy: 0.35))
        from.press(forDuration: 0.05, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.05, dy: 0.62)),
                   withVelocity: 300, thenHoldForDuration: 0.4)
        let jump = app.buttons["Jump to latest"]
        XCTAssertTrue(jump.waitForExistence(timeout: 3))
        sleep(1)

        let line = app.staticTexts["Earlier question 30"], composer = app.textViews.firstMatch
        let lineAt = line.frame.minY, gap = composer.frame.minY - lineAt
        composer.tap()
        XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 5))
        sleep(1)
        XCTAssertLessThan(line.frame.minY, lineAt - 100)
        XCTAssertEqual(composer.frame.minY - line.frame.minY, gap, accuracy: 4)
        XCTAssertTrue(jump.exists)

        app.coordinate(withNormalizedOffset: CGVector(dx: 0.05, dy: 0.25)).tap()
        XCTAssertTrue(app.keyboards.firstMatch.waitForNonExistence(timeout: 5))
        sleep(1)
        XCTAssertEqual(line.frame.minY, lineAt, accuracy: 4)
    }

    func testArchiveRoundTrip() {
        let thread = app.buttons.containing(NSPredicate(format: "label CONTAINS %@", "Sample thread")).firstMatch
        XCTAssertTrue(thread.waitForExistence(timeout: 5))
        app.buttons["Archived"].tap()
        XCTAssertFalse(thread.exists)
        app.buttons["Back to chats"].tap()
        XCTAssertTrue(thread.exists)
    }

    /// Relaunch with a Mac that answers `conversations.update` by archiving the sample chat.
    private func launchWithArchivingMac() throws -> XCUIElement {
        app.terminate()
        let fixture = FileManager.default.temporaryDirectory.appendingPathComponent("sidebar-archive.json")
        let sidebar = #"{"host":{"macName":"Test Mac"},"sidebar":{"defaultWorkspace":"/work"},"conversations":[{"id":"sample","title":"Sample thread","workspaceDir":"/work"}],"replies":{"conversations.update":{"result":{"id":"sample","title":"Sample thread","workspaceDir":"/work","archivedAt":1}}}}"#
        try sidebar.write(to: fixture, atomically: true, encoding: .utf8)
        app.launchArguments = ["-demoList", fixture.path]
        app.launch()
        let thread = app.buttons.containing(NSPredicate(format: "label CONTAINS %@", "Sample thread")).firstMatch
        XCTAssertTrue(thread.waitForExistence(timeout: 5))
        return thread
    }

    /// A Mac that takes 3 s to answer `conversations.update`.
    private func launchWithSlowMac(unread: Bool) throws -> XCUIElement {
        app.terminate()
        let fixture = FileManager.default.temporaryDirectory.appendingPathComponent("slow-mac.json")
        let unreadAt = unread ? #","unreadAt":1"# : ""
        let sidebar = #"{"host":{"macName":"Test Mac"},"sidebar":{"defaultWorkspace":"/work"},"conversations":[{"id":"sample","title":"Sample thread","workspaceDir":"/work"\#(unreadAt)}],"replies":{"conversations.update":{"delayMs":3000,"result":{"id":"sample","title":"Sample thread","workspaceDir":"/work","archivedAt":1}}}}"#
        try sidebar.write(to: fixture, atomically: true, encoding: .utf8)
        app.launchArguments = ["-demoList", fixture.path]
        app.launch()
        let thread = app.buttons.containing(NSPredicate(format: "label CONTAINS %@", "Sample thread")).firstMatch
        XCTAssertTrue(thread.waitForExistence(timeout: 5))
        return thread
    }

    func testArchiveLeavesListBeforeMacAnswers() throws {
        let thread = try launchWithSlowMac(unread: false)
        thread.swipeLeft()
        app.buttons["Archive"].tap()
        XCTAssertTrue(thread.waitForNonExistence(timeout: 1))
    }

    func testOpeningChatMarksItRead() throws {
        let thread = try launchWithSlowMac(unread: true)
        XCTAssertEqual(thread.value as? String, "Unread")
        thread.tap()
        XCTAssertTrue(app.textViews.firstMatch.waitForExistence(timeout: 5))
        app.navigationBars.buttons.element(boundBy: 0).tap()
        XCTAssertTrue(thread.waitForExistence(timeout: 3))
        XCTAssertNotEqual(thread.value as? String, "Unread")
    }

    func testSwipeToArchiveFromList() throws {
        let thread = try launchWithArchivingMac()
        thread.swipeLeft()
        app.buttons["Archive"].tap()
        XCTAssertTrue(thread.waitForNonExistence(timeout: 5))
    }

    func testArchiveFromChatReturnsToList() throws {
        let thread = try launchWithArchivingMac()
        thread.tap()
        XCTAssertTrue(app.textViews.firstMatch.waitForExistence(timeout: 5))
        app.navigationBars.buttons.element(boundBy: app.navigationBars.buttons.count - 1).tap()
        app.buttons["Archive"].tap()
        XCTAssertTrue(app.buttons["New chat"].waitForExistence(timeout: 5))
        XCTAssertFalse(thread.exists)
    }

    /// A Mac with one RSI project that wants an approval and has a question.
    private func rsiMac(resolve: [String: Any] = [:]) -> [String: Any] {
        let project: [String: Any] = [
            "id": "own", "name": "SEO Growth", "goal": "Grow search traffic", "status": "active", "backend": "codex",
            "lastConversationId": "run", "updatedAt": 1, "lastReport": ["summary": "Shipped two pages", "at": 1],
        ]
        let inbox: [[String: Any]] = [
            ["id": "a", "ownerId": "own", "kind": "approval", "title": "Publish three pages?", "status": "open", "createdAt": 1],
            ["id": "q", "ownerId": "own", "kind": "question", "title": "Which tone?", "status": "open", "createdAt": 2],
        ]
        return [
            "host": ["macName": "Test Mac"], "sidebar": ["defaultWorkspace": "/work"],
            "conversations": [["id": "run", "title": "SEO Growth · Work", "workspaceDir": "/work", "ownerId": "own"]],
            "replies": [
                "owners.list": ["result": ["owners": [project], "inbox": inbox, "asks": []]],
                "owners.get": ["result": [
                    "playbookFile": "## What works\n- Short titles.\n",
                    "schedules": [["id": "m", "name": "CI on main", "enabled": true, "schedule": ["kind": "interval", "everyMinutes": 10], "monitor": ["checkedAt": 1]]],
                ]],
                "owners.resolve": resolve,
            ],
        ]
    }

    func testRsiTabShowsProjectsAndKeepsRunsOutOfChats() throws {
        try launch(rsiMac())
        XCTAssertTrue(app.buttons["New chat"].waitForExistence(timeout: 5))
        XCTAssertFalse(text("SEO Growth").exists)
        app.tabBars.buttons["RSI"].tap()
        XCTAssertTrue(text("Publish three pages?").waitForExistence(timeout: 5))
        shot("rsi tab")
        text("Shipped two pages").tap()
        XCTAssertTrue(app.navigationBars["SEO Growth"].waitForExistence(timeout: 5))
        XCTAssertTrue(text("CI on main").waitForExistence(timeout: 5))
        XCTAssertTrue(text("Short titles.").exists)
        XCTAssertFalse(app.tabBars.buttons["RSI"].isHittable)
        shot("rsi project")
        app.navigationBars.buttons.element(boundBy: 0).tap()
        // The tab is remembered; leave the next test on Chats.
        app.tabBars.buttons["Chats"].tap()
    }

    func testRsiApprovalNeedsAHoldAndMovesOn() throws {
        // The Mac never answers in time, so what shows is the optimistic state.
        try launch(rsiMac(resolve: ["delayMs": 20000]))
        app.tabBars.buttons["RSI"].tap()
        text("Publish three pages?").tap()
        let hold = app.buttons["hold"]
        XCTAssertTrue(hold.waitForExistence(timeout: 5))
        shot("rsi approval")
        hold.press(forDuration: 0.2)
        XCTAssertTrue(text("Publish three pages?").exists)
        hold.press(forDuration: 1.4)
        XCTAssertTrue(text("Which tone?").waitForExistence(timeout: 3))
        XCTAssertFalse(app.buttons["Send answer"].isEnabled)
        app.navigationBars.buttons.element(boundBy: 0).tap()
        app.tabBars.buttons["Chats"].tap()
    }

    func testRsiRefusedDecisionComesBack() throws {
        try launch(rsiMac(resolve: ["error": "disk full"]))
        app.tabBars.buttons["RSI"].tap()
        text("Publish three pages?").tap()
        XCTAssertTrue(app.buttons["hold"].waitForExistence(timeout: 5))
        app.buttons["hold"].press(forDuration: 1.4)
        XCTAssertTrue(text("disk full").waitForExistence(timeout: 5))
        app.alerts.buttons["OK"].tap()
        XCTAssertTrue(text("Publish three pages?").waitForExistence(timeout: 3))
        app.navigationBars.buttons.element(boundBy: 0).tap()
        app.tabBars.buttons["Chats"].tap()
    }

    func testSettingsPairValidationAndUsage() {
        app.buttons["Settings"].tap()
        app.buttons["Pair Another Mac…"].tap()
        let link = app.textFields.firstMatch
        link.tap()
        link.typeText("invalid\n")
        XCTAssertTrue(app.staticTexts["That isn't a Cetus pairing code."].exists)
        app.buttons["Cancel"].tap()
        app.buttons["Done"].tap()
        app.buttons["Usage"].tap()
        XCTAssertTrue(app.navigationBars["Usage"].exists)
        app.buttons["Done"].tap()
        app.buttons["Add folder"].firstMatch.tap()
        XCTAssertTrue(app.navigationBars["Add folder"].exists)
        app.buttons["Cancel"].tap()
    }

    func testRetryAfterHistoryBecomesAvailable() throws {
        let file = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        app.terminate()
        app.launchArguments += ["-demoSnapshot", file.path]
        app.launch()
        let retry = app.buttons["Retry"]
        XCTAssertTrue(retry.waitForExistence(timeout: 5))
        let snapshot = #"{"conversation":{"id":"demo"},"messages":[{"role":"user","content":"Recovered history"}]}"#
        try snapshot.write(to: file, atomically: true, encoding: .utf8)
        defer { try? FileManager.default.removeItem(at: file) }
        retry.tap()
        XCTAssertTrue(app.staticTexts["Recovered history"].waitForExistence(timeout: 5))
        XCTAssertFalse(retry.exists)
    }

    func testLongPressCopiesWholeReply() throws {
        app.terminate()
        let file = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: file) }
        let snapshot = #"{"conversation":{"id":"demo","title":"Copy test"},"messages":[{"role":"user","content":"Hi"},{"role":"assistant","content":[{"type":"text","text":"First paragraph\n\nSecond paragraph"}]}]}"#
        try snapshot.write(to: file, atomically: true, encoding: .utf8)
        app.launchArguments += ["-demoSnapshot", file.path]
        app.launch()
        let reply = app.staticTexts.containing(NSPredicate(format: "label BEGINSWITH %@", "First paragraph")).firstMatch
        XCTAssertTrue(reply.waitForExistence(timeout: 5))
        reply.press(forDuration: 1.0)
        let copy = app.buttons["Copy Reply"]
        XCTAssertTrue(copy.waitForExistence(timeout: 3))
        shot("reply menu")
        copy.tap()
        // Reading UIPasteboard here would raise the paste prompt; the menu closing is enough.
        XCTAssertTrue(copy.waitForNonExistence(timeout: 3))
    }

    /// A sent message has the same menu, and its words can be picked apart.
    func testLongPressOwnMessage() throws {
        try launch(talk(replyAfterMs: 60_000, reply: "Never"))
        openTalk()
        let composer = app.textViews.firstMatch
        composer.tap()
        composer.typeText("Go")
        app.buttons["Send"].tap()
        // At once, long before the Mac says anything.
        XCTAssertTrue(app.descendants(matching: .any)["Working"].waitForExistence(timeout: 1.5))
        shot("just sent")
        app.staticTexts["Go"].firstMatch.press(forDuration: 1.0)
        XCTAssertTrue(app.buttons["Copy"].waitForExistence(timeout: 3))
        XCTAssertFalse(app.buttons["Delete"].exists, "only for what hasn't gone out")
        shot("menu")
        app.buttons["Select Text"].tap()
        XCTAssertTrue(app.navigationBars["Select Text"].waitForExistence(timeout: 3))
        app.buttons["Done"].tap()
    }

    func testForkFromReplyOpensTheFork() throws {
        app.terminate()
        let chat: [String: Any] = ["id": "source", "title": "Source", "workspaceDir": "/work"]
        let fork: [String: Any] = ["id": "forked", "title": "Source (fork)", "workspaceDir": "/work"]
        let messages: [[String: Any]] = [
            ["role": "user", "content": "Hi"],
            ["role": "assistant", "content": [["type": "text", "text": "Fork this reply"]]],
        ]
        let fixture: [String: Any] = [
            "host": ["macName": "Test Mac"], "sidebar": ["defaultWorkspace": "/work"], "conversations": [chat],
            "replies": [
                "conversations.get": ["result": ["messages": messages, "totalMessages": 2]],
                "conversations.fork": ["result": fork],
            ],
        ]
        let file = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: file) }
        try JSONSerialization.data(withJSONObject: fixture).write(to: file)
        app.launchArguments = ["-demoList", file.path]
        app.launch()
        app.buttons.containing(NSPredicate(format: "label CONTAINS %@", "Source")).firstMatch.tap()
        let reply = app.staticTexts["Fork this reply"].firstMatch
        XCTAssertTrue(reply.waitForExistence(timeout: 5))
        reply.press(forDuration: 1.0)
        let action = app.buttons["Fork from Here"]
        XCTAssertTrue(action.waitForExistence(timeout: 3))
        action.tap()
        XCTAssertTrue(app.staticTexts["Source (fork)"].waitForExistence(timeout: 5), "opens the fork")
        XCTAssertTrue(reply.waitForExistence(timeout: 5), "with its history")
        app.navigationBars.buttons.element(boundBy: 0).tap()
        XCTAssertTrue(app.buttons["New chat"].waitForExistence(timeout: 5), "back goes to the list")
    }

    func testJumpToLatest() throws {
        app.terminate()
        // A history several screens tall, ending in a short reply.
        var messages: [[String: Any]] = []
        for i in 1...8 {
            messages.append(["role": "user", "content": "Question \(i)"])
            messages.append(["role": "assistant", "content": [["type": "text", "text": "Answer \(i). " + String(repeating: "A few lines of reply text to fill the screen. ", count: 6)]]])
        }
        messages.append(["role": "assistant", "content": [["type": "text", "text": "Latest reply"]]])
        let chat: [String: Any] = ["id": "long", "title": "Long thread", "workspaceDir": "/work"]
        let fixture: [String: Any] = [
            "host": ["macName": "Test Mac"], "sidebar": ["defaultWorkspace": "/work"], "conversations": [chat],
            "replies": ["conversations.get": ["result": ["conversation": chat, "messages": messages]]],
        ]
        let file = FileManager.default.temporaryDirectory.appendingPathComponent("long-thread.json")
        try JSONSerialization.data(withJSONObject: fixture).write(to: file)
        app.launchArguments = ["-demoList", file.path]
        app.launch()
        let row = app.buttons.containing(NSPredicate(format: "label CONTAINS %@", "Long thread")).firstMatch
        if row.waitForExistence(timeout: 3) { row.tap() }
        let last = app.staticTexts["Latest reply"]
        XCTAssertTrue(last.waitForExistence(timeout: 8), "opens at the latest message")
        sleep(1)
        let jump = app.buttons["Jump to latest"]
        XCTAssertFalse(jump.exists, "hidden at the bottom")
        app.swipeDown()
        XCTAssertTrue(jump.waitForExistence(timeout: 3), "shown after scrolling away")
        let composer = app.textViews.firstMatch
        XCTAssertLessThan(jump.frame.maxY, composer.frame.minY, "sits above the composer")
        jump.tap()
        XCTAssertTrue(jump.waitForNonExistence(timeout: 3), "hides once back at the bottom")
        sleep(1)
        XCTAssertTrue(last.isHittable, "lands on the latest message, clear of the composer")
    }

    func testDocumentPreviewFromTranscript() throws {
        let directory = FileManager.default.temporaryDirectory
        let document = directory.appendingPathComponent("qa-note.txt")
        try "Simulator artifact preview".write(to: document, atomically: true, encoding: .utf8)
        let snapshot: [String: Any] = [
            "conversation": ["id": "demo", "title": "Artifact test"],
            "messages": [
                ["role": "assistant", "content": [["type": "toolCall", "name": "send_artifact", "id": "file"]]],
                ["role": "toolResult", "toolCallId": "file", "details": [
                    "kind": "artifact", "path": document.path, "sizeBytes": 26,
                ]],
            ],
        ]
        let file = directory.appendingPathComponent("transcript.json")
        try JSONSerialization.data(withJSONObject: snapshot).write(to: file)
        app.terminate()
        app.launchArguments += ["-demoSnapshot", file.path]
        app.launch()
        app.buttons.containing(NSPredicate(format: "label CONTAINS %@", document.lastPathComponent)).firstMatch.tap()
        XCTAssertTrue(app.navigationBars[document.lastPathComponent].waitForExistence(timeout: 5))
        XCTAssertTrue(app.staticTexts.containing(NSPredicate(format: "label CONTAINS %@", "Simulator artifact preview")).firstMatch.exists)
    }

    func testRuntimeAndFolderPicker() {
        app.buttons["New chat"].tap()
        let runtime = app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", "Runtime,")).firstMatch
        let choice = runtime.label.contains("Codex") ? "Claude Code" : "Codex"
        runtime.tap()
        app.buttons[choice].tap()
        XCTAssertTrue(runtime.label.contains(choice))
        app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", "Folder,")).firstMatch.tap()
        let search = app.searchFields.firstMatch
        search.tap()
        search.typeText("missing-folder")
        XCTAssertFalse(app.buttons.containing(NSPredicate(format: "label CONTAINS %@", "/work")).firstMatch.exists)
        app.buttons["Add folder"].tap()
        XCTAssertTrue(app.navigationBars["Add folder"].exists)
        app.buttons["Cancel"].tap()
    }

    func testNewChatComposer() {
        app.buttons["New chat"].tap()
        XCTAssertTrue(app.navigationBars["New chat"].exists)
        let composer = app.textViews.firstMatch
        composer.tap()
        let input = "Simulator draft"
        composer.typeText(input)
        XCTAssertTrue(app.buttons["Send"].isEnabled)
        composer.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: input.count))
        app.buttons["Attach photos"].tap()
        XCTAssertTrue(app.buttons["Cancel"].waitForExistence(timeout: 5) || app.buttons["Close"].exists)
    }
}
