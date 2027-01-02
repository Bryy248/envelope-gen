import SwiftUI

/// First launch (spec #014): pick a role (required), then allow location and camera (both optional).
struct OnboardingView: View {
    @Environment(RoleStore.self) private var roles
    @Environment(Permissions.self) private var permissions
    var onFinish: () -> Void

    @State private var picked: Role?
    @State private var step = Step.role

    enum Step { case role, permissions }

    var body: some View {
        NavigationStack {
            Group {
                switch step {
                case .role: roleStep
                case .permissions: permissionStep
                }
            }
            .frame(maxWidth: 560)
            .frame(maxWidth: .infinity)
        }
        .onAppear { picked = picked ?? roles.role }
    }

    private var roleStep: some View {
        List(Role.allCases) { role in
            Button {
                picked = role
            } label: {
                HStack(spacing: 14) {
                    Image(systemName: role.symbol)
                        .font(.title2)
                        .frame(width: 36)
                        .foregroundStyle(.tint)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(role.title).font(.headline)
                        Text(role.subtitle).font(.subheadline).foregroundStyle(.secondary)
                    }
                    Spacer()
                    if picked == role {
                        Image(systemName: "checkmark").foregroundStyle(.tint).fontWeight(.semibold)
                    }
                }
                .contentShape(.rect)
            }
            .buttonStyle(.plain)
            .accessibilityLabel(role.title)
            .accessibilityHint(role.subtitle)
            .accessibilityAddTraits(picked == role ? .isSelected : [])
        }
        .cardRows()
        .brandBackground()
        .navigationTitle("Who are you?")
        .safeAreaInset(edge: .bottom) {
            Button {
                if let picked { roles.set(picked) }
                step = .permissions
            } label: {
                Text("Continue").frame(maxWidth: .infinity)
            }
            .primaryAction()
            .disabled(picked == nil)
            .padding()
        }
    }

    private var permissionStep: some View {
        List {
            Section {
                PermissionRow(
                    title: "Location",
                    reason: "Find the nearest climate data for your city.",
                    symbol: "location",
                    status: permissions.location
                ) { await permissions.requestLocation() }
                PermissionRow(
                    title: "Camera",
                    reason: "Take a photo of a facade to match its pattern.",
                    symbol: "camera",
                    status: permissions.camera
                ) { await permissions.requestCamera() }
            } footer: {
                Text("Both are optional. You can change them later in Settings.")
            }
        }
        .brandBackground()
        .navigationTitle("Permissions")
        .navigationBarBackButtonHidden()
        .toolbar {
            ToolbarItem(placement: .topBarLeading) {
                Button("Back") { step = .role }
            }
        }
        .safeAreaInset(edge: .bottom) {
            Button(action: onFinish) {
                Text("Continue").frame(maxWidth: .infinity)
            }
            .primaryAction()
            .padding()
        }
    }
}

struct PermissionRow: View {
    let title: String
    let reason: String
    let symbol: String
    let status: Permissions.Status
    let request: () async -> Void

    var body: some View {
        HStack(alignment: .top, spacing: 14) {
            Image(systemName: symbol).font(.title3).frame(width: 32).foregroundStyle(.tint)
            VStack(alignment: .leading, spacing: 4) {
                Text(title).font(.headline)
                Text(reason).font(.subheadline).foregroundStyle(.secondary)
            }
            Spacer()
            if status == .notAsked {
                Button("Allow") { Task { await request() } }
                    .buttonStyle(.bordered)
            } else {
                Text(status.label).font(.subheadline).foregroundStyle(.secondary)
            }
        }
        .padding(.vertical, 4)
    }
}
