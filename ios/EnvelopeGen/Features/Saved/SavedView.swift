import SwiftData
import SwiftUI

/// Tab Saved: every check, newest first, searchable, swipe to delete.
struct SavedView: View {
    @Environment(\.modelContext) private var modelContext
    @Query(sort: \Design.updatedAt, order: .reverse) private var designs: [Design]
    @State private var query = ""
    @Environment(RoleStore.self) private var roles
    /// Developer (#016): pick several designs, then Summary
    @State private var selecting = false
    @State private var selection = Set<PersistentIdentifier>()
    @State private var summary = false
    var openSettings: (() -> Void)?

    private var shown: [Design] {
        query.isEmpty ? designs : designs.filter {
            "\($0.project) \($0.facade) \($0.title)".localizedCaseInsensitiveContains(query)
        }
    }

    var body: some View {
        NavigationStack {
            Group {
                if designs.isEmpty {
                    ContentUnavailableView(
                        "No saved designs",
                        systemImage: "folder",
                        description: Text("Every check you run is saved here.")
                    )
                } else {
                    List {
                        ForEach(shown) { d in
                            if selecting {
                                let on = selection.contains(d.persistentModelID)
                                Button {
                                    if on { selection.remove(d.persistentModelID) } else { selection.insert(d.persistentModelID) }
                                } label: {
                                    HStack(spacing: 12) {
                                        Image(systemName: on ? "checkmark.circle.fill" : "circle")
                                            .font(.title3)
                                            .foregroundStyle(on ? Color.accent : .secondary)
                                        DesignRow(design: d)
                                    }
                                }
                                .foregroundStyle(.primary)
                                .accessibilityAddTraits(on ? .isSelected : [])
                            } else {
                                NavigationLink(value: d) { DesignRow(design: d) }
                            }
                        }
                        .onDelete(perform: selecting ? nil : { offsets in
                            for i in offsets { modelContext.delete(shown[i]) }
                        })
                        .cardRows()
                    }
                    .searchable(text: $query, prompt: "Search saved designs")
                    .overlay {
                        if shown.isEmpty { ContentUnavailableView.search(text: query) }
                    }
                }
            }
            .brandBackground()
            .navigationTitle("Saved")
            .navigationDestination(for: Design.self) { ResultView(design: $0) }
            .safeAreaInset(edge: .bottom) {
                if selecting {
                    Button("Summary of \(selection.count)") { summary = true }
                        .primaryAction()
                        .disabled(selection.isEmpty)
                        .padding()
                }
            }
            .sheet(isPresented: $summary) {
                PortfolioSheet(designs: designs.filter { selection.contains($0.persistentModelID) })
            }
            .toolbar {
                if roles.role == .developer && !designs.isEmpty {
                    ToolbarItem(placement: .topBarLeading) {
                        Button(selecting ? "Cancel" : "Select") {
                            selecting.toggle()
                            selection.removeAll()
                        }
                    }
                }
                if let openSettings {
                    ToolbarItem(placement: .primaryAction) {
                        Button("Settings", systemImage: "gearshape", action: openSettings)
                    }
                }
            }
        }
    }
}
