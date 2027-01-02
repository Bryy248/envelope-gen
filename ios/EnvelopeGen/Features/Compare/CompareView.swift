import SwiftUI

/// Compare types (spec #013 §3): the same site and wall, 2–3 facade types side by side. The engine's `compareAll`
/// finds the best of 16 designs per type; the table shows the picked types, best value per row marked.
@MainActor
@Observable
final class CompareModel {
    /// where and which wall, answered with the Quickstart steps
    let site = QuickstartModel()
    var picked: [String] = []
    private(set) var rows: [Row] = []
    private(set) var base: JSONValue?
    private(set) var progress: EngineProgress?
    private(set) var error: String?
    private var task: Task<Void, Never>?

    struct Row: Identifiable {
        var type: String
        var pre: JSONValue
        var p: JSONValue
        var summary: ResultSummary
        var id: String { type }
    }

    var running: Bool { task != nil }

    func toggle(_ type: String) {
        if let i = picked.firstIndex(of: type) { picked.remove(at: i) } else if picked.count < 3 { picked.append(type) }
    }

    func run(onDone: @escaping () -> Void) {
        guard var input = site.input, picked.count >= 2, task == nil else { return }
        input.ftype = picked[0]
        input.goal = "bal"
        error = nil
        progress = EngineProgress(fraction: 0, message: "Comparing types…")
        task = Task {
            defer { task = nil; progress = nil }
            do {
                let engine = EngineHost.shared
                let params = try await engine.quickstart(input)
                let out = try await engine.run(.compareAll, params: params, seed: 1) { p in self.progress = p }
                guard case .array(let all)? = out["compareAll"] else { throw EngineError.badReply }
                let byType = Dictionary(all.compactMap { r -> (String, Row)? in
                    guard case .string(let t)? = r["T"], let s = try? r["summary"]?.decode(ResultSummary.self) else { return nil }
                    return (t, Row(type: t, pre: r["pre"] ?? .object([:]), p: r["p"] ?? .object([:]), summary: s))
                }, uniquingKeysWith: { a, _ in a })
                rows = picked.compactMap { byType[$0] }
                base = params
                onDone()
            } catch is CancellationError {
            } catch {
                self.error = error.localizedDescription
            }
        }
    }

    func cancel() { task?.cancel() }

    /// The full design of one compared type: base design + the type preset + the best candidate found.
    func params(for row: Row) -> JSONValue? {
        guard case .object(var o)? = base else { return nil }
        for patch in [row.pre, row.p] { if case .object(let x) = patch { for (k, v) in x { o[k] = v } } }
        o["ftype"] = .string(row.type)
        return .object(o)
    }
}

/// Step 3 of 3: pick two or three facade types.
struct CompareTypesStep: View {
    @Bindable var model: CompareModel
    let catalog: EngineCatalog
    let done: () -> Void
    private let columns = [GridItem(.adaptive(minimum: 150), spacing: 12)]

    var body: some View {
        WizardStep(title: "Types", step: 3, total: 3,
                   button: model.picked.count < 2 ? "Pick 2 or 3 types" : "Compare \(model.picked.count) types",
                   enabled: model.picked.count >= 2 && !model.running,
                   action: { model.run(onDone: done) }) {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    LazyVGrid(columns: columns, spacing: 12) {
                        ForEach(catalog.facadeTypes) { t in
                            let on = model.picked.contains(t.key)
                            Button {
                                model.toggle(t.key)
                            } label: {
                                HStack(spacing: 10) {
                                    FacadeThumb(type: t.key)
                                    Text(t.name).font(.subheadline.weight(.medium)).multilineTextAlignment(.leading)
                                    Spacer(minLength: 0)
                                    if on { Image(systemName: "checkmark.circle.fill").foregroundStyle(.tint) }
                                }
                                .frame(maxWidth: .infinity, minHeight: 56, alignment: .leading)
                                .padding(10)
                                .background(.regularMaterial, in: .rect(cornerRadius: 12))
                                .overlay {
                                    RoundedRectangle(cornerRadius: 12)
                                        .strokeBorder(on ? Color.accentColor : .clear, lineWidth: 2)
                                }
                            }
                            .buttonStyle(.plain)
                            .disabled(!on && model.picked.count >= 3)
                            .accessibilityLabel(t.name)
                            .accessibilityAddTraits(on ? .isSelected : [])
                        }
                    }
                    if let p = model.progress {
                        VStack(alignment: .leading, spacing: 8) {
                            ProgressView(value: p.fraction)
                            Text(p.message ?? "Comparing…").font(.subheadline).foregroundStyle(.secondary)
                            Button("Cancel", role: .cancel) { model.cancel() }
                        }
                    }
                    if let e = model.error { Text(e).foregroundStyle(.red) }
                }
                .padding()
                .frame(maxWidth: 720)
                .frame(maxWidth: .infinity)
            }
        }
    }
}

/// The comparison: one column per type, one row per metric, best per row marked with a star and the word "best".
struct CompareTable: View {
    let model: CompareModel
    let catalog: EngineCatalog
    let open: (CompareModel.Row) -> Void

    private func name(_ type: String) -> String { catalog.facadeTypes.first { $0.key == type }?.name ?? type }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Text("Best of 16 designs per type for the same site and wall, balanced goal.")
                    .font(.subheadline).foregroundStyle(.secondary)
                Grid(alignment: .leading, horizontalSpacing: 12, verticalSpacing: 12) {
                    GridRow {
                        Color.clear.gridCellUnsizedAxes([.horizontal, .vertical])
                        ForEach(model.rows) { r in
                            VStack(alignment: .leading, spacing: 6) {
                                FacadeThumb(type: r.type)
                                Text(name(r.type)).font(.footnote.weight(.semibold)).lineLimit(2)
                            }
                        }
                    }
                    Divider().gridCellColumns(model.rows.count + 1)
                    ForEach(0..<(model.rows.first?.summary.metrics.count ?? 0), id: \.self) { i in
                        let metrics = model.rows.map { $0.summary.metrics[i] }
                        let best = bestIndex(metrics.map(\.number), lowGood: metrics[0].lowGood)
                        GridRow {
                            VStack(alignment: .leading, spacing: 1) {
                                Text(metrics[0].label).font(.footnote)
                                Text("Goal \(Format.target(metrics[0]))").font(.caption2).foregroundStyle(.secondary)
                            }
                            ForEach(Array(metrics.enumerated()), id: \.offset) { j, m in
                                cell("\(Format.metric(m)) \(m.unit)", best: j == best, pass: m.pass)
                            }
                        }
                    }
                    let savings = model.rows.map(\.summary.savings.idrPerYear)
                    GridRow {
                        Text("Saves per year").font(.footnote)
                        ForEach(Array(savings.enumerated()), id: \.offset) { j, v in
                            cell(Format.rupiahShort(v), best: j == bestIndex(savings, lowGood: false), pass: nil)
                                .accessibilityLabel(Format.rupiah(v))
                        }
                    }
                    Divider().gridCellColumns(model.rows.count + 1)
                    GridRow {
                        Color.clear.gridCellUnsizedAxes([.horizontal, .vertical])
                        ForEach(model.rows) { r in
                            Button("Open") { open(r) }
                                .buttonStyle(.bordered)
                                .accessibilityLabel("Open \(name(r.type))")
                        }
                    }
                }
                .padding()
                .background(.regularMaterial, in: .rect(cornerRadius: 20))
            }
            .padding()
            .frame(maxWidth: 820)
            .frame(maxWidth: .infinity)
        }
        .brandBackground()
        .navigationTitle("Compare")
        .navigationBarTitleDisplayMode(.inline)
    }

    /// The best column, or nil when every value is the same (nothing to pick).
    private func bestIndex(_ values: [Double], lowGood: Bool) -> Int? {
        let v = values.enumerated().filter { $0.element.isFinite }
        guard let lo = v.map(\.element).min(), let hi = v.map(\.element).max(), hi - lo > 1e-9 * max(1, abs(hi)) else {
            return nil
        }
        return (lowGood ? v.min { $0.element < $1.element } : v.max { $0.element < $1.element })?.offset
    }

    private func cell(_ text: String, best: Bool, pass: Bool?) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(text).font(.footnote.weight(best ? .bold : .regular)).monospacedDigit()
            HStack(spacing: 4) {
                if let pass {
                    Image(systemName: pass ? "checkmark.circle.fill" : "xmark.circle.fill")
                        .foregroundStyle(pass ? .green : .red)
                }
                if best { Label("best", systemImage: "star.fill").labelStyle(.titleAndIcon) }
            }
            .font(.caption2)
        }
        .accessibilityElement(children: .combine)
    }
}
