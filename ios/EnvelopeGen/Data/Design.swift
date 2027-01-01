import Foundation
import SwiftData

/// A checked facade. Every property has a default and nothing is unique, so the model can sync through CloudKit
/// (phase 5); the fields match the `designs` table planned for v2 (spec #013).
@Model
final class Design {
    var id = UUID()
    var title = ""
    /// quickstart | photo | compare
    var source = "quickstart"
    /// JSON `DesignParams`
    var params = Data()
    /// JSON `ResultSummary` (metrics with thresholds, savings)
    var summary = Data()
    var engineVersion = ""
    var createdAt = Date.now
    var updatedAt = Date.now

    init(title: String, source: CheckMode, params: JSONValue, summary: ResultSummary, engineVersion: String) {
        self.title = title
        self.source = source.rawValue
        self.params = params.data
        self.summary = (try? JSONEncoder().encode(summary)) ?? Data()
        self.engineVersion = engineVersion
    }

    var paramsValue: JSONValue { (try? JSONValue(data: params)) ?? .null }
    var summaryValue: ResultSummary? { try? JSONDecoder().decode(ResultSummary.self, from: summary) }
}
