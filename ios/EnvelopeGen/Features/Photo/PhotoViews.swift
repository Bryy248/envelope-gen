import PhotosUI
import SwiftUI

/// Step 1 of 3: pick or take a photo, see what was read, fix misread colour groups.
struct PhotoStep: View {
    @Bindable var model: PhotoModel
    let catalog: EngineCatalog
    let next: () -> Void
    @State private var item: PhotosPickerItem?
    @State private var camera = false
    @State private var showsRead = true
    private static let uiTest = ProcessInfo.processInfo.arguments.contains("-uiTest")

    var body: some View {
        WizardStep(title: "Photo", step: 1, total: 3, button: "Next",
                   enabled: model.report != nil && !model.running && !model.changed, action: next) {
            Form {
                if let image = model.image {
                    Section {
                        photo(image)
                        if model.overlay != nil { Toggle("Show what was read", isOn: $showsRead) }
                        sources
                    } footer: {
                        Text("Matched by colour and pattern, not by AI recognition. The photo stays on this device.")
                    }
                    if let p = model.progress {
                        Section {
                            ProgressView(value: p.fraction)
                            Text(p.message ?? "Reading…").font(.subheadline).foregroundStyle(.secondary)
                        }
                    }
                    if let r = model.report { read(r) }
                } else {
                    Section {
                        VStack(spacing: 12) {
                            Image(systemName: "photo.on.rectangle.angled").font(.system(size: 44)).foregroundStyle(.tint)
                            Text("A straight-on photo of one facade works best.").font(.subheadline)
                                .multilineTextAlignment(.center)
                        }
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 12)
                        sources
                    } footer: {
                        Text("The photo stays on this device and is not saved with the design.")
                    }
                }
                if let e = model.error { Section { Text(e).foregroundStyle(.red) } }
            }
        }
        .onChange(of: item) { _, new in
            guard let new else { return }
            Task {
                if let data = try? await new.loadTransferable(type: Data.self), let image = UIImage(data: data) {
                    model.load(image, base: catalog.params)
                }
                item = nil
            }
        }
        .fullScreenCover(isPresented: $camera) {
            CameraPicker { image in model.load(image, base: catalog.params) }.ignoresSafeArea()
        }
    }

    @ViewBuilder
    private var sources: some View {
        let title = model.image == nil ? "Choose a photo" : "Choose another photo"
        PhotosPicker(selection: $item, matching: .images) { Label(title, systemImage: "photo") }
        if UIImagePickerController.isSourceTypeAvailable(.camera) {
            Button("Take a photo", systemImage: "camera") { camera = true }
        }
        if Self.uiTest {
            Button("Use the test photo", systemImage: "testtube.2") { model.load(PhotoModel.testPhoto(), base: catalog.params) }
        }
    }

    private func photo(_ image: UIImage) -> some View {
        Image(uiImage: image)
            .resizable()
            .scaledToFit()
            .overlay {
                if showsRead, let overlay = model.overlay {
                    Image(uiImage: overlay).resizable().interpolation(.none).opacity(0.6)
                }
            }
            .clipShape(.rect(cornerRadius: 10))
            .frame(maxHeight: 320)
            .frame(maxWidth: .infinity)
            .accessibilityLabel(showsRead ? "Photo with what was read: wall, glass, frame and planting" : "Photo")
    }

    @ViewBuilder
    private func read(_ r: PrecedentReport) -> some View {
        Section {
            Label(r.close ? "Close match" : "Partial match",
                  systemImage: r.close ? "checkmark.circle.fill" : "exclamationmark.triangle.fill")
                .foregroundStyle(r.close ? .green : .orange)
            Text("Openings \(Int((r.iou * 100).rounded())) % overlap, colour difference ΔE \(r.dE.formatted(.number.precision(.fractionLength(1)).locale(Locale(identifier: "en_US")))). Close is at least 85 % and at most 10.")
                .font(.subheadline)
            ForEach(r.elements, id: \.self) { e in
                VStack(alignment: .leading, spacing: 2) {
                    HStack {
                        Text(e.kind).font(.subheadline.weight(.semibold))
                        if !e.measured { Text("assumed").font(.caption).foregroundStyle(.secondary) }
                    }
                    Text(e.detail).font(.caption)
                }
            }
            ForEach(r.warnings, id: \.self) { Text($0).font(.caption).foregroundStyle(.secondary) }
        } header: {
            Text("Read from the photo")
        }
        Section {
            ForEach(Array(r.clusters.enumerated()).filter { $0.element.share > 0.005 }, id: \.offset) { i, c in
                Picker(selection: Binding(get: { model.corrections[i] ?? c.label },
                                          set: { model.corrections[i] = $0 == c.label ? nil : $0 })) {
                    ForEach(PhotoModel.labels, id: \.self) { Text(PhotoModel.labelNames[$0] ?? $0).tag($0) }
                } label: {
                    HStack(spacing: 10) {
                        RoundedRectangle(cornerRadius: 4)
                            .fill(Color(red: c.rgb[0] / 255, green: c.rgb[1] / 255, blue: c.rgb[2] / 255))
                            .frame(width: 24, height: 24)
                            .overlay { RoundedRectangle(cornerRadius: 4).strokeBorder(.separator) }
                        Text("\(Int((c.share * 100).rounded())) % of the photo")
                    }
                }
                .accessibilityLabel("Colour group \(i + 1), \(Int((c.share * 100).rounded())) % of the photo")
            }
            Stepper("Floor height \(model.floorH.formatted(.number.precision(.fractionLength(1)).locale(Locale(identifier: "en_US")))) m",
                    value: $model.floorH, in: 2.4...6, step: 0.1)
            if model.changed {
                Button("Read again with these changes", systemImage: "arrow.clockwise") { model.read(base: catalog.params) }
                    .disabled(model.running)
            }
        } header: {
            Text("Colour groups")
        } footer: {
            Text("Change a group if the photo was misread, then read again.")
        }
    }
}

/// The system camera, for one photo.
private struct CameraPicker: UIViewControllerRepresentable {
    let done: (UIImage) -> Void
    @Environment(\.dismiss) private var dismiss

    func makeUIViewController(context: Context) -> UIImagePickerController {
        let c = UIImagePickerController()
        c.sourceType = .camera
        c.delegate = context.coordinator
        return c
    }

    func updateUIViewController(_ controller: UIImagePickerController, context: Context) {}
    func makeCoordinator() -> Coordinator { Coordinator(self) }

    final class Coordinator: NSObject, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
        let parent: CameraPicker
        init(_ parent: CameraPicker) { self.parent = parent }

        func imagePickerController(_ picker: UIImagePickerController,
                                   didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]) {
            if let image = info[.originalImage] as? UIImage { parent.done(image) }
            parent.dismiss()
        }

        func imagePickerControllerDidCancel(_ picker: UIImagePickerController) { parent.dismiss() }
    }
}
