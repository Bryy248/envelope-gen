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
            .brandBackground()
            .navigationTitle(title)
            .navigationBarTitleDisplayMode(.inline)
            // fixed right under the navigation bar, edge to edge; transparent over the brand gradient
            .safeAreaInset(edge: .top, spacing: 0) {
                StepProgress(step: step, total: total)
                    .padding(.horizontal)
                    .padding(.top, 2)
                    .padding(.bottom, 8)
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
            }
            // a focused task: the wizard hides the tab bar until the result
            .toolbar(.hidden, for: .tabBar)
    }
}

struct LocationStep: View {
    @Bindable var model: QuickstartModel
    let catalog: EngineCatalog
    /// position and steps in this wizard (Quickstart 1 of 4, Compare 1 of 3, From a photo 2 of 3)
    var step = 1
    var total = 4
    var button = "Next"
    let next: () -> Void
    @Environment(Permissions.self) private var permissions
    @State private var query = ""
    @State private var locating = false
    /// typed coordinates; the site is set once both are there, so neither field shows a value the user did not type
    @State private var latDraft: Double?
    @State private var lonDraft: Double?

    private var cities: [(Int, EngineCatalog.City)] {
        let all = Array(catalog.cities.enumerated())
        guard !query.isEmpty else { return all }
        return all.filter { $0.1.name.localizedCaseInsensitiveContains(query) }
    }

    var body: some View {
        WizardStep(title: "Location", step: step, total: total, button: button, enabled: model.canContinue(from: .location),
                   action: next) {
            List {
                // in the list rather than `.searchable`, whose field sits in the navigation bar above the step
                // progress; this keeps the order title, progress, search (revision 2 Jan 2027)
                Section {
                    HStack(spacing: 8) {
                        Image(systemName: "magnifyingglass").foregroundStyle(.secondary)
                        TextField("Search 98 cities", text: $query)
                            .textInputAutocapitalization(.words)
                            .autocorrectionDisabled()
                            .submitLabel(.search)
                        if !query.isEmpty {
                            Button("Clear search", systemImage: "xmark.circle.fill") { query = "" }
                                .labelStyle(.iconOnly)
                                .foregroundStyle(.secondary)
                                .buttonStyle(.plain)
                        }
                    }
                }
                if let i = model.city {
                    let c = catalog.cities[i]
                    let exact = model.lat.flatMap { la in model.lon.map { CLLocationCoordinate2D(latitude: la, longitude: $0) } }
                    let pin = exact ?? CLLocationCoordinate2D(latitude: c.lat, longitude: c.lon)
                    Section {
                        // tap the map to put the site exactly there (revision 2 Jan 2027)
                        MapReader { proxy in
                            Map(initialPosition: .region(MKCoordinateRegion(
                                center: pin,
                                span: exact == nil ? MKCoordinateSpan(latitudeDelta: 0.6, longitudeDelta: 0.6)
                                    : MKCoordinateSpan(latitudeDelta: 0.02, longitudeDelta: 0.02)
                            )), interactionModes: [.zoom]) {
                                Marker(exact == nil ? c.name : "Site", coordinate: pin)
                            }
                            .onTapGesture { p in
                                if let here = proxy.convert(p, from: .local) {
                                    model.setSite(lat: here.latitude, lon: here.longitude, catalog: catalog)
                                }
                            }
                        }
                        // a new site recentres the map
                        .id("\(i)-\(model.lat ?? 0)-\(model.lon ?? 0)")
                        .frame(height: 200)
                        .listRowInsets(EdgeInsets())
                        .accessibilityLabel(exact == nil ? "Map of \(c.name)" : "Map of the site near \(c.name)")
                    } footer: {
                        Text(exact == nil ? "\(c.name): \(Int(c.ghi).formatted()) kWh/m² of sun a year. Tap the map to set the exact site."
                             : "Climate data from \(c.name), the nearest city.")
                    }
                }
                Section {
                    LabeledContent("Latitude") {
                        TextField("-6.17540", value: latBinding, format: Self.degrees)
                            .keyboardType(.numbersAndPunctuation).multilineTextAlignment(.trailing)
                    }
                    LabeledContent("Longitude") {
                        TextField("106.82720", value: lonBinding, format: Self.degrees)
                            .keyboardType(.numbersAndPunctuation).multilineTextAlignment(.trailing)
                    }
                    if model.lat != nil {
                        Button("Use the city centre instead", role: .destructive) {
                            if let i = model.city { model.setCity(i) }
                        }
                    }
                } header: {
                    Text("Exact site")
                } footer: {
                    Text("Degrees with a decimal point, e.g. -6.17540. South and west are negative.")
                }
                .onAppear { (latDraft, lonDraft) = (model.lat, model.lon) }
                // map taps and "Use my location" fill both fields
                .onChange(of: model.lat) { _, v in latDraft = v }
                .onChange(of: model.lon) { _, v in lonDraft = v }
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
                            model.setCity(i)
                        } label: {
                            HStack {
                                Text(city.name).foregroundStyle(.primary)
                                Spacer()
                                if model.city == i && model.lat == nil { Image(systemName: "checkmark").foregroundStyle(.tint) }
                            }
                        }
                        .accessibilityAddTraits(model.city == i ? .isSelected : [])
                    }
                }
            }
        }
    }

    private func useMyLocation() async {
        locating = true
        defer { locating = false }
        if permissions.location == .notAsked { await permissions.requestLocation() }
        if let here = await permissions.currentLocation() {
            model.setSite(lat: here.coordinate.latitude, lon: here.coordinate.longitude, catalog: catalog)
        }
    }

    /// Coordinates always use a decimal point, whatever the device's number format (an Indonesian locale would read
    /// "-6.1754" as -6 with a thousands separator).
    static let degrees = FloatingPointFormatStyle<Double>.number
        .precision(.fractionLength(0...5))
        .grouping(.never)
        .locale(Locale(identifier: "en_US_POSIX"))

    /// Latitude and longitude fields: the exact site is set when both hold a number.
    private var latBinding: Binding<Double?> {
        Binding(get: { latDraft }, set: { v in
            latDraft = v
            applyDraft()
        })
    }

    private var lonBinding: Binding<Double?> {
        Binding(get: { lonDraft }, set: { v in
            lonDraft = v
            applyDraft()
        })
    }

    private func applyDraft() {
        if let la = latDraft, let lo = lonDraft { model.setSite(lat: la, lon: lo, catalog: catalog) }
    }
}

struct WallStep: View {
    @Bindable var model: QuickstartModel
    var step = 2
    var total = 4
    var button = "Next"
    /// From a photo: the size comes from the photo, so it is shown, not asked
    var sizeFromPhoto: String?
    let next: () -> Void
    @Environment(Permissions.self) private var permissions
    @State private var compass = false

    var body: some View {
        WizardStep(title: "Wall", step: step, total: total, button: button, enabled: model.canContinue(from: .wall),
                   action: next) {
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
                if let sizeFromPhoto {
                    Section("Size") { Text(sizeFromPhoto) }
                } else {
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
    @Environment(RoleStore.self) private var roles
    private let columns = [GridItem(.adaptive(minimum: 150), spacing: 12)]

    var body: some View {
        WizardStep(title: "Facade", step: 3, button: "Next", enabled: true, action: next) {
            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    StepPreview(model: model)
                    if roles.role == .designProfessional { StudioPresetBar(model: model, catalog: catalog) }
                    LazyVGrid(columns: columns, spacing: 12) {
                        ForEach(catalog.facadeTypes) { t in
                            Button {
                                model.setType(t.key, catalog: catalog)
                            } label: {
                                HStack(spacing: 10) {
                                    FacadeThumb(type: t.key)
                                    Text(t.name)
                                        .font(.subheadline.weight(.medium))
                                        .multilineTextAlignment(.leading)
                                }
                                .frame(maxWidth: .infinity, minHeight: 56, alignment: .leading)
                                .padding(10)
                                    .background(.regularMaterial, in: .rect(cornerRadius: 12))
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
                Section("Project name") {
                    TextField("e.g. Menteng house", text: $model.project)
                        .textInputAutocapitalization(.words)
                        .submitLabel(.done)
                }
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
