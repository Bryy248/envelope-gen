import SwiftData
import SwiftUI

/// Home owner (#016): "Is a facade right for my house?" — four yes/no questions, a rule-of-thumb answer, then
/// straight to a facade for the house. Optional; Quickstart works without it. Answers stay on the device.
struct PreQualifierCard: View {
    @AppStorage("preQualifier") private var stored = ""
    @State private var sheet = false
    /// after the questions: open the short path (location, then the result)
    let showFacade: () -> Void

    private var answers: PreQualifier { PreQualifier.decode(stored) }

    var body: some View {
        Button { sheet = true } label: {
            HStack(spacing: 14) {
                Image(systemName: "house.and.flag").font(.title2).frame(width: 36).foregroundStyle(.tint)
                VStack(alignment: .leading, spacing: 2) {
                    Text("Is a facade right for my house?").font(.headline)
                    Text(answers.verdict ?? "Four quick questions").font(.subheadline).foregroundStyle(.secondary)
                }
            }
            .padding(.vertical, 6)
        }
        .foregroundStyle(.primary)
        .accessibilityLabel("Is a facade right for my house?")
        .accessibilityHint(answers.verdict ?? "Four quick questions")
        .sheet(isPresented: $sheet) {
            PreQualifierSheet(answers: answers) { a, show in
                stored = a.encoded
                sheet = false
                if show { showFacade() }
            }
        }
    }
}

private struct PreQualifierSheet: View {
    @State var answers: PreQualifier
    /// answers, and whether to go on to the facade
    let done: (PreQualifier, Bool) -> Void

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 24) {
                    question(0, $answers.afternoonSun)
                    question(1, $answers.airConditioning)
                    question(2, $answers.canChange)
                    question(3, $answers.wideEnough)
                    if let v = answers.verdict {
                        Label(v, systemImage: "lightbulb")
                            .font(.subheadline)
                            .fixedSize(horizontal: false, vertical: true)
                            .padding()
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .background(.regularMaterial, in: .rect(cornerRadius: 16))
                    }
                }
                .padding()
            }
            .safeAreaInset(edge: .bottom) {
                if answers.answered {
                    Button { done(answers, true) } label: {
                        Text("Show my facade").frame(maxWidth: .infinity)
                    }
                    .primaryAction()
                    .padding()
                    .background(.bar)
                }
            }
            .brandBackground()
            .navigationTitle("Your house")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Close") { done(answers, false) }
                }
            }
        }
        .presentationDetents([.large])
    }

    /// One question, its answers as full-width rows (selected: filled, with a check).
    private func question(_ i: Int, _ value: Binding<Bool?>) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(PreQualifier.questions[i]).font(.headline)
            ForEach([true, false], id: \.self) { yes in
                let on = value.wrappedValue == yes
                Button { value.wrappedValue = yes } label: {
                    HStack(spacing: 12) {
                        Image(systemName: on ? "checkmark.circle" : "circle").font(.title3)
                        Text(yes ? "Yes" : "No")
                        Spacer()
                    }
                    .padding(.horizontal, 16)
                    .frame(minHeight: 50)
                    .foregroundStyle(on ? Color.onPrimary : .primary)
                    .background(on ? AnyShapeStyle(Color.primaryFill) : AnyShapeStyle(.regularMaterial), in: .capsule)
                    .contentShape(.capsule)
                }
                .buttonStyle(.plain)
                .accessibilityLabel(yes ? "Yes" : "No")
                .accessibilityAddTraits(on ? .isSelected : [])
            }
        }
        .accessibilityElement(children: .contain)
    }
}

extension PreQualifier {
    /// "1,0,,1": yes / no / unanswered per question
    var encoded: String {
        [afternoonSun, airConditioning, canChange, wideEnough].map { $0.map { $0 ? "1" : "0" } ?? "" }.joined(separator: ",")
    }

    static func decode(_ s: String) -> PreQualifier {
        let v = s.split(separator: ",", omittingEmptySubsequences: false).map { $0 == "1" ? true : $0 == "0" ? false : nil }
        let at = { (i: Int) -> Bool? in v.indices.contains(i) ? v[i] : nil }
        return PreQualifier(afternoonSun: at(0), airConditioning: at(1), canChange: at(2), wideEnough: at(3))
    }
}

/// Design professional (#016): saved type + material + goal combinations as chips on the Facade step.
struct StudioPresetBar: View {
    @Bindable var model: QuickstartModel
    let catalog: EngineCatalog
    @Environment(\.modelContext) private var modelContext
    @Query(sort: \StudioPreset.createdAt, order: .reverse) private var presets: [StudioPreset]
    @State private var naming = false
    @State private var name = ""

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Text("Studio presets").font(.headline)
                Spacer()
                Button("Save as preset", systemImage: "plus") {
                    name = catalog.facadeTypes.first { $0.key == model.ftype }?.name ?? ""
                    naming = true
                }
                .buttonStyle(.bordered)
                .controlSize(.small)
            }
            if presets.isEmpty {
                Text("Save the type, material and goal you use often.").font(.caption).foregroundStyle(.secondary)
            } else {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) {
                        ForEach(presets) { p in
                            Button(p.name) {
                                model.setType(p.ftype, catalog: catalog)
                                model.mat = p.mat
                                model.goal = p.goal
                            }
                            .buttonStyle(.bordered)
                        }
                    }
                }
            }
        }
        .alert("Preset name", isPresented: $naming) {
            TextField("Name", text: $name)
            Button("Save") {
                let n = name.trimmingCharacters(in: .whitespacesAndNewlines)
                if !n.isEmpty { modelContext.insert(StudioPreset(name: n, ftype: model.ftype, mat: model.mat, goal: model.goal)) }
            }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("Saves this type, material and goal.")
        }
    }
}

/// Settings list of presets: rename is by saving again; swipe to delete.
struct StudioPresetSettings: View {
    @Environment(\.modelContext) private var modelContext
    @Query(sort: \StudioPreset.createdAt, order: .reverse) private var presets: [StudioPreset]

    var body: some View {
        Section("Studio presets") {
            if presets.isEmpty {
                Text("None yet. Save one on the Facade step.").foregroundStyle(.secondary)
            }
            ForEach(presets) { p in Text(p.name) }
                .onDelete { offsets in for i in offsets { modelContext.delete(presets[i]) } }
        }
    }
}

/// Developer (#016): several saved designs added up, each times its units.
struct PortfolioSheet: View {
    let designs: [Design]
    @Environment(\.dismiss) private var dismiss
    @State private var exported: ExportedFile?

    private var summary: Portfolio {
        Portfolio.of(designs.compactMap { d in d.summaryValue.map { ($0, d.units, d.area) } })
    }

    var body: some View {
        let p = summary
        NavigationStack {
            List {
                Section {
                    LabeledContent("Designs", value: "\(p.designs)")
                    LabeledContent("Units", value: "\(p.units)")
                    LabeledContent("Saves per year", value: Format.rupiah(p.idrPerYear))
                    LabeledContent("Energy saved", value: "\(Int(p.kwhPerYear).formatted()) kWh a year")
                    LabeledContent("Average OTTV", value: p.ottv.isFinite ? "\(p.ottv.formatted(.number.precision(.fractionLength(1)).locale(Locale(identifier: "en_US")))) W/m²" : "–")
                    LabeledContent("Payback", value: Format.years(p.paybackYears))
                } footer: {
                    Text("OTTV averaged over facade area × units. Payback combined the same way as on each result.")
                }
                Section("Designs that meet each goal") {
                    ForEach(p.passing.sorted { $0.key < $1.key }, id: \.key) { label, n in
                        LabeledContent(label, value: "\(n) of \(p.designs)")
                    }
                }
                Section("Included") {
                    ForEach(designs) { d in
                        LabeledContent(d.projectName, value: d.units == 1 ? "1 unit" : "\(d.units) units")
                    }
                }
            }
            .brandBackground()
            .navigationTitle("Summary")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } }
                ToolbarItem(placement: .primaryAction) {
                    Button("Export CSV", systemImage: "square.and.arrow.up") { exported = csv() }
                }
            }
            .sheet(item: $exported) { ShareSheet(items: [$0.url]).ignoresSafeArea() }
        }
    }

    /// One row per design, then the total.
    private func csv() -> ExportedFile? {
        var rows = ["Project,Facade,Site,Units,OTTV W/m2,Saves Rp per year (all units),kWh per year (all units)"]
        let q = { (s: String) in "\"\(s.replacingOccurrences(of: "\"", with: "\"\""))\"" }
        for d in designs {
            guard let s = d.summaryValue else { continue }
            let ottv = s.metrics.first { $0.key == "cooling" }.map { Format.metric($0) } ?? ""
            rows.append([q(d.projectName), q(d.facade), q(d.title), "\(d.units)", ottv,
                         "\(Int(s.savings.idrPerYear * Double(d.units)))", "\(Int(s.savings.kwhSaved * Double(d.units)))"]
                .joined(separator: ","))
        }
        let p = summary
        rows.append(["Total", "", "", "\(p.units)", "", "\(Int(p.idrPerYear))", "\(Int(p.kwhPerYear))"].joined(separator: ","))
        let url = FileManager.default.temporaryDirectory.appending(path: "envelope-gen-summary.csv")
        guard (try? rows.joined(separator: "\n").write(to: url, atomically: true, encoding: .utf8)) != nil else { return nil }
        return ExportedFile(url: url)
    }
}

/// Student or lecturer (#016): the calculation one step at a time, with why each group matters.
struct LearnSteps: View {
    let trace: CalculationTrace
    @State private var index = 0

    private var steps: [(group: String, step: CalculationTrace.Step)] {
        trace.groups.flatMap { g in g.steps.map { (g.group, $0) } }
    }

    var body: some View {
        let all = steps
        ScrollView {
        VStack(alignment: .leading, spacing: 16) {
            ProgressView(value: Double(index + 1), total: Double(max(all.count, 1)))
                .tint(Color.tangerine)
            Text("Step \(index + 1) of \(all.count)").font(.caption).foregroundStyle(.secondary)
            if all.indices.contains(index) {
                let (group, s) = all[index]
                Text(group).font(.caption.weight(.semibold)).foregroundStyle(.secondary)
                Text(s.label).font(.title3.weight(.semibold))
                if let why = LearnText.why[group] {
                    Label(why, systemImage: "lightbulb").font(.subheadline)
                        .fixedSize(horizontal: false, vertical: true)
                }
                VStack(alignment: .leading, spacing: 6) {
                    Text(s.formula).font(.callout.monospaced())
                    Text(s.subst).font(.callout.monospaced()).foregroundStyle(.secondary)
                    Text("= \(s.value.double.map { $0.formatted(.number.precision(.significantDigits(1...4))) } ?? "–") \(s.unit)")
                        .font(.headline.monospacedDigit())
                }
                .padding()
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(.regularMaterial, in: .rect(cornerRadius: 14))
            }
        }
        .padding()
        }
        .safeAreaInset(edge: .bottom) {
            // both the same size: half the width each
            HStack(spacing: 12) {
                Button { index -= 1 } label: { Text("Back").frame(maxWidth: .infinity) }
                    .buttonStyle(.bordered)
                    .controlSize(.large)
                    .disabled(index == 0)
                Button { index = min(index + 1, all.count - 1) } label: { Text("Next").frame(maxWidth: .infinity) }
                    .primaryAction()
                    .disabled(index + 1 >= all.count)
            }
            .padding()
            .background(.bar)
        }
        .navigationTitle("Learn step by step")
        .navigationBarTitleDisplayMode(.inline)
    }
}

/// Home owner (#016, user revision 2 Jan 2027): the facade is already designed; adjust the wall and the type, then
/// update this design in place (same site, material kept, Auto-design again).
struct HomeAdjustSection: View {
    @Bindable var design: Design
    @State private var az = 270
    @State private var width = 14.0
    @State private var ftype = "perf"
    @State private var updater = QuickstartModel()
    @State private var loaded = false

    private var catalog: EngineCatalog? { EngineHost.shared.cachedCatalog }
    private var params: JSONValue { design.paramsValue }
    private var changed: Bool {
        az != Int(params["az"]?.double ?? 270) || abs(width - (params["w"]?.double ?? 14)) > 0.01
            || ftype != (params["ftype"]?.string ?? "perf")
    }

    var body: some View {
        Section {
            Picker("Wall faces", selection: $az) {
                ForEach(Format.directions, id: \.az) { d in Text(d.name).tag(d.az) }
            }
            Stepper("Width \(Int(width)) m", value: $width, in: 2...60, step: 1)
            if let catalog {
                Picker("Facade type", selection: $ftype) {
                    ForEach(catalog.facadeTypes) { Text($0.name).tag($0.key) }
                }
            }
            if let p = updater.progress {
                ProgressView(value: p.fraction)
                Button("Cancel", role: .cancel) { updater.cancel() }
            } else if changed {
                Button("Update my facade", systemImage: "arrow.clockwise") { update() }
            }
            if let e = updater.error { Text(e).foregroundStyle(.red) }
        } header: {
            Text("Adjust")
        } footer: {
            Text("Updates this design with the same site and material.")
        }
        .onAppear {
            guard !loaded else { return }
            loaded = true
            reset()
        }
    }

    private func reset() {
        az = Int(params["az"]?.double ?? 270)
        width = (params["w"]?.double ?? 14).rounded()
        ftype = params["ftype"]?.string ?? "perf"
    }

    private func update() {
        guard let catalog, let lat = params["lat"]?.double, let lon = params["lon"]?.double else { return }
        let m = QuickstartModel()
        m.setSite(lat: lat, lon: lon, catalog: catalog)
        m.az = az
        m.width = width
        m.height = params["h"]?.double ?? 10
        m.goal = params["goal"]?.string ?? "bal"
        m.mat = params["mat"]?.string ?? "alu"
        m.setType(ftype, catalog: catalog)
        updater = m
        let type = catalog.facadeTypes.first { $0.key == m.ftype }?.name ?? m.ftype
        let material = catalog.materials.first { $0.key == m.mat }?.name ?? m.mat
        let city = m.city.map { catalog.cities[$0].name } ?? "Facade"
        m.run(engine: .shared, cityName: city, facadeName: "\(type) · \(material)") { new in
            // the title keeps the place; only the wall direction in it changes
            design.params = new.params
            design.summary = new.summary
            design.facade = new.facade
            design.title = design.title.replacingOccurrences(
                of: #"[a-z-]+ wall$"#, with: "\(Format.direction(az).lowercased()) wall", options: .regularExpression)
            design.engineVersion = new.engineVersion
            design.updatedAt = .now
            reset()
        }
    }
}
