import SwiftUI

/// Brand colours (asset catalog), palette "Solar & Tangerine" (revision 2 Jan 2027). Solar and tangerine are fills with
/// ink text on them; the accent is ink in light mode and solar in dark mode, so links and checkmarks stay readable.
extension Color {
    static let solar = Color("Solar")
    static let tangerine = Color("Tangerine")
    static let ink = Color("Ink")
    /// selected tab: tangerine, deeper in light mode for contrast
    static let tabAccent = Color("TabAccent")
    static let accent = Color("AccentColor")
    /// main button: ink in light mode, solar in dark mode, so it stands out from the solar–tangerine gradient
    static let primaryFill = Color("PrimaryFill")
    static let onPrimary = Color("OnPrimary")
}

extension View {
    /// The screen's main action: the system prominent button, an ink pill with white text in light mode (a solar
    /// pill vanished against the solar end of the gradient) and a solar pill with ink text in dark mode.
    func primaryAction() -> some View {
        buttonStyle(.borderedProminent)
            .tint(.primaryFill)
            .foregroundStyle(Color.onPrimary)
            .controlSize(.large)
    }

    /// The soft solar–tangerine gradient behind a screen; lists and forms drop their own grey so it shows through.
    func brandBackground() -> some View {
        scrollContentBackground(.hidden)
            .background { BrandGradient().ignoresSafeArea() }
    }

    /// Rows as frosted cards over the gradient (system material, so text contrast follows the system).
    func cardRows() -> some View {
        listRowBackground(Rectangle().fill(.regularMaterial))
    }
}

/// A blurred field of solar, tangerine and warm neutrals (MeshGradient, iOS 18). Static, so it costs nothing while
/// scrolling and needs no Reduce Motion handling.
struct BrandGradient: View {
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        MeshGradient(
            width: 3, height: 3,
            points: [
                [0, 0], [0.55, 0], [1, 0],
                [0, 0.45], [0.62, 0.52], [1, 0.4],
                [0, 1], [0.45, 1], [1, 1],
            ],
            colors: scheme == .dark ? dark : light
        )
    }

    private var light: [Color] {
        [
            Color(hex: 0xF4F1EB), Color(hex: 0xF7EFD8), Color(hex: 0xF3EEE6),
            Color(hex: 0xFBE9A6), Color(hex: 0xF6F1E8), Color(hex: 0xFDE3C6),
            Color(hex: 0xF9D849), Color(hex: 0xFBC48A), Color(hex: 0xFB9649),
        ]
    }

    private var dark: [Color] {
        [
            Color(hex: 0x141210), Color(hex: 0x1A1612), Color(hex: 0x141210),
            Color(hex: 0x2A2210), Color(hex: 0x161310), Color(hex: 0x2E1C10),
            Color(hex: 0x4A3C0E), Color(hex: 0x3A2612), Color(hex: 0x5A2E12),
        ]
    }
}

extension Color {
    init(hex: UInt32) {
        self.init(.sRGB, red: Double((hex >> 16) & 255) / 255, green: Double((hex >> 8) & 255) / 255,
                  blue: Double(hex & 255) / 255)
    }
}
