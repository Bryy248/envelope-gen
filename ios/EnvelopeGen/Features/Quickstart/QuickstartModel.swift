import Foundation
import Observation

/// The Quickstart wizard's answers and the Auto-design run (spec #013 §1).
@MainActor
@Observable
final class QuickstartModel {
    enum Step: Hashable { case location, wall, facade, goal }

    var city: Int?
    /// exact site; when set, `city` is the nearest city
    var lat: Double?
    var lon: Double?
    var az = 270
    var width = 14.0
    var height = 10.0
    var ftype = "perf"
    var mat = "alu"
    var goal = "bal"
    /// Developer role: savings × units.
    var units = 1
    /// the name the check is saved under
    var project = ""

    private(set) var progress: EngineProgress?
    private(set) var error: String?
    private var task: Task<Void, Never>?

    var running: Bool { task != nil }

    var input: QuickstartInput? {
        city.map { QuickstartInput(city: $0, lat: lat, lon: lon, az: az, w: width, h: height, ftype: ftype, mat: mat,
                                   goal: goal) }
    }

    func canContinue(from step: Step) -> Bool {
        switch step {
        case .location: city != nil
        case .wall: width >= 2 && width <= 200 && height >= 3 && height <= 200
        case .facade, .goal: true
        }
    }

    /// Set an exact site; the nearest city supplies the climate data and the name.
    func setSite(lat: Double, lon: Double, catalog: EngineCatalog) {
        guard (-90...90).contains(lat), (-180...180).contains(lon) else { return }
        self.lat = (lat * 1e5).rounded() / 1e5
        self.lon = (lon * 1e5).rounded() / 1e5
        city = catalog.nearestCity(lat: lat, lon: lon)
    }

    /// Pick a city from the list: its own coordinates, no exact site.
    func setCity(_ i: Int) {
        city = i
        lat = nil
        lon = nil
    }

    /// "-6.17540, 106.82720" when an exact site is set
    var siteText: String? {
        guard let lat, let lon else { return nil }
        return "\(lat.formatted(.number.precision(.fractionLength(5)).locale(Locale(identifier: "en_US")))), " +
            "\(lon.formatted(.number.precision(.fractionLength(5)).locale(Locale(identifier: "en_US"))))"
    }

    /// Keep the material valid for the facade type.
    func setType(_ type: String, catalog: EngineCatalog) {
        ftype = type
        let allowed = catalog.materials(for: type)
        if !allowed.contains(where: { $0.key == mat }), let first = allowed.first { mat = first.key }
    }

    /// Build the design, run Auto-design with the picked material kept, and hand back the finished check.
    func run(engine: EngineHost, cityName: String, facadeName: String, onDone: @escaping (Design) -> Void) {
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
                let place = siteText.map { "Site \($0) near \(cityName)" } ?? cityName
                let title = "\(place), \(Format.direction(input.az).lowercased()) wall"
                onDone(Design(project: project, facade: facadeName, title: title, source: .quickstart, params: S,
                              summary: summary, engineVersion: engine.version ?? ""))
            } catch is CancellationError {
                // the user stopped it; nothing to show
            } catch {
                self.error = error.localizedDescription
            }
        }
    }

    func cancel() { task?.cancel() }
}
