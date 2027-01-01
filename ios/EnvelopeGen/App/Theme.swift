import SwiftUI

/// Brand colours (asset catalog). Lime is a fill with ink text on it; the accent is ink in light mode and lime in
/// dark mode, so links and checkmarks stay readable on both backgrounds.
extension Color {
    static let lime = Color("Lime")
    static let ink = Color("Ink")
}

extension View {
    /// The screen's main action: the system prominent button, filled lime with ink text.
    func primaryAction() -> some View {
        buttonStyle(.borderedProminent)
            .tint(.lime)
            .foregroundStyle(Color.ink)
            .controlSize(.large)
    }
}
