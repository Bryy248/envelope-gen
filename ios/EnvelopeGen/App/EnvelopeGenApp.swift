import SwiftData
import SwiftUI

@main
struct EnvelopeGenApp: App {
    @Environment(\.scenePhase) private var scenePhase
    /// UI tests start clean: no role, designs kept in memory only.
    private static let uiTest = ProcessInfo.processInfo.arguments.contains("-uiTest")
    @State private var roles = uiTest ? RoleStore(defaults: UserDefaults(suiteName: "uiTest")!, cloud: MemoryKeyValueStore()) : RoleStore()
    @State private var permissions = Permissions()

    init() {
        if Self.uiTest { UserDefaults().removePersistentDomain(forName: "uiTest") }
    }

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(roles)
                .environment(permissions)
                // start the engine page early so the first check does not wait for it
                .task { _ = try? await EngineHost.shared.catalog() }
                .onReceive(NotificationCenter.default.publisher(
                    for: NSUbiquitousKeyValueStore.didChangeExternallyNotification
                )) { _ in roles.pullFromCloud() }
        }
        .modelContainer(for: [Design.self, StudioPreset.self], inMemory: Self.uiTest)
        .onChange(of: scenePhase) { _, phase in
            if phase == .active { permissions.refresh() }
        }
    }
}
