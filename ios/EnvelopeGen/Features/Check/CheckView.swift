import SwiftData
import SwiftUI

enum CheckRoute: Hashable {
    case quickstart(QuickstartModel.Step)
    case mode(CheckMode)
    case result(Design)
}

/// Tab Check: the modes of the user's role, then the last three checks.
struct CheckView: View {
    @Environment(RoleStore.self) private var roles
    @Environment(\.modelContext) private var modelContext
    @Query(sort: \Design.updatedAt, order: .reverse) private var designs: [Design]

    @State private var path: [CheckRoute] = []
    @State private var quickstart = QuickstartModel()
    @State private var catalog: EngineCatalog?
    @State private var loadError: String?
    var openSettings: (() -> Void)?

    var body: some View {
        NavigationStack(path: $path) {
            List {
                Section {
                    ForEach((roles.role ?? .designProfessional).modes) { mode in
                        NavigationLink(value: mode == .quickstart ? CheckRoute.quickstart(.location) : .mode(mode)) {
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
                if !designs.isEmpty {
                    Section("Recent") {
                        ForEach(designs.prefix(3)) { d in
                            NavigationLink(value: CheckRoute.result(d)) { DesignRow(design: d) }
                        }
                    }
                }
                if let loadError { Text(loadError).foregroundStyle(.red) }
            }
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
                case .mode(let mode):
                    ContentUnavailableView(mode.title, systemImage: mode.symbol)
                case .result(let design): ResultView(design: design)
                }
            }
        }
        .onChange(of: path) { old, new in
            // a new Quickstart starts from empty answers
            if old.isEmpty, new.first == .quickstart(.location) { quickstart = QuickstartModel() }
        }
        .task {
            do { catalog = try await EngineHost.shared.catalog() } catch { loadError = error.localizedDescription }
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
                    quickstart.run(engine: .shared, cityName: name) { design in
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
        VStack(alignment: .leading, spacing: 2) {
            Text(design.title)
            if let s = design.summaryValue, let cooling = s.metrics.first {
                Text("OTTV \(Format.metric(cooling)) \(cooling.unit) · saves \(Format.rupiah(s.savings.idrPerYear)) a year")
                    .font(.subheadline).foregroundStyle(.secondary)
            }
        }
    }
}
