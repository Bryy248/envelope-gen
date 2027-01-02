import Foundation

/// Static data from the engine (`engineDefaults` in `src/bridge/protocol.ts`).
struct EngineCatalog: Decodable, Sendable {
    struct City: Decodable, Sendable, Identifiable, Hashable {
        var name: String
        var lat: Double
        var lon: Double
        var ghi: Double
        var id: String { name }
    }

    struct FacadeType: Decodable, Sendable, Identifiable, Hashable {
        var key: String
        var name: String
        var notTypical: [String]
        var id: String { key }
    }

    struct Material: Decodable, Sendable, Identifiable, Hashable {
        var key: String
        var name: String
        /// price range, Rp/m² (estimate); nil when the engine has no market price for it
        var idr: [Double]?
        var id: String { key }
    }

    struct Goal: Decodable, Sendable, Identifiable, Hashable {
        var key: String
        var name: String
        var id: String { key }
    }

    var params: JSONValue
    var cities: [City]
    var facadeTypes: [FacadeType]
    var materials: [Material]
    var goals: [Goal]
    var tariffIdr: Double

    func materials(for type: String) -> [Material] {
        let skip = facadeTypes.first { $0.key == type }?.notTypical ?? []
        return materials.filter { !skip.contains($0.key) }
    }

    /// Index of the nearest city (great-circle distance).
    func nearestCity(lat: Double, lon: Double) -> Int? {
        func d(_ c: City) -> Double {
            let r = Double.pi / 180, a = sin((c.lat - lat) * r / 2), b = sin((c.lon - lon) * r / 2)
            return a * a + cos(lat * r) * cos(c.lat * r) * b * b
        }
        return cities.indices.min { d(cities[$0]) < d(cities[$1]) }
    }
}

/// What the Quickstart wizard collects (`QuickstartInput`).
struct QuickstartInput: Codable, Sendable, Hashable {
    /// the nearest city (climate data, name) when an exact site is given
    var city: Int
    /// exact site in degrees (revision 2 Jan 2027); nil uses the city's coordinates
    var lat: Double? = nil
    var lon: Double? = nil
    /// direction the wall faces, degrees from north: 0, 45, … 315
    var az: Int
    var w: Double
    var h: Double
    var ftype: String
    var mat: String
    var goal: String
}

/// One "Results at a glance" metric with its pass threshold (`summary` in the bridge, thresholds from `FIX`).
struct GlanceMetric: Codable, Sendable, Hashable, Identifiable {
    var key: String
    var label: String
    var unit: String
    var digits: Int
    var lowGood: Bool
    var target: Double
    var value: JSONValue
    var pass: Bool
    var id: String { key }

    var number: Double { value.double ?? .nan }
}

struct Savings: Codable, Sendable, Hashable {
    var kwhBare: Double
    var kwh: Double
    var kwhSaved: Double
    var idrPerYear: Double
    var tariffIdr: Double
    var paybackYears: JSONValue
    var capex: Double

    var payback: Double { paybackYears.double ?? .infinity }
}

struct ResultSummary: Codable, Sendable, Hashable {
    var metrics: [GlanceMetric]
    var savings: Savings
}

/// `trace` in the bridge: the model step by step.
struct CalculationTrace: Decodable, Sendable {
    struct Step: Decodable, Sendable, Identifiable {
        var id: String
        var label: String
        var sym: String
        var formula: String
        var subst: String
        var value: JSONValue
        var unit: String
        var check: Bool
    }

    struct Group: Decodable, Sendable, Identifiable {
        var group: String
        var steps: [Step]
        var id: String { group }
    }

    var groups: [Group]
    var results: Int
    var matched: Int
    var steps: Int
    var reproduced: Int
}

extension JSONValue {
    func decode<T: Decodable>(_ type: T.Type) throws -> T {
        try JSONDecoder().decode(T.self, from: JSONEncoder().encode(self))
    }

    var data: Data { (try? JSONEncoder().encode(self)) ?? Data("null".utf8) }

    /// JSON with sorted keys: the same value always gives the same bytes (cache keys)
    var stableData: Data {
        let e = JSONEncoder()
        e.outputFormatting = .sortedKeys
        return (try? e.encode(self)) ?? Data("null".utf8)
    }

    init(data: Data) throws {
        self = try JSONDecoder().decode(JSONValue.self, from: data)
    }
}

extension EngineHost {
    /// Cached static data.
    func catalog() async throws -> EngineCatalog {
        if let cachedCatalog { return cachedCatalog }
        let c = try await defaults().decode(EngineCatalog.self)
        cachedCatalog = c
        return c
    }

    func quickstart(_ input: QuickstartInput) async throws -> JSONValue {
        try await request(op: "quickstart", input: try JSONValue(data: JSONEncoder().encode(input)))
    }

    func elevation(_ params: JSONValue, width: Double, dark: Bool, layer: FacadeLayer = .plain) async throws
        -> ElevationRecording {
        try await request(
            op: "elevation",
            input: .object([
                "S": params, "width": .number(width), "scheme": .string(dark ? "dark" : "light"),
                "layer": .string(layer.rawValue),
            ])
        ).decode(ElevationRecording.self)
    }

    func trace(_ params: JSONValue) async throws -> CalculationTrace {
        try await request(op: "trace", input: .object(["S": params])).decode(CalculationTrace.self)
    }
}
