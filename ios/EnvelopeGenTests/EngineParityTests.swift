import Foundation
import Testing
@testable import EnvelopeGen

/// 60 physics golden scenarios (picked by `npm run ios:fixture`) computed by the engine in the app's WKWebView must
/// match the golden metrics recorded from the legacy HTML in Chrome, within the fixture tolerance (spec #013).
@MainActor
struct EngineParityTests {
    @Test("Physics matches the golden files", arguments: ParityFixture.shared.scenarios)
    func physics(_ scenario: ParityFixture.Scenario) async throws {
        let out = try await EngineHost.shared.run(.compute, params: scenario.S)
        let result = try #require(out["result"])
        var diffs = [String]()
        compare(result["M"], scenario.M, path: "M", tolerance: ParityFixture.shared.tolerance, into: &diffs)
        let sun = JSONValue.object(["al": result["SUN"]?["al"] ?? .null, "az": result["SUN"]?["az"] ?? .null])
        compare(sun, scenario.sun, path: "SUN", tolerance: ParityFixture.shared.tolerance, into: &diffs)
        #expect(diffs.isEmpty, "\(diffs.prefix(4).joined(separator: " | "))")
    }
}

struct ParityFixture: Decodable, Sendable {
    struct Scenario: Decodable, Sendable, CustomTestStringConvertible {
        var id: String
        var S: JSONValue
        var M: JSONValue
        var sun: JSONValue
        var testDescription: String { id }
    }

    var tolerance: Double
    var scenarios: [Scenario]

    static let shared: ParityFixture = {
        let url = Bundle(for: BundleToken.self).url(forResource: "parity", withExtension: "json", subdirectory: "Fixtures")!
        return try! JSONDecoder().decode(ParityFixture.self, from: Data(contentsOf: url))
    }()
}

private final class BundleToken {}

/// Numeric leaves of `expected` that `actual` misses by more than `tolerance` (relative, absolute below 1).
func compare(_ actual: JSONValue?, _ expected: JSONValue, path: String, tolerance: Double, into diffs: inout [String]) {
    guard diffs.count < 8 else { return }
    if let e = expected.double {
        guard let a = actual?.double else { return diffs.append("\(path): missing, expected \(e)") }
        let same = (a.isNaN && e.isNaN) || a == e || abs(a - e) <= tolerance * max(1, abs(e))
        if !same { diffs.append("\(path): \(a) vs \(e)") }
        return
    }
    switch expected {
    case .object(let o):
        for (k, v) in o { compare(actual?[k], v, path: "\(path).\(k)", tolerance: tolerance, into: &diffs) }
    case .array(let xs):
        guard case .array(let ys)? = actual, ys.count == xs.count else {
            return diffs.append("\(path): array length differs")
        }
        for (i, x) in xs.enumerated() { compare(ys[i], x, path: "\(path)[\(i)]", tolerance: tolerance, into: &diffs) }
    default:
        if actual != expected && !(actual == nil && expected == .null) { diffs.append("\(path): \(String(describing: actual)) vs \(expected)") }
    }
}
