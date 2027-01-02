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
        // an exact site (revision 2 Jan 2027)
        let lat = app.textFields["-6.17540"].firstMatch
        lat.tap()
        lat.typeText("-6.1754\n")
        let lon = app.textFields["106.82720"].firstMatch
        lon.tap()
        lon.typeText("106.8272\n")
        XCTAssertTrue(app.buttons["Use the city centre instead"].waitForExistence(timeout: 5))
        app.swipeDown()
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
        let name = app.textFields["Project name"].exists ? app.textFields["Project name"] : app.textFields["e.g. Menteng house"]
        name.tap()
        name.typeText("Menteng house\n")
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
        // switching the layer in 3D swaps the texture (revision 2 Jan 2027)
        app.buttons.matching(NSPredicate(format: "label CONTAINS 'Heat'")).firstMatch.tap()
        app.buttons["Wind"].firstMatch.tap()
        sleep(2)
        shot("08b2-result-3d-wind")
        app.buttons["Full screen"].firstMatch.tap()
        XCTAssertTrue(app.buttons["Done"].waitForExistence(timeout: 5))
        sleep(4)
        shot("08c-fullscreen-3d")
        app.buttons["Done"].tap()
        // a vertical drag scrolls the page even when it starts on the 3D model
        app.swipeUp()
        app.swipeUp()
        shot("09-result-bottom")
        app.buttons["How we calculate"].firstMatch.tap()
        XCTAssertTrue(app.navigationBars["How we calculate"].waitForExistence(timeout: 10))
        sleep(2)
        shot("10-how")
        app.buttons["Done"].tap()

        // export the PDF report through the share sheet (revision 2 Jan 2027)
        app.buttons["Export"].firstMatch.tap()
        app.buttons["PDF report"].firstMatch.tap()
        // the system sheet follows the device language (Close / Tutup)
        let close = app.buttons.matching(NSPredicate(format: "label IN %@", ["Close", "Tutup"])).firstMatch
        XCTAssertTrue(close.waitForExistence(timeout: 30), "share sheet with the report")
        shot("10b-export")
        close.tap()
        app.buttons["Saved"].firstMatch.tap()
        XCTAssertTrue(app.staticTexts["Menteng house"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'Site -6.17540, 106.82720 near Jakarta'")).firstMatch.exists)
        shot("11-saved")
    }

    /// Compare types (spec #013 §3): same site and wall, three types, table, open one.
    func testCompareThreeTypes() {
        pickRole("Design professional")
        app.buttons["Compare types"].firstMatch.tap()
        XCTAssertTrue(app.navigationBars["Location"].waitForExistence(timeout: 10))
        app.buttons["Jakarta"].firstMatch.tap()
        app.buttons["Next"].tap()
        XCTAssertTrue(app.navigationBars["Wall"].waitForExistence(timeout: 5))
        app.buttons["Next"].tap()
        XCTAssertTrue(app.navigationBars["Types"].waitForExistence(timeout: 5))
        for t in ["Perforated panel", "Kinetic louvers", "Double-Skin Facade"] { app.buttons[t].firstMatch.tap() }
        shot("13-compare-types")
        app.buttons["Compare 3 types"].tap()
        XCTAssertTrue(app.staticTexts["Saves per year"].waitForExistence(timeout: 90))
        sleep(1)
        shot("14-compare-table")
        app.buttons["Open Kinetic louvers"].firstMatch.tap()
        XCTAssertTrue(app.staticTexts["Performance"].waitForExistence(timeout: 30))
        shot("15-compare-open")
    }

    /// Run Quickstart with every default (Jakarta, west wall, default facade and goal).
    private func quickCheck() {
        app.buttons["Quickstart"].firstMatch.tap()
        XCTAssertTrue(app.navigationBars["Location"].waitForExistence(timeout: 10))
        app.buttons["Jakarta"].firstMatch.tap()
        app.buttons["Next"].tap()
        XCTAssertTrue(app.navigationBars["Wall"].waitForExistence(timeout: 5))
        app.buttons["Next"].tap()
        XCTAssertTrue(app.navigationBars["Facade"].waitForExistence(timeout: 5))
        app.buttons["Next"].tap()
        XCTAssertTrue(app.navigationBars["Goal"].waitForExistence(timeout: 5))
        app.buttons["Check facade"].tap()
        XCTAssertTrue(app.staticTexts["Performance"].waitForExistence(timeout: 60))
    }

    /// Home owner (#016): pre-qualifier, straight to a facade, monthly instalments, then adjust it.
    func testHomeOwnerPreQualifierAndMonthly() {
        pickRole("Home owner")
        app.buttons["Is a facade right for my house?"].firstMatch.tap()
        XCTAssertTrue(app.navigationBars["Your house"].waitForExistence(timeout: 5))
        for i in 0..<4 {
            let yes = app.buttons.matching(identifier: "Yes").element(boundBy: i)
            for _ in 0..<3 where !yes.isHittable { app.swipeUp() }
            yes.tap()
        }
        XCTAssertTrue(app.staticTexts["A shading facade is likely to pay off. Start with the wall that gets afternoon sun."].waitForExistence(timeout: 5))
        shot("16-prequalifier")
        app.buttons["Show my facade"].tap()
        XCTAssertTrue(app.navigationBars["Location"].waitForExistence(timeout: 10))
        app.buttons["Jakarta"].firstMatch.tap()
        sleep(1)
        app.buttons["Show my facade"].tap()
        XCTAssertTrue(app.staticTexts["Performance"].waitForExistence(timeout: 60))
        let instalment = app.staticTexts["Instalment a month"]
        for _ in 0..<4 where !instalment.exists { app.swipeUp() }
        XCTAssertTrue(instalment.waitForExistence(timeout: 5))
        app.buttons["60 mo"].firstMatch.tap()
        XCTAssertTrue(app.staticTexts["Payback at your rate"].exists)
        shot("17-monthly")
        let width = app.steppers.matching(NSPredicate(format: "label BEGINSWITH 'Width'")).firstMatch
        for _ in 0..<4 where !width.isHittable { app.swipeUp() }
        let before = width.label
        width.buttons.element(boundBy: 1).tap()
        let update = app.buttons["Update my facade"]
        XCTAssertTrue(update.waitForExistence(timeout: 5))
        shot("17b-adjust")
        update.tap()
        XCTAssertTrue(update.waitForNonExistence(timeout: 60))
        XCTAssertNotEqual(width.label, before)
    }

    /// Developer (#016): certification on the result, then a summary of saved designs.
    func testDeveloperCertificationAndSummary() {
        pickRole("Developer")
        quickCheck()
        app.swipeUp(); app.swipeUp()
        let greenship = app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS 'GREENSHIP'")).firstMatch
        for _ in 0..<3 where !greenship.exists { app.swipeUp() }
        XCTAssertTrue(greenship.waitForExistence(timeout: 5))
        shot("18-certification")
        app.tabBars.buttons["Saved"].tap()
        app.buttons["Select"].tap()
        app.cells.firstMatch.tap()
        shot("19a-selected")
        app.buttons["Summary of 1"].tap()
        XCTAssertTrue(app.navigationBars["Summary"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.staticTexts["Average OTTV"].exists)
        shot("19-summary")
    }

    /// Design professional (#016): save a studio preset, get the client brief.
    func testDesignProfessionalPresetAndBrief() {
        pickRole("Design professional")
        app.buttons["Quickstart"].firstMatch.tap()
        app.buttons["Jakarta"].firstMatch.tap()
        app.buttons["Next"].tap()
        app.buttons["Next"].tap()
        XCTAssertTrue(app.navigationBars["Facade"].waitForExistence(timeout: 5))
        let egg = app.buttons["Egg-Crate Brise-Soleil"].firstMatch
        for _ in 0..<3 where !egg.isHittable { app.swipeUp() }
        egg.tap()
        app.swipeDown(); app.swipeDown()
        app.buttons["Save as preset"].tap()
        let field = app.alerts.textFields.firstMatch
        XCTAssertTrue(field.waitForExistence(timeout: 5))
        field.typeText(" studio")
        app.alerts.buttons["Save"].tap()
        XCTAssertTrue(app.buttons.matching(NSPredicate(format: "label ENDSWITH ' studio'")).firstMatch.waitForExistence(timeout: 5))
        shot("20-preset")
        app.buttons["Next"].tap()
        app.buttons["Check facade"].tap()
        XCTAssertTrue(app.staticTexts["Performance"].waitForExistence(timeout: 60))
        app.buttons["Export"].firstMatch.tap()
        app.buttons["Client brief (1 page)"].tap()
        let close = app.buttons.matching(NSPredicate(format: "label IN {'Close', 'Tutup'}")).firstMatch
        XCTAssertTrue(close.waitForExistence(timeout: 30))
        shot("21-brief-share")
        close.tap()

        // Check → Start from a preset: a new Quickstart with the preset's type, material and goal
        app.navigationBars.buttons.element(boundBy: 0).tap()
        let start = app.buttons["Start from Egg-Crate Brise-Soleil studio"]
        for _ in 0..<3 where !start.isHittable { app.swipeUp() }
        shot("21b-start-from-preset")
        start.tap()
        XCTAssertTrue(app.navigationBars["Location"].waitForExistence(timeout: 5))
        app.buttons["Surabaya"].firstMatch.tap()
        app.buttons["Next"].tap()
        app.buttons["Next"].tap()
        app.buttons["Next"].tap()
        app.buttons["Check facade"].tap()
        XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Egg-Crate Brise-Soleil'")).firstMatch
            .waitForExistence(timeout: 60))
    }

    /// Student or lecturer (#016): Learn step by step from How we calculate.
    func testStudentLearnsStepByStep() {
        pickRole("Student or lecturer")
        quickCheck()
        let how = app.buttons["How we calculate"].firstMatch
        for _ in 0..<4 where !how.isHittable { app.swipeUp() }
        how.tap()
        app.buttons["Learn step by step"].firstMatch.tap()
        XCTAssertTrue(app.staticTexts["Step 1 of"].exists || app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Step 1 of'")).firstMatch.waitForExistence(timeout: 10))
        app.buttons["Next"].tap()
        XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Step 2 of'")).firstMatch.exists)
        shot("22-learn")
    }

    /// From a photo (spec #013 §2): read, correct nothing, site and wall, result saved.
    func testFromAPhoto() {
        pickRole("Home owner")
        app.buttons["From a photo"].firstMatch.tap()
        XCTAssertTrue(app.navigationBars["Photo"].waitForExistence(timeout: 10))
        app.buttons["Use the test photo"].tap()
        XCTAssertTrue(app.staticTexts["Read from the photo"].waitForExistence(timeout: 30))
        sleep(1)
        shot("23-photo-read")
        app.buttons["Next"].tap()
        XCTAssertTrue(app.navigationBars["Location"].waitForExistence(timeout: 5))
        app.buttons["Jakarta"].firstMatch.tap()
        app.buttons["Next"].tap()
        XCTAssertTrue(app.navigationBars["Wall"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'from the photo'")).firstMatch.exists)
        shot("24-photo-wall")
        app.buttons["Check facade"].tap()
        XCTAssertTrue(app.staticTexts["Performance"].waitForExistence(timeout: 60))
        sleep(2)
        shot("25-photo-result")
        let saved = app.buttons["Saved"].firstMatch
        for _ in 0..<3 where !saved.waitForExistence(timeout: 2) { app.swipeDown() }
        saved.tap()
        XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'From a photo'")).firstMatch.waitForExistence(timeout: 5))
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
