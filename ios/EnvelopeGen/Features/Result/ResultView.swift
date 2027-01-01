import SwiftData
import SwiftUI

/// A checked facade: elevation, the seven metrics against their thresholds, savings and the calculation (spec #013).
struct ResultView: View {
    @Bindable var design: Design
    @Environment(RoleStore.self) private var roles
    @Environment(\.horizontalSizeClass) private var sizeClass
    @Environment(\.modelContext) private var modelContext

    @State private var howWeCalculate = false
    @State private var balancing: EngineProgress?
    @State private var balanceTask: Task<Void, Never>?
    @State private var units = 1
    @State private var error: String?

    private var summary: ResultSummary? { design.summaryValue }
    private var role: Role { roles.role ?? .designProfessional }

    var body: some View {
        Group {
            if sizeClass == .regular {
                HStack(alignment: .top, spacing: 0) {
                    ScrollView { drawing.padding() }
                        .frame(maxWidth: .infinity)
                    Divider()
                    details.frame(width: 420)
                }
            } else {
                details
            }
        }
        .navigationTitle(design.title)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                ShareLink(item: shareText, subject: Text(design.title)) {
                    Label("Share", systemImage: "square.and.arrow.up")
                }
            }
        }
        .sheet(isPresented: $howWeCalculate) {
            HowWeCalculateSheet(params: design.paramsValue)
        }
    }

    private var drawing: some View {
        DesignViewer(params: design.paramsValue, height: sizeClass == .regular ? 520 : 260)
    }

    private var details: some View {
        List {
            if sizeClass != .regular {
                Section { drawing }
            }
            if let summary {
                if role.savingsFirst { savingsSection(summary.savings) }
                Section {
                    Button {
                        howWeCalculate = true
                    } label: {
                        Label("Not validated yet against measured buildings", systemImage: "info.circle")
                            .font(.subheadline)
                    }
                    ForEach(summary.metrics) { m in
                        MetricRow(metric: m, showsFormula: role.showsFormulas) { howWeCalculate = true }
                    }
                } header: {
                    Text("Performance")
                } footer: {
                    Text("Cooling is checked against SNI 6389; the other goals are design targets.")
                }
                if !role.savingsFirst { savingsSection(summary.savings) }
            }
            Section {
                Button("How we calculate", systemImage: "function") { howWeCalculate = true }
                if let balancing {
                    VStack(alignment: .leading, spacing: 8) {
                        ProgressView(value: balancing.fraction)
                        Text(balancing.message ?? "Searching…").font(.subheadline).foregroundStyle(.secondary)
                    }
                    Button("Cancel", role: .cancel) { balanceTask?.cancel() }
                } else {
                    Button("Balance all metrics", systemImage: "scale.3d") { balance() }
                }
                if let error { Text(error).foregroundStyle(.red) }
            }
        }
    }

    @ViewBuilder
    private func savingsSection(_ s: Savings) -> some View {
        Section {
            LabeledContent("Saves per year", value: Format.rupiah(s.idrPerYear * Double(units)))
            LabeledContent("Payback", value: Format.years(s.payback))
            LabeledContent("Energy saved", value: "\(Int(s.kwhSaved * Double(units)).formatted()) kWh a year")
            if role.asksUnits {
                Stepper("\(units) units", value: $units, in: 1...2000)
            }
        } header: {
            Text("Savings")
        } footer: {
            Text("Against bare glazing, at \(Format.rupiah(s.tariffIdr)) per kWh. Savings are estimates until measured on site.")
        }
    }

    private var shareText: String {
        guard let s = summary else { return design.title }
        let lines = s.metrics.map { "\($0.label): \(Format.metric($0)) \($0.unit) (\($0.pass ? "pass" : "fail"), goal \(Format.target($0)))" }
        return ([design.title] + lines + ["Saves \(Format.rupiah(s.savings.idrPerYear)) a year, payback \(Format.years(s.savings.payback))."])
            .joined(separator: "\n")
    }

    /// Sweet spot (#012): apply the most balanced design found.
    private func balance() {
        error = nil
        balancing = EngineProgress(fraction: 0, message: "Trying designs…")
        balanceTask = Task {
            defer { balancing = nil; balanceTask = nil }
            do {
                let engine = EngineHost.shared
                let params = design.paramsValue
                let out = try await engine.run(.sweetSpot, params: params) { p in balancing = p }
                guard case .array(let spots)? = out["sweet"]?["spots"], let patch = spots.first?["patch"],
                      case .object(var merged) = params, case .object(let changes) = patch
                else {
                    error = "Your design is already the most balanced one found."
                    return
                }
                for (k, v) in changes { merged[k] = v }
                let checked = try await engine.run(.compute, params: .object(merged))
                guard let summary = try checked["summary"]?.decode(ResultSummary.self) else { throw EngineError.badReply }
                design.params = JSONValue.object(merged).data
                design.summary = try JSONEncoder().encode(summary)
                design.updatedAt = .now
            } catch is CancellationError {
            } catch {
                self.error = error.localizedDescription
            }
        }
    }
}

struct MetricRow: View {
    let metric: GlanceMetric
    let showsFormula: Bool
    let explain: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .firstTextBaseline) {
                Image(systemName: metric.pass ? "checkmark.circle.fill" : "xmark.circle.fill")
                    .foregroundStyle(metric.pass ? .green : .red)
                    .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 2) {
                    Text(metric.label)
                    Text("Goal \(Format.target(metric))").font(.caption).foregroundStyle(.secondary)
                }
                Spacer()
                VStack(alignment: .trailing, spacing: 2) {
                    Text("\(Format.metric(metric)) \(metric.unit)").monospacedDigit().fontWeight(.semibold)
                    Text(metric.pass ? "Pass" : "Fail").font(.caption).foregroundStyle(metric.pass ? .green : .red)
                }
            }
            if showsFormula {
                Button("See the formula", action: explain).font(.caption)
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityLabel("\(metric.label) \(Format.metric(metric)) \(metric.unit), \(metric.pass ? "passes" : "fails") goal \(Format.target(metric))")
    }
}

struct HowWeCalculateSheet: View {
    let params: JSONValue
    @Environment(\.dismiss) private var dismiss
    @State private var trace: CalculationTrace?
    @State private var error: String?

    var body: some View {
        NavigationStack {
            List {
                Section {
                    Text("Reproducible: \(trace.map { "\($0.matched) of \($0.results) results and \($0.reproduced) of \($0.steps) steps match the model." } ?? "checking…")")
                    Text("Validated against measured buildings: not yet.")
                } header: {
                    Text("Two separate claims")
                }
                if let trace {
                    ForEach(trace.groups.filter { !$0.steps.isEmpty }) { g in
                        Section(g.group) {
                            ForEach(g.steps) { s in
                                VStack(alignment: .leading, spacing: 4) {
                                    HStack(alignment: .firstTextBaseline) {
                                        Text(s.label)
                                        Spacer()
                                        Text("\(s.value.double.map { $0.formatted(.number.precision(.significantDigits(1...4))) } ?? "–") \(s.unit)")
                                            .monospacedDigit()
                                    }
                                    Text(s.formula).font(.caption.monospaced()).foregroundStyle(.secondary)
                                    Text(s.subst).font(.caption.monospaced()).foregroundStyle(.secondary)
                                }
                                .accessibilityElement(children: .combine)
                            }
                        }
                    }
                } else if let error {
                    Text(error).foregroundStyle(.red)
                } else {
                    ProgressView()
                }
            }
            .navigationTitle("How we calculate")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } }
            }
        }
        .presentationDetents([.medium, .large])
        .task {
            do { trace = try await EngineHost.shared.trace(params) } catch { self.error = error.localizedDescription }
        }
    }
}
