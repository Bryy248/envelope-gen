import SwiftData
import SwiftUI

enum CheckRoute: Hashable {
    case quickstart(QuickstartModel.Step)
    case compare(CompareStage)
    case photo(PhotoStage)
    /// Home owner after the pre-qualifier (#016): location, then straight to the facade
    case home
    case result(Design)
}

enum CompareStage: Hashable { case location, wall, types, table }
enum PhotoStage: Hashable { case photo, location, wall }

/// Tab Check: the modes of the user's role, then the last three checks.
struct CheckView: View {
    @Environment(RoleStore.self) private var roles
    @Environment(\.modelContext) private var modelContext
    @Query(sort: \Design.updatedAt, order: .reverse) private var designs: [Design]
    @Query(sort: \StudioPreset.createdAt, order: .reverse) private var presets: [StudioPreset]
    /// Design professional (#016): a preset picked on Check, applied when the new Quickstart starts
    @State private var pendingPreset: StudioPreset?

    @State private var path: [CheckRoute] = []
    @State private var quickstart = QuickstartModel()
    @State private var compare = CompareModel()
    @State private var photo = PhotoModel()
    /// the pre-qualifier's short path (#016)
    @State private var home = QuickstartModel()
    @State private var opening = false
    @State private var catalog: EngineCatalog?
    @State private var loadError: String?
    var openSettings: (() -> Void)?

    var body: some View {
        NavigationStack(path: $path) {
            List {
                Section { CheckHero(role: roles.role ?? .designProfessional) }
                    .listRowBackground(Color.clear)
                    .listRowInsets(EdgeInsets())
                if roles.role == .homeOwner {
                    Section {
                        PreQualifierCard {
                            home = QuickstartModel()
                            // a wall with afternoon sun faces west
                            home.az = 270
                            path = [.home]
                        }
                    }
                    .cardRows()
                }
                Section {
                    ForEach((roles.role ?? .designProfessional).modes) { mode in
                        NavigationLink(value: start(mode)) {
                            HStack(spacing: 14) {
                                Image(systemName: mode.symbol).font(.title2).frame(width: 36).foregroundStyle(.tint)
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(mode.title).font(.headline)
                                    Text(mode.subtitle).font(.subheadline).foregroundStyle(.secondary)
                                }
                            }
                            .padding(.vertical, 6)
                        }
                        .accessibilityLabel(mode.title)
                        .accessibilityHint(mode.subtitle)
                    }
                }
                .cardRows()
                if roles.role == .designProfessional, !presets.isEmpty, let catalog {
                    Section("Start from a preset") {
                        ForEach(presets.prefix(3)) { p in
                            Button {
                                pendingPreset = p
                                path = [.quickstart(.location)]
                            } label: {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(p.name).font(.headline)
                                    Text(presetText(p, catalog)).font(.subheadline).foregroundStyle(.secondary)
                                }
                                .padding(.vertical, 4)
                            }
                            .foregroundStyle(.primary)
                            .accessibilityLabel("Start from \(p.name)")
                            .accessibilityHint(presetText(p, catalog))
                        }
                    }
                    .cardRows()
                }
                if !designs.isEmpty {
                    Section("Recent") {
                        ForEach(designs.prefix(3)) { d in
                            NavigationLink(value: CheckRoute.result(d)) { DesignRow(design: d) }
                        }
                        // swipe to delete here too, not only in Saved (revision 2 Jan 2027)
                        .onDelete { offsets in
                            let recent = Array(designs.prefix(3))
                            for i in offsets { modelContext.delete(recent[i]) }
                        }
                    }
                    .cardRows()
                }
                if let loadError { Text(loadError).foregroundStyle(.red) }
            }
            .brandBackground()
            .navigationTitle("Check")
            .toolbar {
                if let openSettings {
                    ToolbarItem(placement: .primaryAction) {
                        Button("Settings", systemImage: "gearshape", action: openSettings)
                    }
                }
            }
            .navigationDestination(for: CheckRoute.self) { route in
                switch route {
                case .quickstart(let step): quickstartStep(step)
                case .compare(let stage): compareStage(stage)
                case .photo(let stage): photoStage(stage)
                case .home: homeStep()
                case .result(let design): ResultView(design: design)
                }
            }
        }
        .onChange(of: path) { old, new in
            // a new Quickstart starts from empty answers
            if old.isEmpty, new.first == .quickstart(.location) {
                quickstart = QuickstartModel()
                if let p = pendingPreset, let catalog {
                    quickstart.setType(p.ftype, catalog: catalog)
                    quickstart.mat = p.mat
                    quickstart.goal = p.goal
                }
                pendingPreset = nil
                // pre-qualifier (#016): a wall with afternoon sun starts the Wall step facing west
                if PreQualifier.decode(UserDefaults.standard.string(forKey: "preQualifier") ?? "").afternoonSun == true {
                    quickstart.az = 270
                }
            }
            if old.isEmpty, new.first == .compare(.location) { compare = CompareModel() }
            // the photo is dropped when the flow closes, it is never kept (spec #013)
            if old.isEmpty, new.first == .photo(.photo) { photo = PhotoModel() }
            if new.isEmpty, photo.image != nil { photo = PhotoModel() }
        }
        .task {
            do { catalog = try await EngineHost.shared.catalog() } catch { loadError = error.localizedDescription }
        }
    }


    /// "Perforated panel · Anodized aluminum · Balanced"
    private func presetText(_ p: StudioPreset, _ catalog: EngineCatalog) -> String {
        [catalog.facadeTypes.first { $0.key == p.ftype }?.name ?? p.ftype,
         catalog.materials.first { $0.key == p.mat }?.name ?? p.mat,
         catalog.goals.first { $0.key == p.goal }?.name ?? p.goal].joined(separator: " · ")
    }

    private func start(_ mode: CheckMode) -> CheckRoute {
        switch mode {
        case .quickstart: .quickstart(.location)
        case .compare: .compare(.location)
        case .photo: .photo(.photo)
        }
    }

    /// The pre-qualifier answered the wall (afternoon sun faces west); the defaults pick the facade. One step.
    @ViewBuilder
    private func homeStep() -> some View {
        if let catalog {
            LocationStep(model: home, catalog: catalog, step: 1, total: 1,
                         button: home.running ? "Designing…" : "Show my facade") {
                let name = home.city.map { catalog.cities[$0].name } ?? "Facade"
                let type = catalog.facadeTypes.first { $0.key == home.ftype }?.name ?? home.ftype
                let material = catalog.materials.first { $0.key == home.mat }?.name ?? home.mat
                home.run(engine: .shared, cityName: name, facadeName: "\(type) · \(material)") { design in
                    modelContext.insert(design)
                    path = [.result(design)]
                }
            }
            .safeAreaInset(edge: .top) {
                if let p = home.progress {
                    HStack(spacing: 12) {
                        ProgressView(value: p.fraction)
                        Button("Cancel", role: .cancel) { home.cancel() }
                    }
                    .padding()
                    .background(.bar)
                } else if let e = home.error {
                    Text(e).foregroundStyle(.red).padding().frame(maxWidth: .infinity).background(.bar)
                }
            }
        } else {
            ProgressView()
        }
    }

    @ViewBuilder
    private func photoStage(_ stage: PhotoStage) -> some View {
        if let catalog {
            switch stage {
            case .photo:
                PhotoStep(model: photo, catalog: catalog) { path.append(.photo(.location)) }
            case .location:
                LocationStep(model: photo.site, catalog: catalog, step: 2, total: 3) { path.append(.photo(.wall)) }
            case .wall:
                WallStep(model: photo.site, step: 3, total: 3, button: photo.running ? "Rebuilding…" : "Check facade",
                         sizeFromPhoto: photo.sizeText) {
                    photo.check(catalog: catalog) { design in
                        modelContext.insert(design)
                        // like Quickstart: the wizard closes, Back goes to Check
                        path = [.result(design)]
                    }
                }
                .safeAreaInset(edge: .top) {
                    if let p = photo.progress {
                        HStack(spacing: 12) {
                            ProgressView(value: p.fraction)
                            Button("Cancel", role: .cancel) { photo.cancel() }
                        }
                        .padding()
                        .background(.bar)
                    } else if let e = photo.error {
                        Text(e).foregroundStyle(.red).padding().frame(maxWidth: .infinity).background(.bar)
                    }
                }
            }
        } else {
            ProgressView()
        }
    }

    @ViewBuilder
    private func compareStage(_ stage: CompareStage) -> some View {
        if let catalog {
            switch stage {
            case .location:
                LocationStep(model: compare.site, catalog: catalog, total: 3) { path.append(.compare(.wall)) }
            case .wall:
                WallStep(model: compare.site, total: 3) { path.append(.compare(.types)) }
            case .types:
                CompareTypesStep(model: compare, catalog: catalog) { path.append(.compare(.table)) }
            case .table:
                CompareTable(model: compare, catalog: catalog) { row in openCompared(row, catalog: catalog) }
                    .overlay { if opening { ProgressView() } }
            }
        } else {
            ProgressView()
        }
    }

    /// Evaluate one compared type in full and save it, like a Quickstart result.
    private func openCompared(_ row: CompareModel.Row, catalog: EngineCatalog) {
        guard let params = compare.params(for: row), !opening else { return }
        opening = true
        Task {
            defer { opening = false }
            guard let out = try? await EngineHost.shared.run(.compute, params: params),
                  let S = out["S"], let summary = try? out["summary"]?.decode(ResultSummary.self)
            else { return }
            let type = catalog.facadeTypes.first { $0.key == row.type }?.name ?? row.type
            let matKey = if case .string(let m)? = S["mat"] { m } else { "" }
            let material = catalog.materials.first { $0.key == matKey }?.name ?? matKey
            let site = compare.site
            let city = site.city.map { catalog.cities[$0].name } ?? "Facade"
            let place = site.siteText.map { "Site \($0) near \(city)" } ?? city
            let design = Design(project: "", facade: "\(type) · \(material)",
                                title: "\(place), \(Format.direction(site.az).lowercased()) wall",
                                source: .compare, params: S, summary: summary,
                                engineVersion: EngineHost.shared.version ?? "")
            modelContext.insert(design)
            path.append(.result(design))
        }
    }

    @ViewBuilder
    private func quickstartStep(_ step: QuickstartModel.Step) -> some View {
        if let catalog {
            switch step {
            case .location:
                LocationStep(model: quickstart, catalog: catalog) { path.append(.quickstart(.wall)) }
            case .wall:
                WallStep(model: quickstart) { path.append(.quickstart(.facade)) }
            case .facade:
                FacadeStep(model: quickstart, catalog: catalog) { path.append(.quickstart(.goal)) }
            case .goal:
                GoalStep(model: quickstart, catalog: catalog, asksUnits: roles.role?.asksUnits ?? false) {
                    let name = quickstart.city.map { catalog.cities[$0].name } ?? "Facade"
                    let type = catalog.facadeTypes.first { $0.key == quickstart.ftype }?.name ?? quickstart.ftype
                    let material = catalog.materials.first { $0.key == quickstart.mat }?.name ?? quickstart.mat
                    quickstart.run(engine: .shared, cityName: name, facadeName: "\(type) · \(material)") { design in
                        design.units = quickstart.units
                        modelContext.insert(design)
                        path = [.result(design)]
                    }
                }
            }
        } else if let loadError {
            ContentUnavailableView("The calculation engine did not start", systemImage: "exclamationmark.triangle",
                                   description: Text(loadError))
        } else {
            ProgressView()
        }
    }
}

struct DesignRow: View {
    let design: Design

    var body: some View {
        // project name first and largest, then the facade and where, then the two headline numbers
        VStack(alignment: .leading, spacing: 3) {
            Text(design.projectName)
                .font(.headline)
                .foregroundStyle(design.project.isEmpty ? .secondary : .primary)
            Text([design.facade, design.title].filter { !$0.isEmpty }.joined(separator: " · "))
                .font(.subheadline)
            if let s = design.summaryValue, let cooling = s.metrics.first {
                Text("OTTV \(Format.metric(cooling)) \(cooling.unit) · saves \(Format.rupiah(s.savings.idrPerYear)) a year")
                    .font(.footnote).foregroundStyle(.secondary)
            }
        }
        .padding(.vertical, 2)
    }
}

/// Top of Check: large light type over the gradient, like the brand reference (revision 2 Jan 2027).
struct CheckHero: View {
    let role: Role

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            HStack {
                Text("Facade performance")
                Spacer()
                Text(role.title)
            }
            .font(.caption)
            .foregroundStyle(.secondary)
            Text("Check\na facade")
                .font(.system(size: 44, weight: .light))
                .lineSpacing(-6)
                .foregroundStyle(.primary)
            HStack(alignment: .top, spacing: 16) {
                Image(systemName: "asterisk")
                    .font(.system(size: 30, weight: .bold))
                    .foregroundStyle(.primary)
                    .accessibilityHidden(true)
                ForEach([("Cooling", "OTTV to SNI 6389"), ("Daylight", "sDA, glare"), ("Savings", "Rupiah a year")],
                        id: \.0) { title, detail in
                    VStack(alignment: .leading, spacing: 2) {
                        Text(title).font(.footnote.weight(.semibold))
                        Text(detail).font(.caption2).foregroundStyle(.secondary)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
            }
            .foregroundStyle(.primary)
        }
        .padding(20)
        .background(.ultraThinMaterial, in: .rect(cornerRadius: 28))
        .overlay { RoundedRectangle(cornerRadius: 28).strokeBorder(.white.opacity(0.5), lineWidth: 1) }
        .accessibilityElement(children: .combine)
    }
}
