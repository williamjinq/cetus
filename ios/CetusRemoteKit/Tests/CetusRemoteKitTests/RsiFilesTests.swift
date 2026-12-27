import XCTest
@testable import CetusRemoteKit

/// The same files as src/lib/owner-method.test.js, so both readers agree.
final class RsiFilesTests: XCTestCase {
    private let method = """
    # Method

    ## Rules

    1. Prefer the experiment that gives an answer
       soonest.
    2. Compare with untouched pages.

    ## On trial

    - New rule: Pick comparison pages first.
    - Replaces: No written rule. I used the same pages.
    - Why: No answer last time.
    - Measure, and its value now: 1 of 8
    - Started / check on: 2026-12-21 / 2027-01-25

    ## History

    <!-- - 2020-01-01 kept: template -->
    - 2026-10-26 reverted: Look every day.
      - Evidence: Nothing moved.
    - 2026-10-19 kept: Compare with untouched pages.
      - Replaced: Look at the total.
      - Evidence: The total fell while the changed pages gained: 5%.
    """

    func testMethod() {
        let m = RsiFiles.method(method)
        XCTAssertEqual(m.rules, ["Prefer the experiment that gives an answer soonest.", "Compare with untouched pages."])
        XCTAssertEqual(m.trial?.rule, "Pick comparison pages first.")
        XCTAssertEqual(m.trial?.measure, "1 of 8")
        XCTAssertEqual(m.trial?.checkOn, "2027-01-25")
        XCTAssertEqual(m.history.map(\.outcome), [.kept, .reverted])
        XCTAssertEqual(m.history[0].evidence, "The total fell while the changed pages gained: 5%.")
    }

    func testFreshFilesAreEmpty() {
        let m = RsiFiles.method("# Method\n\n## Rules\n\n1. One.\n\n## On trial\n\nNone.\n\n```\n- New rule:\n- Started: YYYY-MM-DD\n```\n\n## History\n\nNewest last.\n")
        XCTAssertEqual(m, RsiMethod(rules: ["One."], trial: nil, history: []))
    }

    func testLessons() {
        let lessons = RsiFiles.lessons("""
        # Playbook

        ## Current focus
        - Not a lesson

        ## What works
        - Reproduce first.
        - Fix one thing
          per PR.

        ## What doesn't work
        - Polling by hand.
        """)
        XCTAssertEqual(lessons, [
            .init(works: true, text: "Reproduce first."), .init(works: true, text: "Fix one thing per PR."),
            .init(works: false, text: "Polling by hand."),
        ])
        XCTAssertEqual(RsiFiles.lessons("## What works\n\n## What does not work\n"), [])
    }

    func testWakesPutMonitorsLastAndSkipSpentOnes() {
        let r = RsiRecord(["schedules": [
            ["id": "m", "name": "CI", "enabled": true, "nextRunAt": 5, "schedule": ["kind": "interval", "everyMinutes": 10],
             "monitor": ["checkedAt": 4000, "wokeAt": .null, "failing": false]],
            ["id": "late", "name": "Review", "enabled": true, "nextRunAt": 90, "schedule": ["kind": "daily", "time": "09:00"], "monitor": .null],
            ["id": "soon", "name": "Look again", "enabled": true, "nextRunAt": 50, "schedule": ["kind": "once", "atMs": 50]],
            ["id": "spent", "name": "Done", "enabled": false, "schedule": ["kind": "once", "atMs": 1]],
        ]])
        XCTAssertEqual(r.wakes.map(\.id), ["soon", "late", "m"])
        XCTAssertEqual(r.wakes[2].when, "Every 10 minutes")
        XCTAssertEqual(r.wakes[2].monitor, .init(checkedAt: Date(timeIntervalSince1970: 4), wokeAt: nil, failing: false))
    }

    func testRecordLeadsWithTheNorthStar() {
        let point = { (ts: Int, name: String, v: Double) -> JSON in ["ts": .number(Double(ts)), "name": .string(name), "value": .number(v)] }
        let r = RsiRecord([
            "goalFile": "# Goal\n\n## North-star metric\n\nWeekly organic_clicks from search.\n",
            "metrics": .array([point(2, "pages", 4), point(1, "prediction_hit_rate", 0.5), point(5, "organic_clicks", 30), point(3, "organic_clicks", 20)]),
        ])
        XCTAssertEqual(r.metrics.map(\.name), ["organic_clicks", "pages"])
        XCTAssertEqual(r.metrics[0].points.map(\.value), [20, 30])
        XCTAssertTrue(RsiRecord(["metrics": .array([point(1, "prediction_hit_rate", 1)])]).metrics.isEmpty)
    }

    func testCharterSchedules() {
        let item = RsiInboxItem([
            "id": "i", "ownerId": "o", "kind": "charter",
            "payload": ["schedules": [
                ["name": "Daily work", "schedule": ["kind": "daily", "time": "09:30", "weekdays": [1, 2, 3, 4, 5]]],
                ["name": "Check", "schedule": ["kind": "interval", "everyMinutes": 120], "check": "scripts/ci.sh"],
            ]],
        ])
        XCTAssertEqual(item?.schedules.map(\.when), ["Weekdays at 09:30", "Every 2 hours"])
        XCTAssertEqual(item?.schedules.map(\.watches), [false, true])
        XCTAssertEqual(item?.isDecision, true)
    }
}
