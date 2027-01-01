import Foundation

/// A job of the shared engine (`envelope-gen/src/workers/jobs.ts`, type `Job`). Only the jobs the app uses.
enum EngineJob: Sendable, Equatable {
    /// Evaluate the design as it is.
    case compute
    /// Auto-design towards the design's goal; `lockMaterial` keeps the material the user picked.
    case optimize(lockMaterial: Bool)
    /// Auto-design of kinetic facades.
    case kinetic(lockMaterial: Bool)
    /// Metrics of every facade type for the same site (Compare).
    case compareAll
    /// Designs where no glance metric is far from its best (#012).
    case sweetSpot
    /// Match type, motif and material to the loaded photo.
    case matchImage

    var kind: String {
        switch self {
        case .compute: "compute"
        case .optimize: "optimize"
        case .kinetic: "kinetic"
        case .compareAll: "compareAll"
        case .sweetSpot: "sweetSpot"
        case .matchImage: "matchImage"
        }
    }

    var json: JSONValue {
        var o: [String: JSONValue] = ["kind": .string(kind)]
        switch self {
        case .optimize(let lock), .kinetic(let lock):
            o["useBo"] = .bool(false)
            o["lockMat"] = .bool(lock)
        case .matchImage:
            o["useBo"] = .bool(false)
        default:
            break
        }
        return .object(o)
    }
}

/// Progress of a running job, 0…1, with the engine's status line.
struct EngineProgress: Sendable, Equatable {
    var fraction: Double
    var message: String?
}

enum EngineError: Error, Equatable, LocalizedError {
    /// The engine page did not load.
    case unavailable(String)
    /// The job threw; the message comes from the engine.
    case failed(String)
    /// The reply was not the JSON the protocol promises.
    case badReply

    var errorDescription: String? {
        switch self {
        case .unavailable: "The calculation engine could not start. Restart the app and try again."
        case .failed(let message): message
        case .badReply: "The calculation engine sent an unreadable result."
        }
    }
}
