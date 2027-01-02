import SwiftUI

/// The design drawn as a 2D elevation or a 3D model (segmented control), with a layer menu (Elevation, Heat, Wind,
/// Runoff), its legend and a full-screen button. Used by the result and, smaller, as the live preview in Quickstart.
struct DesignViewer: View {
    enum Mode: String, CaseIterable, Identifiable {
        case twoD = "2D", threeD = "3D"
        var id: String { rawValue }
    }

    let params: JSONValue
    var height: CGFloat = 260
    @State private var mode = Mode.twoD
    @State private var layer = FacadeLayer.plain
    @State private var fullScreen = false

    var body: some View {
        VStack(spacing: 10) {
            controls(fullScreenButton: true)
            // one 3D view at a time: the card steps aside while full screen is open
            if fullScreen {
                Color.clear.frame(height: height)
            } else {
                DesignCanvas(params: params, mode: mode, layer: layer)
                    .frame(height: height)
            }
        }
        .fullScreenCover(isPresented: $fullScreen) {
            NavigationStack {
                VStack(spacing: 12) {
                    controls(fullScreenButton: false).padding(.horizontal)
                    DesignCanvas(params: params, mode: mode, layer: layer)
                }
                .toolbar {
                    ToolbarItem(placement: .confirmationAction) { Button("Done") { fullScreen = false } }
                }
                .navigationBarTitleDisplayMode(.inline)
            }
        }
    }

    private func controls(fullScreenButton: Bool) -> some View {
        HStack(spacing: 10) {
            Picker("View", selection: $mode) {
                ForEach(Mode.allCases) { Text($0.rawValue).tag($0) }
            }
            .pickerStyle(.segmented)
            .frame(maxWidth: 160)
            Picker("Layer", selection: $layer) {
                ForEach(FacadeLayer.allCases) { Text($0.title).tag($0) }
            }
            .pickerStyle(.menu)
            .labelsHidden()
            .fixedSize()
            Spacer(minLength: 0)
            if fullScreenButton {
                Button("Full screen", systemImage: "arrow.up.left.and.arrow.down.right") { fullScreen = true }
                    .labelStyle(.iconOnly)
                    .buttonStyle(.bordered)
                    .buttonBorderShape(.circle)
            }
        }
    }
}

/// Draws one view of the design in one layer. Drawings come from a `DrawingStore`: every layer of the current design
/// is fetched once (the chosen one first, the rest in parallel), the 3D geometry once per design, so switching layers
/// or 2D/3D only swaps what is already there.
struct DesignCanvas: View {
    let params: JSONValue
    let mode: DesignViewer.Mode
    let layer: FacadeLayer
    @Environment(\.colorScheme) private var scheme

    /// the same design in the same scheme shares one store, also across views (card, full screen)
    private var key: String { "\(params.stableData.hashValue)-\(scheme == .dark)" }
    private var store: DrawingStore { DrawingStore.for(key) }

    var body: some View {
        VStack(spacing: 8) {
            ZStack {
                switch mode {
                case .twoD:
                    if let rec = store.recordings[layer] {
                        ElevationCanvas(recording: rec)
                            .accessibilityLabel("Facade elevation, \(layer.title) layer")
                    }
                case .threeD:
                    // one scene per design; a new layer only changes its texture
                    if let geometry = store.geometry, let texture = store.textures[layer] {
                        FacadeScene(geometry: geometry, texture: texture).id(key)
                    }
                }
                if let error = store.error {
                    Text(error).font(.footnote).foregroundStyle(.secondary)
                } else if !store.ready(layer, threeD: mode == .threeD) {
                    ProgressView()
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            if let legend = store.recordings[layer]?.legend { LegendBar(legend: legend) }
        }
        .task(id: "\(key)-\(mode.rawValue)-\(layer.rawValue)") {
            await store.show(layer, threeD: mode == .threeD, params: params, dark: scheme == .dark, key: key)
        }
    }

    /// The wall part of the drawing as an image, for the 3D facade (1024 px across).
    @MainActor
    static func texture(_ rec: ElevationRecording) -> CGImage? {
        let r = rec.wallRect
        guard r.width > 0, r.height > 0 else { return nil }
        let view = ElevationCanvas(recording: rec, showsText: false)
            .frame(width: rec.w, height: rec.h)
            .offset(x: -r.minX, y: -r.minY)
            .frame(width: r.width, height: r.height, alignment: .topLeading)
            .clipped()
        let renderer = ImageRenderer(content: view)
        renderer.scale = 1024 / r.width
        return renderer.cgImage
    }
}

/// Drawings of one design (in one colour scheme): elevation per layer, 3D texture per layer, 3D geometry. Each item
/// is requested once even when several views ask for it at the same time; a new design or scheme starts over, and
/// answers for the old one are dropped.
@MainActor
@Observable
final class DrawingStore {
    /// the last few designs, so reopening a result or going full screen finds its drawings ready
    @ObservationIgnored private static var stores: [(key: String, store: DrawingStore)] = []

    static func `for`(_ key: String) -> DrawingStore {
        if let hit = stores.first(where: { $0.key == key }) { return hit.store }
        let s = DrawingStore()
        s.key = key
        stores.insert((key, s), at: 0)
        if stores.count > 3 { stores.removeLast() }
        return s
    }

    private(set) var recordings: [FacadeLayer: ElevationRecording] = [:]
    private(set) var textures: [FacadeLayer: CGImage] = [:]
    private(set) var geometry: FacadeGeometry?
    private(set) var error: String?

    @ObservationIgnored private var key = ""
    @ObservationIgnored private var pending: [FacadeLayer: Task<ElevationRecording, Error>] = [:]
    @ObservationIgnored private var pendingGeometry: Task<FacadeGeometry, Error>?

    func ready(_ layer: FacadeLayer, threeD: Bool) -> Bool {
        threeD ? geometry != nil && textures[layer] != nil : recordings[layer] != nil
    }

    /// Make `layer` visible, then fetch the other layers in the background.
    func show(_ layer: FacadeLayer, threeD: Bool, params: JSONValue, dark: Bool, key: String) async {
        if key != self.key { reset(key) }
        error = nil
        do {
            async let geo: FacadeGeometry? = threeD ? geometry(params) : nil
            let rec = try await recording(layer, params: params, dark: dark)
            if threeD, textures[layer] == nil, key == self.key { textures[layer] = DesignCanvas.texture(rec) }
            _ = try await geo
        } catch is CancellationError {
            return
        } catch {
            if key == self.key { self.error = error.localizedDescription }
            return
        }
        // the rest, so the next switch is instant; runs even if this view task is cancelled
        for other in FacadeLayer.allCases where other != layer {
            Task { [weak self] in
                guard let self, let rec = try? await self.recording(other, params: params, dark: dark),
                      key == self.key, threeD, self.textures[other] == nil
                else { return }
                self.textures[other] = DesignCanvas.texture(rec)
            }
        }
    }

    private func reset(_ key: String) {
        self.key = key
        pending.values.forEach { $0.cancel() }
        pendingGeometry?.cancel()
        pending = [:]
        pendingGeometry = nil
        recordings = [:]
        textures = [:]
        geometry = nil
    }

    private func recording(_ layer: FacadeLayer, params: JSONValue, dark: Bool) async throws -> ElevationRecording {
        if let r = recordings[layer] { return r }
        let key = self.key
        let task = pending[layer] ?? Task {
            try await EngineHost.shared.elevation(params, width: 720, dark: dark, layer: layer)
        }
        pending[layer] = task
        let r = try await task.value
        if key == self.key {
            recordings[layer] = r
            pending[layer] = nil
        }
        return r
    }

    private func geometry(_ params: JSONValue) async throws -> FacadeGeometry {
        if let g = geometry { return g }
        let key = self.key
        let task = pendingGeometry ?? Task {
            let model = try await EngineHost.shared.model(params)
            // parsing and flattening the OBJ (tens of thousands of triangles) stays off the main thread
            return await Task.detached(priority: .userInitiated) { FacadeGeometry(model) }.value
        }
        pendingGeometry = task
        let g = try await task.value
        if key == self.key {
            geometry = g
            pendingGeometry = nil
        }
        return g
    }
}

/// Low → high colour bar with its two end labels.
struct LegendBar: View {
    let legend: ElevationRecording.Legend

    var body: some View {
        HStack(spacing: 8) {
            Text(legend.lo).font(.caption).foregroundStyle(.secondary)
            LinearGradient(
                colors: legend.stops.map { c in
                    Color(.sRGB, red: c[0] / 255, green: c[1] / 255, blue: c[2] / 255, opacity: c.count > 3 ? c[3] : 1)
                },
                startPoint: .leading, endPoint: .trailing
            )
            .frame(height: 8)
            .clipShape(.capsule)
            Text(legend.hi).font(.caption).foregroundStyle(.secondary)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Colour scale from \(legend.lo) to \(legend.hi)")
    }
}

/// Wizard progress: one bar per step across the full width, filled up to the current step.
struct StepProgress: View {
    let step: Int
    let total: Int

    var body: some View {
        HStack(spacing: 6) {
            ForEach(1...total, id: \.self) { i in
                Capsule()
                    .fill(i <= step ? AnyShapeStyle(LinearGradient(colors: [.solar, .tangerine], startPoint: .leading, endPoint: .trailing)) : AnyShapeStyle(.quaternary))
                    .overlay {
                        if i <= step { Capsule().strokeBorder(Color.ink.opacity(0.12), lineWidth: 0.5) }
                    }
                    .frame(maxWidth: .infinity)
                    .frame(height: 6)
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Step \(step) of \(total)")
    }
}
