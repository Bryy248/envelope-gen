import Foundation
import Observation

/// Who the user is (spec #014). Decides which Check modes show and what the result puts first.
enum Role: String, CaseIterable, Identifiable, Sendable {
    case homeOwner, designProfessional, developer, education

    var id: String { rawValue }

    var title: String {
        switch self {
        case .homeOwner: "Home owner"
        case .designProfessional: "Design professional"
        case .developer: "Developer"
        case .education: "Student or lecturer"
        }
    }

    var subtitle: String {
        switch self {
        case .homeOwner: "Check my house and see the savings"
        case .designProfessional: "Compare facade options for clients"
        case .developer: "Check many units at once"
        case .education: "Learn how facade performance is calculated"
        }
    }

    var symbol: String {
        switch self {
        case .homeOwner: "house"
        case .designProfessional: "pencil.and.ruler"
        case .developer: "building.2"
        case .education: "graduationcap"
        }
    }

    /// Check modes in the order they are offered.
    var modes: [CheckMode] {
        switch self {
        case .homeOwner: [.quickstart, .photo]
        case .designProfessional: [.quickstart, .photo, .compare]
        case .developer, .education: [.quickstart, .compare]
        }
    }

    /// Savings and payback above the technical metrics.
    var savingsFirst: Bool { self == .homeOwner || self == .developer }
    /// "How we calculate" open under every metric.
    var showsFormulas: Bool { self == .education }
    /// Savings multiplied by a number of units.
    var asksUnits: Bool { self == .developer }
}

enum CheckMode: String, CaseIterable, Identifiable, Hashable, Sendable {
    case quickstart, photo, compare
    var id: String { rawValue }

    var title: String {
        switch self {
        case .quickstart: "Quickstart"
        case .photo: "From a photo"
        case .compare: "Compare types"
        }
    }

    var subtitle: String {
        switch self {
        case .quickstart: "City, wall, facade type and goal"
        case .photo: "Match a facade you like"
        case .compare: "Two or three types side by side"
        }
    }

    var symbol: String {
        switch self {
        case .quickstart: "bolt"
        case .photo: "camera"
        case .compare: "rectangle.split.3x1"
        }
    }
}

/// The chosen role, kept in UserDefaults and mirrored to iCloud key-value storage so iPhone and iPad agree.
@MainActor
@Observable
final class RoleStore {
    static let key = "role"
    private let defaults: UserDefaults
    private let cloud: KeyValueStore

    private(set) var role: Role?

    init(defaults: UserDefaults = .standard, cloud: KeyValueStore = NSUbiquitousKeyValueStore.default) {
        self.defaults = defaults
        self.cloud = cloud
        role = (cloud.string(forKey: Self.key) ?? defaults.string(forKey: Self.key)).flatMap(Role.init(rawValue:))
    }

    func set(_ role: Role) {
        self.role = role
        defaults.set(role.rawValue, forKey: Self.key)
        cloud.set(role.rawValue, forKey: Self.key)
        cloud.synchronize()
    }

    /// Another device changed the role.
    func pullFromCloud() {
        if let r = cloud.string(forKey: Self.key).flatMap(Role.init(rawValue:)), r != role {
            role = r
            defaults.set(r.rawValue, forKey: Self.key)
        }
    }
}

/// The part of NSUbiquitousKeyValueStore the app uses (a fake in tests).
protocol KeyValueStore: AnyObject {
    func string(forKey: String) -> String?
    func set(_ value: Any?, forKey: String)
    @discardableResult func synchronize() -> Bool
}

extension NSUbiquitousKeyValueStore: KeyValueStore {}

/// Key-value store that lives for one launch (UI tests, previews).
final class MemoryKeyValueStore: KeyValueStore {
    private var values: [String: String] = [:]
    func string(forKey key: String) -> String? { values[key] }
    func set(_ value: Any?, forKey key: String) { values[key] = value as? String }
    func synchronize() -> Bool { true }
}
