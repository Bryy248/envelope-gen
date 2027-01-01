import Foundation
import Testing
@testable import EnvelopeGen

@MainActor
struct EngineHostTests {
    let engine = EngineHost.shared

    @Test func defaultsListCitiesTypesAndMaterials() async throws {
        let d = try await engine.defaults()
        guard case .array(let cities)? = d["cities"], case .array(let types)? = d["facadeTypes"],
              case .array(let materials)? = d["materials"]
        else { Issue.record("defaults has the wrong shape"); return }
        #expect(cities.count == 98)
        #expect(types.count == 8)
        #expect(materials.count == 13)
        #expect(engine.version?.count == 12)
    }

    @Test func catalogDecodes() async throws {
        let c = try await engine.catalog()
        #expect(c.cities.count == 98)
        #expect(c.goals.count == 5)
        #expect(c.materials(for: "kin").count == c.materials.count - 4)
        #expect(c.cities[c.nearestCity(lat: -6.2, lon: 106.8)!].name == "Jakarta")
    }

    @Test func quickstartResultHasSummaryAndElevation() async throws {
        let input = QuickstartInput(city: 0, az: 270, w: 14, h: 10, ftype: "eggcrate", mat: "fcb", goal: "bal")
        let params = try await engine.quickstart(input)
        let out = try await engine.run(.optimize(lockMaterial: true), params: params, seed: 1)
        let summary = try #require(try out["summary"]?.decode(ResultSummary.self))
        #expect(summary.metrics.count == 7)
        #expect(out["S"]?["mat"] == .string("fcb"))
        let rec = try await engine.elevation(try #require(out["S"]), width: 360, dark: false)
        #expect(rec.ops.count > 20)
        let trace = try await engine.trace(try #require(out["S"]))
        #expect(trace.matched == trace.results)
    }

    @Test func modelParsesIntoMeshParts() async throws {
        let input = QuickstartInput(city: 0, az: 270, w: 14, h: 10, ftype: "perf", mat: "alu", goal: "cool")
        let m = try await engine.model(try await engine.quickstart(input))
        let parts = ObjMesh.parts(m.obj)
        let tris = parts.reduce(0) { $0 + $1.indices.count / 3 }
        let xs = parts.flatMap { $0.positions.map(\.x) }, ys = parts.flatMap { $0.positions.map(\.y) }
        print("3D: \(parts.map(\.name)) \(tris) triangles, x \(xs.min() ?? 0)…\(xs.max() ?? 0), y \(ys.min() ?? 0)…\(ys.max() ?? 0)")
        #expect(tris > 100)
        #expect((xs.max() ?? 0) <= 14.01 && (ys.max() ?? 0) <= 10.01)
    }

    @Test func autoDesignReportsProgressAndFinishesInTime() async throws {
        let params = try #require(try await engine.defaults()["params"])
        var updates = 0
        let clock = ContinuousClock()
        let start = clock.now
        let out = try await engine.run(.optimize(lockMaterial: false), params: params, seed: 1) { _ in updates += 1 }
        let elapsed = clock.now - start
        print("Auto-design took \(elapsed.formatted(.units(allowed: [.seconds, .milliseconds])))")
        #expect(out["S"] != nil)
        #expect(out["result"]?["M"]?["ottv"]?.double.map { $0 > 0 } == true)
        #expect(updates > 0)
        // spec #013 target: ≤ 10 s on a 2024 iPhone; the simulator on a Mac should be well inside it
        #expect(elapsed < .seconds(10))
    }

    @Test func sweetSpotTime() async throws {
        let params = try #require(try await engine.defaults()["params"])
        let clock = ContinuousClock()
        let start = clock.now
        let out = try await engine.run(.sweetSpot, params: params)
        print("Sweet spot took \((clock.now - start).formatted(.units(allowed: [.seconds, .milliseconds])))")
        #expect(out["sweet"]?["spots"] != nil)
    }

    @Test func cancellingTheTaskStopsTheJobAndTheEngineKeepsWorking() async throws {
        let params = try #require(try await engine.defaults()["params"])
        let job = Task { try await engine.run(.sweetSpot, params: params) }
        try await Task.sleep(for: .milliseconds(150))
        job.cancel()
        await #expect(throws: CancellationError.self) { try await job.value }
        let after = try await engine.run(.compute, params: params)
        #expect(after["result"] != nil)
    }

    @Test func aFailingJobThrowsTheEngineMessage() async {
        await #expect(throws: EngineError.self) { try await engine.run(.compute, params: .null) }
    }
}
