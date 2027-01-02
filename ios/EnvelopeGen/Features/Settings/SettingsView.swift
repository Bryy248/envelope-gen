import SwiftData
import SwiftUI

/// Settings (spec #013, #014): role, permissions, onboarding, data and the engine version.
struct SettingsView: View {
    @Environment(RoleStore.self) private var roles
    @Environment(Permissions.self) private var permissions
    @Environment(\.modelContext) private var modelContext
    @Environment(\.dismiss) private var dismiss
    @Query private var designs: [Design]
    @State private var confirmDelete = false
    @AppStorage(Exchange.key) private var fx = Exchange.defaultRate
    var showOnboarding: () -> Void
    var inSheet = false

    var body: some View {
        NavigationStack {
            Form {
                Section("Role") {
                    Picker("I am a", selection: Binding(get: { roles.role ?? .designProfessional }, set: roles.set)) {
                        ForEach(Role.allCases) { Text($0.title).tag($0) }
                    }
                }
                Section {
                    LabeledContent("Location", value: permissions.location.label)
                    LabeledContent("Camera", value: permissions.camera.label)
                    Button("Open iOS Settings") { permissions.openSettings() }
                } header: {
                    Text("Permissions")
                }
                Section {
                    Button("Show onboarding again", action: showOnboarding)
                }
                Section {
                    LabeledContent("Rp per US$") {
                        TextField("17500", value: $fx, format: .number.grouping(.never).locale(Locale(identifier: "en_US_POSIX")))
                            .keyboardType(.numberPad).multilineTextAlignment(.trailing)
                    }
                } header: {
                    Text("Exchange rate")
                } footer: {
                    Text("Used to show the facade cost and instalments in rupiah. Default Rp 17.500.")
                }
                if roles.role == .designProfessional { StudioPresetSettings() }
                Section {
                    LabeledContent("Saved designs", value: "\(designs.count)")
                    Button("Delete all designs", role: .destructive) { confirmDelete = true }
                        .disabled(designs.isEmpty)
                } header: {
                    Text("Data")
                } footer: {
                    Text("Designs stay on this device and sync through your iCloud account when it is on.")
                }
                Section("About") {
                    Link("Privacy policy", destination: URL(string: "https://envelope-gen.vercel.app/privacy")!)
                    LabeledContent("Engine", value: EngineHost.shared.version ?? "–")
                    LabeledContent("Version", value: Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "–")
                }
            }
            .brandBackground()
            .navigationTitle("Settings")
            .toolbar {
                if inSheet {
                    ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } }
                }
            }
            .confirmationDialog("Delete all \(designs.count) designs?", isPresented: $confirmDelete, titleVisibility: .visible) {
                Button("Delete all designs", role: .destructive) {
                    try? modelContext.delete(model: Design.self)
                }
            } message: {
                Text("They are removed from this device and from iCloud. This cannot be undone.")
            }
        }
    }
}
