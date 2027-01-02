import SwiftUI

/// A small picture of a facade type for the type cards (like the web's type thumbnails): the engine's own elevation
/// of that type on a 6 × 6 m wall, so the pattern is visible at 44 pt. Drawn once per type and colour scheme.
struct FacadeThumb: View {
    let type: String
    @Environment(\.colorScheme) private var scheme
    @State private var recording: ElevationRecording?

    @MainActor private static var cache: [String: ElevationRecording] = [:]

    var body: some View {
        ZStack {
            RoundedRectangle(cornerRadius: 8).fill(.quaternary)
            if let recording {
                ElevationCanvas(recording: recording, showsText: false)
                    .clipShape(.rect(cornerRadius: 8))
            }
        }
        .frame(width: 44, height: 44)
        .accessibilityHidden(true)
        .task(id: "\(type)-\(scheme == .dark)") {
            let key = "\(type)-\(scheme == .dark)"
            if let hit = Self.cache[key] { recording = hit; return }
            let input = QuickstartInput(city: 0, az: 180, w: 6, h: 6, ftype: type, mat: "alu", goal: "cool")
            guard let params = try? await EngineHost.shared.quickstart(input),
                  let rec = try? await EngineHost.shared.elevation(params, width: 88, dark: scheme == .dark)
            else { return }
            Self.cache[key] = rec
            recording = rec
        }
    }
}
