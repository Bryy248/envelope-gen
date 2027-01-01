import Foundation
import Observation

/// The Quickstart wizard's answers and the Auto-design run (spec #013 §1).
@MainActor
@Observable
final class QuickstartModel {
    enum Step: Hashable { case location, wall, facade, goal }

    var city: Int?
    var az = 270
    var width = 14.0
    var height = 10.0
    var ftype = "perf"
    var mat = "alu"
    var goal = "bal"
    /// Developer role: savings × units.
    var units = 1

    private(set) var progress: EngineProgress?
    private(set) var error: String?
    private var task: Task<Void, Never>?

    var running: Bool { task != nil }

    var input: QuickstartInput? {
        city.map { QuickstartInput(city: $0, az: az, w: width, h: height, ftype: ftype, mat: mat, goal: goal) }
    }

    func canContinue(from step: Step) -> Bool {
        switch step {
        case .location: city != nil
        case .wall: width >= 2 && width <= 200 && height >= 3 && height <= 200
        case .facade, .goal: true
        }
    }

    /// Keep the material valid for the facade type.
    func setType(_ type: String, catalog: EngineCatalog) {
        ftype = type
        let allowed = catalog.materials(for: type)
        if !allowed.contains(where: { $0.key == mat }), let first = allowed.first { mat = first.key }
    }

    /// Build the design, run Auto-design with the picked material kept, and hand back the finished check.
    func run(engine: EngineHost, cityName: String, onDone: @escaping (Design) -> Void) {
        guard let input, task == nil else { return }
        error = nil
        progress = EngineProgress(fraction: 0, message: "Setting up the design…")
        task = Task {
            defer { task = nil; progress = nil }
            do {
                let params = try await engine.quickstart(input)
                let job: EngineJob = input.ftype == "kin" ? .kinetic(lockMaterial: true) : .optimize(lockMaterial: true)
                let out = try await engine.run(job, params: params, seed: 1) { p in self.progress = p }
                guard let S = out["S"], let summary = try out["summary"]?.decode(ResultSummary.self) else {
                    throw EngineError.badReply
                }
                let title = "\(cityName), \(Format.direction(input.az).lowercased()) wall"
                onDone(Design(title: title, source: .quickstart, params: S, summary: summary,
                              engineVersion: engine.version ?? ""))
            } catch is CancellationError {
                // the user stopped it; nothing to show
            } catch {
                self.error = error.localizedDescription
            }
        }
    }

    func cancel() { task?.cancel() }
}
