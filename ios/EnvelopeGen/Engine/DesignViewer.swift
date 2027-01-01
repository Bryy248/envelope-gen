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

/// Loads and draws one view of the design in one layer; reloads when the design, layer or colour scheme changes.
/// The 3D model is textured with the same drawing, so both views always show the same colours.
struct DesignCanvas: View {
    let params: JSONValue
    let mode: DesignViewer.Mode
    let layer: FacadeLayer
    @Environment(\.colorScheme) private var scheme
    @Environment(\.displayScale) private var displayScale
    @State private var elevation: ElevationRecording?
    @State private var model: FacadeModel?
    @State private var texture: CGImage?
    @State private var error: String?

    var body: some View {
        VStack(spacing: 8) {
            ZStack {
                switch mode {
                case .twoD:
                    if let elevation {
                        ElevationCanvas(recording: elevation)
                            .accessibilityLabel("Facade elevation, \(layer.title) layer")
                    }
                case .threeD:
                    if let model, let texture {
                        FacadeScene(model: model, texture: texture).id("\(model.obj.count)-\(layer.rawValue)-\(scheme)")
                    }
                }
                if let error {
                    Text(error).font(.footnote).foregroundStyle(.secondary)
                } else if (mode == .twoD && elevation == nil) || (mode == .threeD && (model == nil || texture == nil)) {
                    ProgressView()
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            if let legend = elevation?.legend { LegendBar(legend: legend) }
        }
        .task(id: "\(params.data.hashValue)-\(mode.rawValue)-\(layer.rawValue)-\(scheme == .dark)") { await load() }
    }

    private func load() async {
        error = nil
        do {
            let engine = EngineHost.shared
            let rec = try await engine.elevation(params, width: 720, dark: scheme == .dark, layer: layer)
            elevation = rec
            if mode == .threeD {
                model = try await engine.model(params)
                texture = Self.texture(rec)
            }
        } catch is CancellationError {
        } catch {
            self.error = error.localizedDescription
        }
    }

    /// The wall part of the drawing as an image, for the 3D facade (1024 px across).
    @MainActor
    static func texture(_ rec: ElevationRecording) -> CGImage? {
        let r = rec.wallRect
        guard r.width > 0, r.height > 0 else { return nil }
        let view = ElevationCanvas(recording: rec)
            .frame(width: rec.w, height: rec.h)
            .offset(x: -r.minX, y: -r.minY)
            .frame(width: r.width, height: r.height, alignment: .topLeading)
            .clipped()
        let renderer = ImageRenderer(content: view)
        renderer.scale = 1024 / r.width
        return renderer.cgImage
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
                    .fill(i <= step ? AnyShapeStyle(Color.lime) : AnyShapeStyle(.quaternary))
                    .overlay {
                        if i <= step { Capsule().strokeBorder(Color.ink.opacity(0.15), lineWidth: 0.5) }
                    }
                    .frame(maxWidth: .infinity)
                    .frame(height: 6)
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Step \(step) of \(total)")
    }
}
