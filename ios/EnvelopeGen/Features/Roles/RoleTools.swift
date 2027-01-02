import Foundation

// Spec #016: role features computed on the device from the result summary (no server).

/// Exchange rate for capex in rupiah: the engine prices the facade in US$.
enum Exchange {
    static let key = "fxIdr"
    /// Rp per US$ (estimate, user decision 2 Jan 2027); changeable in Settings
    static let defaultRate = 17_500.0
}

/// Home owner: the facade paid in monthly instalments against the monthly saving.
enum Finance {
    static let tenors = [12, 24, 36, 60]

    struct Monthly: Equatable {
        var instalment: Double
        var saving: Double
        /// facade cost at the user's rate / rupiah saved a year (#016 decision 6: shown next to the instalments, the
        /// engine's payback stays on US$0.12/kWh for parity)
        var paybackYears: Double
        var net: Double { saving - instalment }
    }

    /// Annuity instalment; 0 % interest divides evenly.
    static func instalment(principal: Double, annualRatePercent: Double, months: Int) -> Double {
        guard months > 0, principal > 0 else { return 0 }
        let i = annualRatePercent / 100 / 12
        if i <= 0 { return principal / Double(months) }
        return principal * i / (1 - pow(1 + i, -Double(months)))
    }

    static func monthly(_ s: Savings, fx: Double, months: Int, annualRatePercent: Double) -> Monthly {
        Monthly(instalment: instalment(principal: s.capex * fx, annualRatePercent: annualRatePercent, months: months),
                saving: s.idrPerYear / 12,
                paybackYears: s.idrPerYear > 0 ? s.capex * fx / s.idrPerYear : .infinity)
    }
}

/// Home owner: four yes/no questions before Quickstart, answered with a rule of thumb.
struct PreQualifier: Equatable {
    var afternoonSun: Bool?
    var airConditioning: Bool?
    var canChange: Bool?
    var wideEnough: Bool?

    static let questions = [
        "Does a wall of the house get afternoon sun?",
        "Do you use air conditioning most days?",
        "Do you own the house or may you change its facade?",
        "Is that wall at least 3 m wide?",
    ]

    var answered: Bool { [afternoonSun, airConditioning, canChange, wideEnough].allSatisfy { $0 != nil } }

    /// One sentence; the first blocking reason wins.
    var verdict: String? {
        guard answered else { return nil }
        if canChange == false { return "Ask the owner first: a facade changes the outside of the house." }
        if wideEnough == false { return "Savings will be small on a wall under 3 m. Shading glass or film may do more." }
        if airConditioning == false {
            return "Without air conditioning the gain is comfort, not money: rooms stay cooler, bills barely change."
        }
        if afternoonSun == false { return "A shaded wall gains little. Check the wall that gets the most sun instead." }
        return "A shading facade is likely to pay off. Start with the wall that gets afternoon sun."
    }
}

/// Developer: several saved designs summed, each times its number of units.
struct Portfolio: Equatable {
    var designs: Int
    var units: Int
    var idrPerYear: Double
    var kwhPerYear: Double
    /// OTTV averaged over facade area × units
    var ottv: Double
    /// metric label → designs that pass it
    var passing: [String: Int]
    /// total capex / total yearly saving, on the engine's basis (US$ capex, US$0.12/kWh) so one design matches its
    /// result page
    var paybackYears: Double

    static func of(_ items: [(summary: ResultSummary, units: Int, area: Double)]) -> Portfolio {
        var p = Portfolio(designs: items.count, units: 0, idrPerYear: 0, kwhPerYear: 0, ottv: 0, passing: [:],
                          paybackYears: .infinity)
        var weight = 0.0, weighted = 0.0, capex = 0.0, yearly = 0.0
        for (s, u, a) in items {
            let n = Double(max(u, 1))
            p.units += max(u, 1)
            p.idrPerYear += s.savings.idrPerYear * n
            p.kwhPerYear += s.savings.kwhSaved * n
            if s.savings.payback.isFinite, s.savings.payback > 0 {
                capex += s.savings.capex * n
                yearly += s.savings.capex / s.savings.payback * n
            }
            if let o = s.metrics.first(where: { $0.key == "cooling" })?.number, o.isFinite {
                weighted += o * a * n
                weight += a * n
            }
            for m in s.metrics where m.pass { p.passing[m.label, default: 0] += 1 }
        }
        p.ottv = weight > 0 ? weighted / weight : .nan
        p.paybackYears = yearly > 0 ? capex / yearly : .infinity
        return p
    }
}

/// Developer and Design professional: how far the design is from three rating thresholds (indicative only).
enum Certification {
    struct Item: Identifiable, Equatable {
        var id: String { name }
        var name: String
        /// what is compared, e.g. "OTTV 30.5 W/m², limit 35"
        var detail: String
        /// 0…1 towards the threshold (1 = met)
        var progress: Double
        var met: Bool
        var note: String
    }

    static func items(_ s: ResultSummary) -> [Item] {
        var out: [Item] = []
        if let ottv = s.metrics.first(where: { $0.key == "cooling" })?.number, ottv.isFinite, ottv > 0 {
            out.append(Item(name: "GREENSHIP NB v1.2 · EEC P2",
                            detail: "OTTV \(fmt(ottv)) W/m², limit 35",
                            progress: min(1, 35 / ottv), met: ottv <= 35,
                            note: "Prerequisite for every GREENSHIP level (SNI 6389)."))
            out.append(Item(name: "Green Mark 2021 · envelope",
                            detail: "OTTV \(fmt(ottv)) W/m², ETTV limit 45",
                            progress: min(1, 45 / ottv), met: ottv <= 45,
                            note: "Green Mark uses ETTV; OTTV is shown as a stand-in."))
        }
        let sv = s.savings
        if sv.kwhBare > 0 {
            let pct = sv.kwhSaved / sv.kwhBare * 100
            let level = pct >= 40 ? "EDGE Advanced" : pct >= 20 ? "EDGE Certified" : "below EDGE"
            out.append(Item(name: "EDGE · energy",
                            detail: "\(fmt(pct)) % less energy (\(level)); 20 % certifies, 40 % Advanced",
                            progress: min(1, max(0, pct) / 40), met: pct >= 20,
                            note: "EDGE compares with its own base building; here the baseline is bare glazing. Water and materials also need 20 %."))
        }
        return out
    }

    private static func fmt(_ v: Double) -> String {
        v.formatted(.number.precision(.fractionLength(1)).locale(Locale(identifier: "en_US")))
    }
}

/// Student or lecturer: why each group of the calculation matters (Learn step by step).
enum LearnText {
    static let why: [String: String] = [
        "Shading": "Shading sets how much direct sun reaches the glass. The screen, fins and overhangs block part of it, which lowers every number that follows.",
        "Cooling (OTTV)": "OTTV is the average heat that passes through the wall per square metre, by conduction and by sun through the glass. SNI 6389 caps it at 35 W/m².",
        "Energy": "Less heat through the facade means less work for the air conditioner: cooling energy is the heat gain divided by the chiller efficiency (COP 3.2), over the year.",
        "Daylight": "sDA is the share of the floor with enough daylight for most working hours. More shading can cut it, so the aim is balance, not the darkest facade.",
        "Direct sun (ASE)": "ASE is the share of the floor hit by strong direct sun for too many hours, a cause of glare and overheating near the window.",
        "Wind": "Wind pushes and pulls on the facade. The load comes from the wind speed at the wall and the pressure coefficient of its shape.",
        "Cost & payback": "Payback is the facade's cost divided by the money it saves on energy each year.",
    ]
}
