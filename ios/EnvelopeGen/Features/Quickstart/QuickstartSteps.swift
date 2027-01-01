import MapKit
import SwiftUI

/// One wizard step: progress at the top, its content, the primary button pinned to the bottom.
struct WizardStep<Content: View>: View {
    let title: String
    let step: Int
    var total = 4
    let button: String
    let enabled: Bool
    let action: () -> Void
    @ViewBuilder var content: Content

    var body: some View {
        content
            .navigationTitle(title)
            .navigationBarTitleDisplayMode(.inline)
            // fixed right under the navigation bar, edge to edge
            .safeAreaInset(edge: .top, spacing: 0) {
                StepProgress(step: step, total: total)
                    .padding(.horizontal)
                    .padding(.top, 2)
                    .padding(.bottom, 8)
                    .background(.bar)
            }
            .safeAreaInset(edge: .bottom) {
                Button(action: action) {
                    Text(button).frame(maxWidth: .infinity)
                }
                .primaryAction()
                .disabled(!enabled)
                .frame(maxWidth: 560)
                .padding()
                .frame(maxWidth: .infinity)
                .background(.bar)
            }
            // a focused task: the wizard hides the tab bar until the result
            .toolbar(.hidden, for: .tabBar)
    }
}

struct LocationStep: View {
    @Bindable var model: QuickstartModel
    let catalog: EngineCatalog
    let next: () -> Void
    @Environment(Permissions.self) private var permissions
    @State private var query = ""
    @State private var locating = false

    private var cities: [(Int, EngineCatalog.City)] {
        let all = Array(catalog.cities.enumerated())
        guard !query.isEmpty else { return all }
        return all.filter { $0.1.name.localizedCaseInsensitiveContains(query) }
    }

    var body: some View {
        WizardStep(title: "Location", step: 1, button: "Next", enabled: model.canContinue(from: .location), action: next) {
            List {
                if let i = model.city {
                    let c = catalog.cities[i]
                    Section {
                        Map(initialPosition: .region(MKCoordinateRegion(
                            center: CLLocationCoordinate2D(latitude: c.lat, longitude: c.lon),
                            span: MKCoordinateSpan(latitudeDelta: 0.6, longitudeDelta: 0.6)
                        ))) {
                            Marker(c.name, coordinate: CLLocationCoordinate2D(latitude: c.lat, longitude: c.lon))
                        }
                        .id(i)
                        .frame(height: 180)
                        .listRowInsets(EdgeInsets())
                        .allowsHitTesting(false)
                        .accessibilityLabel("Map of \(c.name)")
                    } footer: {
                        Text("\(c.name): \(Int(c.ghi).formatted()) kWh/m² of sun a year")
                    }
                }
                Section {
                    if permissions.location == .denied {
                        HStack {
                            Text("Location is off. Search for your city instead.")
                                .font(.subheadline).foregroundStyle(.secondary)
                            Spacer()
                            Button("Open Settings") { permissions.openSettings() }.buttonStyle(.borderless)
                        }
                    } else {
                        Button {
                            Task { await useMyLocation() }
                        } label: {
                            HStack {
                                Label("Use my location", systemImage: "location")
                                if locating { Spacer(); ProgressView() }
                            }
                        }
                        .disabled(locating)
                    }
                }
                Section("Cities") {
                    ForEach(cities, id: \.0) { i, city in
                        Button {
                            model.city = i
                        } label: {
                            HStack {
                                Text(city.name).foregroundStyle(.primary)
                                Spacer()
                                if model.city == i { Image(systemName: "checkmark").foregroundStyle(.tint) }
                            }
                        }
                        .accessibilityAddTraits(model.city == i ? .isSelected : [])
                    }
                }
            }
            .searchable(text: $query, prompt: "Search 98 cities")
        }
    }

    private func useMyLocation() async {
        locating = true
        defer { locating = false }
        if permissions.location == .notAsked { await permissions.requestLocation() }
        if let here = await permissions.currentLocation() {
            model.city = catalog.nearestCity(lat: here.coordinate.latitude, lon: here.coordinate.longitude)
        }
    }
}

struct WallStep: View {
    @Bindable var model: QuickstartModel
    let next: () -> Void
    @Environment(Permissions.self) private var permissions
    @State private var compass = false

    var body: some View {
        WizardStep(title: "Wall", step: 2, button: "Next", enabled: model.canContinue(from: .wall), action: next) {
            Form {
                Section { StepPreview(model: model) }
                Section {
                    Picker("Faces", selection: $model.az) {
                        ForEach(Format.directions, id: \.az) { d in Text(d.name).tag(d.az) }
                    }
                    if permissions.headingAvailable {
                        Toggle("Use compass", isOn: $compass)
                        if compass {
                            Text("Hold your phone flat with its top pointing away from the wall.")
                                .font(.subheadline).foregroundStyle(.secondary)
                        }
                    }
                } header: {
                    Text("Direction")
                }
                Section("Size") {
                    LabeledContent("Width (m)") {
                        TextField("Width (m)", value: $model.width, format: .number.precision(.fractionLength(0...1)))
                            .keyboardType(.decimalPad).multilineTextAlignment(.trailing)
                    }
                    LabeledContent("Height (m)") {
                        TextField("Height (m)", value: $model.height, format: .number.precision(.fractionLength(0...1)))
                            .keyboardType(.decimalPad).multilineTextAlignment(.trailing)
                    }
                    Stepper("\(max(1, Int((model.height / 3.2).rounded()))) floors", onIncrement: {
                        model.height = min(200, (model.height / 3.2).rounded() * 3.2 + 3.2)
                    }, onDecrement: {
                        model.height = max(3.2, (model.height / 3.2).rounded() * 3.2 - 3.2)
                    })
                }
            }
        }
        .onChange(of: compass) { _, on in on ? permissions.startHeading() : permissions.stopHeading() }
        .onChange(of: permissions.heading) { _, h in
            // the phone's top points away from the wall, so the wall faces the phone's heading
            if compass, let h { model.az = Format.snap(h) }
        }
        .onDisappear { permissions.stopHeading() }
    }
}

struct FacadeStep: View {
    @Bindable var model: QuickstartModel
    let catalog: EngineCatalog
    let next: () -> Void
    private let columns = [GridItem(.adaptive(minimum: 150), spacing: 12)]

    var body: some View {
        WizardStep(title: "Facade", step: 3, button: "Next", enabled: true, action: next) {
            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    StepPreview(model: model)
                    LazyVGrid(columns: columns, spacing: 12) {
                        ForEach(catalog.facadeTypes) { t in
                            Button {
                                model.setType(t.key, catalog: catalog)
                            } label: {
                                Text(t.name)
                                    .font(.subheadline.weight(.medium))
                                    .multilineTextAlignment(.leading)
                                    .frame(maxWidth: .infinity, minHeight: 56, alignment: .leading)
                                    .padding(12)
                                    .background(.background.secondary, in: .rect(cornerRadius: 12))
                                    .overlay {
                                        RoundedRectangle(cornerRadius: 12)
                                            .strokeBorder(model.ftype == t.key ? Color.accentColor : .clear, lineWidth: 2)
                                    }
                            }
                            .buttonStyle(.plain)
                            .accessibilityAddTraits(model.ftype == t.key ? .isSelected : [])
                        }
                    }
                    Text("Material").font(.headline)
                    VStack(spacing: 0) {
                        ForEach(catalog.materials(for: model.ftype)) { m in
                            Button {
                                model.mat = m.key
                            } label: {
                                HStack {
                                    VStack(alignment: .leading, spacing: 2) {
                                        Text(m.name).foregroundStyle(.primary)
                                        if let idr = m.idr, idr.count == 2 {
                                            Text("\(Format.rupiah(idr[0]))–\(Format.rupiah(idr[1]).dropFirst(3)) per m², estimate")
                                                .font(.caption).foregroundStyle(.secondary)
                                        }
                                    }
                                    Spacer()
                                    if model.mat == m.key { Image(systemName: "checkmark").foregroundStyle(.tint) }
                                }
                                .padding(.vertical, 10)
                                .contentShape(.rect)
                            }
                            .buttonStyle(.plain)
                            .accessibilityAddTraits(model.mat == m.key ? .isSelected : [])
                            Divider()
                        }
                    }
                }
                .padding()
                .frame(maxWidth: 720)
                .frame(maxWidth: .infinity)
            }
        }
    }
}

struct GoalStep: View {
    @Bindable var model: QuickstartModel
    let catalog: EngineCatalog
    let asksUnits: Bool
    let run: () -> Void

    /// Short names for the engine goals (`GOALS`).
    static let names: [String: String] = [
        "cool": "Lower cooling", "bal": "Balanced", "day": "Daylight, less glare",
        "en": "Lowest energy use", "cost": "Lowest cost",
    ]

    var body: some View {
        WizardStep(title: "Goal", step: 4, button: "Check facade", enabled: !model.running, action: run) {
            Form {
                Section { StepPreview(model: model) }
                Picker("What matters most?", selection: $model.goal) {
                    ForEach(catalog.goals) { g in Text(Self.names[g.key] ?? g.name).tag(g.key) }
                }
                .pickerStyle(.inline)
                if asksUnits {
                    Section {
                        Stepper("\(model.units) units", value: $model.units, in: 1...2000)
                    } footer: {
                        Text("Savings are multiplied by this number.")
                    }
                }
                if let p = model.progress {
                    Section {
                        VStack(alignment: .leading, spacing: 8) {
                            ProgressView(value: p.fraction)
                            Text(p.message ?? "Optimizing…").font(.subheadline).foregroundStyle(.secondary)
                        }
                        Button("Cancel", role: .cancel) { model.cancel() }
                    }
                }
                if let e = model.error {
                    Section { Text(e).foregroundStyle(.red) }
                }
            }
        }
    }
}

/// The design as answered so far (before Auto-design), redrawn when an answer changes.
struct StepPreview: View {
    let model: QuickstartModel
    @State private var params: JSONValue?

    var body: some View {
        Group {
            if let params {
                DesignViewer(params: params, height: 200)
            } else {
                ProgressView().frame(maxWidth: .infinity, minHeight: 240)
            }
        }
        .task(id: model.input) {
            guard let input = model.input else { return }
            // let quick edits settle before redrawing
            try? await Task.sleep(for: .milliseconds(250))
            guard !Task.isCancelled, let p = try? await EngineHost.shared.quickstart(input) else { return }
            params = p
        }
    }
}
