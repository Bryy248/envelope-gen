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

    /// Layer switching cost (#013 revision 2 Jan 2027): elevation per layer and the OBJ model, one after another.
    @Test func layerSwitchTimes() async throws {
        let params = try #require(try await engine.defaults()["params"])
        let clock = ContinuousClock()
        var line = [String]()
        for layer in FacadeLayer.allCases {
            let t0 = clock.now
            _ = try await engine.elevation(params, width: 720, dark: false, layer: layer)
            line.append("\(layer.rawValue) \((clock.now - t0).formatted(.units(allowed: [.milliseconds])))")
        }
        let t0 = clock.now
        _ = try await engine.model(params)
        line.append("model \((clock.now - t0).formatted(.units(allowed: [.milliseconds])))")
        print("Layer switch: " + line.joined(separator: ", "))
    }

    @Test func exactSiteReplacesTheCityCoordinates() async throws {
        let input = QuickstartInput(city: 0, lat: -6.1754, lon: 106.8272, az: 270, w: 14, h: 10, ftype: "perf",
                                    mat: "alu", goal: "cool")
        let params = try await engine.quickstart(input)
        #expect(params["lat"]?.double == -6.1754)
        #expect(params["lon"]?.double == 106.8272)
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

/// From a photo (spec #013 §2): the drawn test facade through the bridge.
@MainActor
struct PhotoTests {
    @Test func pixelsAreUprightRGBAAndScaledDown() throws {
        let px = try #require(PhotoPixels.of(PhotoModel.testPhoto(), maxSide: 240))
        #expect(px.w == 240 && px.h == 180)
        #expect(px.rgba.count == 240 * 180 * 4)
        // top-left is wall (light), a point inside the first window (row 0) is dark: row 0 is the top
        let at = { (x: Int, y: Int) in Int(px.rgba[(y * px.w + x) * 4]) }
        #expect(at(2, 2) > 180)
        #expect(at(30, 25) < 80)
    }

    @Test func readsTheTestFacade() async throws {
        let catalog = try await EngineHost.shared.catalog()
        let px = try #require(PhotoPixels.of(PhotoModel.testPhoto()))
        let out = try await EngineHost.shared.precedent(catalog.params, photo: px, labels: [:], floorH: 3.2)
        let r = try #require(try out["precedent"]?.decode(PrecedentReport.self))
        #expect(r.aw * r.ah == Data(base64Encoded: r.labelMap)?.count)
        #expect(r.clusters.contains { $0.label == "glass" })
        #expect(r.iou > 0.5)
        let summary = try #require(try out["summary"]?.decode(ResultSummary.self))
        #expect(summary.metrics.count == 7)
        #expect(out["S"]?["imgPend"] == .null)
    }
}
