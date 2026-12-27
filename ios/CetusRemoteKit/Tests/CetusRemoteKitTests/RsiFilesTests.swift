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
        XCTAssertEqual(RsiFiles.bets("# Experiments\n\n```\n## <short name> — <status: running | won | lost | inconclusive>\n- Hypothesis:\n```\n"), [])
    }

    func testBets() {
        let bets = RsiFiles.bets("""
        # Experiments

        ## Shorter titles — won
        - Metric + predicted move: clicks +10%
        - Check on: 2026-11-01
        - Result: +14%

        ## FAQ blocks (lost)
        - Result: no move

        ## 中文标题 — status: running
        - Metric + predicted move: 点击 +5%
        - Check on: 2027-01-03
        """)
        XCTAssertEqual(bets.map(\.name), ["中文标题", "FAQ blocks", "Shorter titles"])
        XCTAssertEqual(bets.map(\.status), [.running, .lost, .won])
        XCTAssertEqual(bets[0].checkOn, "2027-01-03")
        XCTAssertEqual(bets[0].prediction, "点击 +5%")
        XCTAssertEqual(bets[2].result, "+14%")
    }

    func testRecordLeadsWithTheNorthStar() {
        let point = { (ts: Int, name: String, v: Double) -> JSON in ["ts": .number(Double(ts)), "name": .string(name), "value": .number(v)] }
        let r = RsiRecord([
            "goalFile": "# Goal\n\n## North-star metric\n\nWeekly organic_clicks from search.\n",
            "metrics": .array([point(2, "pages", 4), point(1, "prediction_hit_rate", 0.5), point(5, "organic_clicks", 30), point(3, "organic_clicks", 20)]),
            "experimentsFile": "## A — won\n\n## B — lost\n\n## C — inconclusive\n",
        ])
        XCTAssertEqual(r.metrics.map(\.name), ["organic_clicks", "pages"])
        XCTAssertEqual(r.metrics[0].points.map(\.value), [20, 30])
        XCTAssertEqual(r.predictions.right, 1)
        XCTAssertEqual(r.predictions.settled, 2)
        XCTAssertTrue(RsiRecord(["metrics": .array([point(1, "prediction_hit_rate", 1)])]).metrics.isEmpty)
    }

    func testCharterSchedules() {
        let item = RsiInboxItem([
            "id": "i", "ownerId": "o", "kind": "charter",
            "payload": ["schedules": [
                ["name": "Daily work", "schedule": ["kind": "daily", "time": "09:30", "weekdays": [1, 2, 3, 4, 5]]],
                ["name": "Check", "schedule": ["kind": "interval", "everyMinutes": 120]],
            ]],
        ])
        XCTAssertEqual(item?.schedules.map(\.when), ["Weekdays at 09:30", "Every 2 hours"])
        XCTAssertEqual(item?.isDecision, true)
    }
}
