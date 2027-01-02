import Foundation

/// Number formats of the app: English UI, technical numbers with a decimal point, rupiah as "Rp 1.250.000".
enum Format {
    static func metric(_ m: GlanceMetric) -> String {
        let v = m.number
        if m.key == "payback", !v.isFinite || v > 99 { return "> 99" }
        guard v.isFinite else { return "–" }
        return v.formatted(.number.precision(.fractionLength(m.digits)).locale(Locale(identifier: "en_US")))
    }

    static func rupiah(_ v: Double) -> String {
        guard v.isFinite else { return "–" }
        let n = Int(v.rounded()).formatted(.number.grouping(.automatic).locale(Locale(identifier: "id_ID")))
        return "Rp \(n)"
    }

    /// "Rp 15.3 M" for tight tables (millions of rupiah, one decimal)
    static func rupiahShort(_ v: Double) -> String {
        guard v.isFinite else { return "–" }
        if abs(v) < 1_000_000 { return rupiah(v) }
        return "Rp \((v / 1_000_000).formatted(.number.precision(.fractionLength(1)).locale(Locale(identifier: "en_US")))) M"
    }

    static func years(_ v: Double) -> String {
        guard v.isFinite, v <= 99 else { return "over 99 years" }
        return "\(v.formatted(.number.precision(.fractionLength(1)).locale(Locale(identifier: "en_US")))) years"
    }

    /// "≤ 35 W/m²" or "≥ 55 %"
    static func target(_ m: GlanceMetric) -> String {
        let t = m.target.formatted(.number.precision(.fractionLength(0...2)).locale(Locale(identifier: "en_US")))
        return "\(m.lowGood ? "≤" : "≥") \(t) \(m.unit)"
    }

    static let directions: [(az: Int, name: String)] = [
        (0, "North"), (45, "North-east"), (90, "East"), (135, "South-east"),
        (180, "South"), (225, "South-west"), (270, "West"), (315, "North-west"),
    ]

    static func direction(_ az: Int) -> String { directions.first { $0.az == az }?.name ?? "\(az)°" }

    /// Nearest of the eight directions the model supports.
    static func snap(_ degrees: Double) -> Int {
        let d = (degrees.truncatingRemainder(dividingBy: 360) + 360).truncatingRemainder(dividingBy: 360)
        return (Int((d / 45).rounded()) % 8) * 45
    }
}
