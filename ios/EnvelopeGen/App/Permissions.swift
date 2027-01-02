import AVFoundation
import CoreLocation
import Observation
import UIKit

/// Location and camera access (spec #014): asked in onboarding, all optional. Also the one-shot location fix and the
/// compass heading that the Quickstart wizard uses.
@MainActor
@Observable
final class Permissions: NSObject {
    enum Status: Equatable {
        case notAsked, allowed, denied

        var label: String {
            switch self {
            case .notAsked: "Not asked"
            case .allowed: "Allowed"
            case .denied: "Not allowed"
            }
        }
    }

    private(set) var location = Status.notAsked
    private(set) var camera = Status.notAsked
    /// Device heading in degrees from true north, while `startHeading()` runs.
    private(set) var heading: Double?

    private let manager = CLLocationManager()
    private var fix: CheckedContinuation<CLLocation?, Never>?
    private var authorization: CheckedContinuation<Void, Never>?

    override init() {
        super.init()
        manager.delegate = self
        // precise when the user allows it, so "Use my location" can set the exact site
        manager.desiredAccuracy = kCLLocationAccuracyBest
        refresh()
    }

    /// Read both statuses again (after the app comes back from Settings).
    func refresh() {
        location = switch manager.authorizationStatus {
        case .authorizedWhenInUse, .authorizedAlways: .allowed
        case .denied, .restricted: .denied
        default: .notAsked
        }
        camera = switch AVCaptureDevice.authorizationStatus(for: .video) {
        case .authorized: .allowed
        case .denied, .restricted: .denied
        default: .notAsked
        }
    }

    func requestLocation() async {
        guard location == .notAsked else { return }
        await withCheckedContinuation { c in
            authorization = c
            manager.requestWhenInUseAuthorization()
        }
        refresh()
    }

    func requestCamera() async {
        guard camera == .notAsked else { return }
        _ = await AVCaptureDevice.requestAccess(for: .video)
        refresh()
    }

    /// One approximate location, or nil when not allowed or not found.
    func currentLocation() async -> CLLocation? {
        guard location == .allowed else { return nil }
        return await withCheckedContinuation { c in
            fix = c
            manager.requestLocation()
        }
    }

    var headingAvailable: Bool { CLLocationManager.headingAvailable() && location == .allowed }

    func startHeading() {
        guard headingAvailable else { return }
        manager.startUpdatingHeading()
    }

    func stopHeading() {
        manager.stopUpdatingHeading()
        heading = nil
    }

    func openSettings() {
        if let url = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(url) }
    }
}

extension Permissions: CLLocationManagerDelegate {
    nonisolated func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        let status = manager.authorizationStatus
        Task { @MainActor in
            guard status != .notDetermined else { return }
            refresh()
            authorization?.resume()
            authorization = nil
        }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        let last = locations.last
        Task { @MainActor in
            fix?.resume(returning: last)
            fix = nil
        }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        Task { @MainActor in
            fix?.resume(returning: nil)
            fix = nil
        }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didUpdateHeading newHeading: CLHeading) {
        let h = newHeading.trueHeading >= 0 ? newHeading.trueHeading : newHeading.magneticHeading
        Task { @MainActor in heading = h }
    }
}
