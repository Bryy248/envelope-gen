import XCTest
import XCUIAutomation

/// UI tests stay on XCTest until Swift Testing can run in UI test bundles: Xcode 27.2 blocks `import Testing` there
/// (`_Testing_Unavailable`); support arrives with Xcode 27.3 (spec #013, Catatan implementasi). Move these to
/// `@Test` functions then. Unit, integration and parity tests already use Swift Testing.
@MainActor
final class LaunchUITests: XCTestCase {
    private var app: XCUIApplication!

    override func setUp() async throws {
        continueAfterFailure = false
        app = XCUIApplication()
        app.launchArguments = ["-uiTest"]
        app.launch()
    }

    /// Screenshots for review when SHOTS is set (xcodebuild: TEST_RUNNER_SHOTS=/path).
    private func shot(_ name: String) {
        guard let dir = ProcessInfo.processInfo.environment["SHOTS"] else { return }
        try? XCUIScreen.main.screenshot().pngRepresentation.write(to: URL(filePath: dir).appending(path: "\(name).png"))
    }

    private func pickRole(_ title: String) {
        XCTAssertTrue(app.navigationBars["Who are you?"].waitForExistence(timeout: 10))
        XCTAssertFalse(app.buttons["Continue"].isEnabled, "a role is required")
        app.buttons[title].firstMatch.tap()
        app.buttons["Continue"].tap()
        XCTAssertTrue(app.navigationBars["Permissions"].waitForExistence(timeout: 5))
        shot("02-permissions")
        app.buttons["Continue"].tap()
    }

    func testHomeOwnerSeesQuickstartAndPhotoOnly() {
        shot("01-role")
        pickRole("Home owner")
        XCTAssertTrue(app.navigationBars["Check"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.buttons["Quickstart"].exists)
        XCTAssertTrue(app.buttons["From a photo"].exists)
        XCTAssertFalse(app.buttons["Compare types"].exists)
    }

    func testQuickstartRunsAndSavesTheCheck() {
        pickRole("Design professional")
        XCTAssertTrue(app.buttons["Compare types"].waitForExistence(timeout: 5))
        shot("03-check")
        app.buttons["Quickstart"].tap()
        XCTAssertTrue(app.navigationBars["Location"].waitForExistence(timeout: 10))
        app.buttons["Jakarta"].firstMatch.tap()
        XCTAssertTrue(app.staticTexts["Step 1 of 4"].exists || app.otherElements["Step 1 of 4"].exists)
        sleep(2)
        shot("04-location")
        app.buttons["Next"].tap()

        XCTAssertTrue(app.navigationBars["Wall"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.textFields["Width (m)"].exists)
        sleep(2)
        shot("05-wall")
        app.buttons["Next"].tap()

        XCTAssertTrue(app.navigationBars["Facade"].waitForExistence(timeout: 5))
        app.swipeUp()
        app.buttons["Egg-Crate Brise-Soleil"].firstMatch.tap()
        app.swipeDown()
        sleep(2)
        shot("06-facade")
        app.buttons["Next"].tap()

        XCTAssertTrue(app.navigationBars["Goal"].waitForExistence(timeout: 5))
        shot("07-goal")
        app.buttons["Check facade"].tap()

        XCTAssertTrue(app.staticTexts["Performance"].waitForExistence(timeout: 60))
        sleep(2)
        shot("08-result")
        app.buttons.matching(NSPredicate(format: "label CONTAINS 'Elevation'")).firstMatch.tap()
        app.buttons["Heat"].firstMatch.tap()
        sleep(2)
        shot("08a-result-heat")
        app.buttons["3D"].firstMatch.tap()
        sleep(4)
        shot("08b-result-3d")
        app.buttons["Full screen"].firstMatch.tap()
        XCTAssertTrue(app.buttons["Done"].waitForExistence(timeout: 5))
        sleep(4)
        shot("08c-fullscreen-3d")
        app.buttons["Done"].tap()
        app.swipeUp()
        shot("09-result-bottom")
        app.buttons["How we calculate"].firstMatch.tap()
        XCTAssertTrue(app.navigationBars["How we calculate"].waitForExistence(timeout: 10))
        sleep(2)
        shot("10-how")
        app.buttons["Done"].tap()

        app.buttons["Saved"].firstMatch.tap()
        XCTAssertTrue(app.staticTexts["Jakarta, west wall"].waitForExistence(timeout: 5))
        shot("11-saved")
    }

    func testSettingsChangesRole() {
        pickRole("Home owner")
        XCTAssertFalse(app.buttons["Compare types"].waitForExistence(timeout: 2))
        app.buttons["Settings"].firstMatch.tap()
        XCTAssertTrue(app.navigationBars["Settings"].waitForExistence(timeout: 5))
        shot("12-settings")
        app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'I am a'")).firstMatch.tap()
        app.buttons["Developer"].firstMatch.tap()
        // iPhone shows Settings as a sheet; on iPad it is a sidebar tab
        if app.buttons["Done"].exists { app.buttons["Done"].tap() } else { app.buttons["Check"].firstMatch.tap() }
        XCTAssertTrue(app.buttons["Compare types"].waitForExistence(timeout: 5))
        XCTAssertFalse(app.buttons["From a photo"].exists)
    }
}
