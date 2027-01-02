import Foundation
import Testing
@testable import EnvelopeGen

/// Role features of spec #016, computed on the device.
@MainActor
struct RoleToolsTests {
    private func metric(_ key: String, _ label: String, _ value: Double, target: Double, lowGood: Bool = true) -> GlanceMetric {
        GlanceMetric(key: key, label: label, unit: "", digits: 1, lowGood: lowGood, target: target, value: .number(value),
                     pass: lowGood ? value <= target : value >= target)
    }

    private func summary(ottv: Double, kwhBare: Double = 10_000, kwhSaved: Double = 3_000, idr: Double = 12_000_000,
                         capex: Double = 10_000) -> ResultSummary {
        ResultSummary(metrics: [metric("cooling", "Cooling (OTTV)", ottv, target: 35),
                                metric("daylight", "Daylight (sDA)", 60, target: 55, lowGood: false)],
                      savings: Savings(kwhBare: kwhBare, kwh: kwhBare - kwhSaved, kwhSaved: kwhSaved, idrPerYear: idr,
                                       tariffIdr: 1444.7, paybackYears: .number(capex * 17_500 / idr), capex: capex))
    }

    @Test func instalmentAtZeroPercentDividesEvenly() {
        #expect(Finance.instalment(principal: 24_000_000, annualRatePercent: 0, months: 24) == 1_000_000)
    }

    @Test func instalmentWithInterestIsTheAnnuity() {
        // 12 % a year, 12 months, 12,000,000 → 1,066,185.5 (standard annuity table)
        let m = Finance.instalment(principal: 12_000_000, annualRatePercent: 12, months: 12)
        #expect(abs(m - 1_066_185.5) < 1)
    }

    @Test func monthlyUsesTheExchangeRateAndSavingPerMonth() {
        let m = Finance.monthly(summary(ottv: 30).savings, fx: 17_500, months: 60, annualRatePercent: 0)
        #expect(abs(m.instalment - 10_000.0 * 17_500 / 60) < 1e-6)
        #expect(m.saving == 1_000_000)
        // Rp 175,000,000 / Rp 12,000,000 a year
        #expect(abs(m.paybackYears - 175_000_000.0 / 12_000_000) < 1e-9)
    }

    @Test(arguments: 0..<16)
    func preQualifierAnswersEveryCombination(_ bits: Int) {
        let q = PreQualifier(afternoonSun: bits & 1 != 0, airConditioning: bits & 2 != 0, canChange: bits & 4 != 0,
                             wideEnough: bits & 8 != 0)
        let v = q.verdict
        #expect(v != nil)
        if bits == 15 { #expect(v?.hasPrefix("A shading facade is likely to pay off") == true) }
        if bits & 4 == 0 { #expect(v?.hasPrefix("Ask the owner first") == true) }
        #expect(PreQualifier.decode(q.encoded) == q)
    }

    @Test func preQualifierWaitsForAllAnswers() {
        #expect(PreQualifier(afternoonSun: true).verdict == nil)
        #expect(PreQualifier.decode("") == PreQualifier())
    }

    @Test func portfolioAddsUnitsAndWeightsOttvByArea() {
        let p = Portfolio.of([(summary(ottv: 30), 10, 100), (summary(ottv: 40), 30, 100)])
        #expect(p.designs == 2)
        #expect(p.units == 40)
        #expect(p.idrPerYear == 12_000_000 * 40)
        #expect(abs(p.ottv - 37.5) < 1e-9)
        #expect(p.passing["Cooling (OTTV)"] == 1)
        #expect(p.passing["Daylight (sDA)"] == 2)
        // one design: same payback as its result page
        let one = Portfolio.of([(summary(ottv: 30), 7, 50)])
        #expect(abs(one.paybackYears - summary(ottv: 30).savings.payback) < 1e-9)
    }

    @Test func certificationThresholds() {
        let met = Certification.items(summary(ottv: 30, kwhBare: 10_000, kwhSaved: 4_500))
        #expect(met.map(\.name) == ["GREENSHIP NB v1.2 · EEC P2", "Green Mark 2021 · envelope", "EDGE · energy"])
        #expect(met.allSatisfy { $0.met })
        #expect(met[2].detail.contains("EDGE Advanced"))
        let not = Certification.items(summary(ottv: 50, kwhBare: 10_000, kwhSaved: 1_000))
        #expect(not.allSatisfy { !$0.met })
        #expect(not[0].progress == 35.0 / 50.0)
    }

    @Test func learnTextCoversEveryCalculationGroup() async throws {
        let trace = try await EngineHost.shared.trace(try #require(try await EngineHost.shared.defaults()["params"]))
        for g in trace.groups where !g.steps.isEmpty { #expect(LearnText.why[g.group] != nil, "\(g.group)") }
    }
}
