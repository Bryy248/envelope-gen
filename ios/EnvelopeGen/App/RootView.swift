import SwiftUI

/// Top level (spec #013, #014). iPhone: tabs Check and Saved, Settings from the toolbar. iPad regular width: the same
/// tabs as a sidebar with Settings in it. Onboarding covers everything until a role is picked.
struct RootView: View {
    enum Section: Hashable { case check, saved, settings }

    @Environment(RoleStore.self) private var roles
    @Environment(\.horizontalSizeClass) private var sizeClass
    @State private var section = Section.check
    @State private var settingsSheet = false
    @State private var onboarding = false

    private var compact: Bool { sizeClass != .regular }

    var body: some View {
        TabView(selection: $section) {
            Tab("Check", systemImage: "building.2", value: .check) {
                CheckView(openSettings: compact ? { settingsSheet = true } : nil).tint(Color.accent)
            }
            Tab("Saved", systemImage: "folder", value: .saved) {
                SavedView(openSettings: compact ? { settingsSheet = true } : nil).tint(Color.accent)
            }
            // iPhone opens Settings from the toolbar; the iPad sidebar lists it
            if !compact {
                Tab("Settings", systemImage: "gearshape", value: .settings) {
                    SettingsView(showOnboarding: { onboarding = true }).tint(Color.accent)
                }
            }
        }
        .tabViewStyle(.sidebarAdaptable)
        // the selected tab in tangerine (user palette "Solar & Tangerine"): #FB9649 in dark mode, a deeper #C2561A in
        // light mode so the icon keeps 3:1 against the light tab bar; content keeps the ink/solar accent
        .tint(Color.tabAccent)
        .sheet(isPresented: $settingsSheet) {
            SettingsView(showOnboarding: {
                settingsSheet = false
                onboarding = true
            }, inSheet: true)
        }
        .fullScreenCover(isPresented: $onboarding) {
            OnboardingView { onboarding = false }
                .interactiveDismissDisabled()
        }
        .onAppear { if roles.role == nil { onboarding = true } }
    }
}
