import Foundation
import SwiftData

/// A checked facade. Every property has a default and nothing is unique, so the model can sync through CloudKit
/// (phase 5); the fields match the `designs` table planned for v2 (spec #013).
@Model
final class Design {
    var id = UUID()
    /// project name given by the user (revision 2 Jan 2027); empty shows as "Untitled project"
    var project = ""
    /// facade type and material, e.g. "Perforated panel · Anodized aluminum"
    var facade = ""
    /// where: "Jakarta, west wall"
    var title = ""
    /// quickstart | photo | compare
    var source = "quickstart"
    /// JSON `DesignParams`
    var params = Data()
    /// JSON `ResultSummary` (metrics with thresholds, savings)
    var summary = Data()
    var engineVersion = ""
    /// Developer: how many units this design stands for (#016); 1 for everyone else
    var units = 1
    var createdAt = Date.now
    var updatedAt = Date.now

    init(project: String, facade: String, title: String, source: CheckMode, params: JSONValue, summary: ResultSummary,
         engineVersion: String) {
        self.project = project.trimmingCharacters(in: .whitespacesAndNewlines)
        self.facade = facade
        self.title = title
        self.source = source.rawValue
        self.params = params.data
        self.summary = (try? JSONEncoder().encode(summary)) ?? Data()
        self.engineVersion = engineVersion
    }

    static let untitled = "Untitled project"
    var projectName: String { project.isEmpty ? Self.untitled : project }

    var paramsValue: JSONValue { (try? JSONValue(data: params)) ?? .null }
    var summaryValue: ResultSummary? { try? JSONDecoder().decode(ResultSummary.self, from: summary) }
    /// facade area, m² (width × height of the design)
    var area: Double { (paramsValue["w"]?.double ?? 0) * (paramsValue["h"]?.double ?? 0) }
}

/// Design professional: a saved combination for the Facade and Goal steps (#016). Defaults everywhere, so it can
/// sync through CloudKit with the designs.
@Model
final class StudioPreset {
    var id = UUID()
    var name = ""
    var ftype = "perf"
    var mat = "alu"
    var goal = "bal"
    var createdAt = Date.now

    init(name: String, ftype: String, mat: String, goal: String) {
        self.name = name
        self.ftype = ftype
        self.mat = mat
        self.goal = goal
    }
}
