import SwiftData
import SwiftUI

/// Tab Saved: every check, newest first, searchable, swipe to delete.
struct SavedView: View {
    @Environment(\.modelContext) private var modelContext
    @Query(sort: \Design.updatedAt, order: .reverse) private var designs: [Design]
    @State private var query = ""
    var openSettings: (() -> Void)?

    private var shown: [Design] {
        query.isEmpty ? designs : designs.filter { $0.title.localizedCaseInsensitiveContains(query) }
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
                            NavigationLink(value: d) { DesignRow(design: d) }
                        }
                        .onDelete { offsets in
                            for i in offsets { modelContext.delete(shown[i]) }
                        }
                    }
                    .searchable(text: $query, prompt: "Search saved designs")
                    .overlay {
                        if shown.isEmpty { ContentUnavailableView.search(text: query) }
                    }
                }
            }
            .navigationTitle("Saved")
            .navigationDestination(for: Design.self) { ResultView(design: $0) }
            .toolbar {
                if let openSettings {
                    ToolbarItem(placement: .primaryAction) {
                        Button("Settings", systemImage: "gearshape", action: openSettings)
                    }
                }
            }
        }
    }
}
