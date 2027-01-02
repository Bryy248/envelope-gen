import SwiftUI
import UIKit

/// What the engine read from the photo (`precedent` in the bridge, the web's shape-based precedent).
struct PrecedentReport: Decodable, Sendable {
    struct Cluster: Decodable, Sendable {
        var rgb: [Double]
        var share: Double
        var auto: String
        var label: String
    }

    struct Element: Decodable, Sendable, Hashable {
        var kind: String
        var detail: String
        var measured: Bool
    }

    var clusters: [Cluster]
    var w: Double
    var h: Double
    var floors: Int
    var floorsFound: Bool
    var mat: String
    var elements: [Element]
    var iou: Double
    var dE: Double
    var warnings: [String]
    /// one byte per pixel, index into `PhotoModel.labels`, base64
    var labelMap: String
    var aw: Int
    var ah: Int

    /// the web's "Close match" rule
    var close: Bool { iou >= 0.85 && dE <= 10 }
}

/// The photo as the engine takes it: RGBA bytes, at most 720 px on the long side.
struct PhotoPixels: Sendable {
    var w: Int
    var h: Int
    var rgba: Data

    var json: JSONValue {
        .object(["w": .number(Double(w)), "h": .number(Double(h)), "rgba": .string(rgba.base64EncodedString())])
    }

    /// Upright (EXIF orientation applied) and scaled down; nil when the image has no pixels.
    static func of(_ image: UIImage, maxSide: CGFloat = 720) -> PhotoPixels? {
        let f = min(1, maxSide / max(image.size.width, image.size.height))
        let w = max(1, Int((image.size.width * f).rounded())), h = max(1, Int((image.size.height * f).rounded()))
        var data = Data(count: w * h * 4)
        let drawn = data.withUnsafeMutableBytes { buf -> Bool in
            guard let ctx = CGContext(data: buf.baseAddress, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4,
                                      space: CGColorSpace(name: CGColorSpace.sRGB)!,
                                      bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
            else { return false }
            ctx.setFillColor(UIColor.white.cgColor)
            ctx.fill(CGRect(x: 0, y: 0, width: w, height: h))
            UIGraphicsPushContext(ctx)
            // UIKit draws top-down; flip the bitmap context so row 0 is the top of the photo
            ctx.translateBy(x: 0, y: CGFloat(h))
            ctx.scaleBy(x: 1, y: -1)
            image.draw(in: CGRect(x: 0, y: 0, width: w, height: h))
            UIGraphicsPopContext()
            return true
        }
        return drawn ? PhotoPixels(w: w, h: h, rgba: data) : nil
    }
}

/// From a photo (spec #013 §2): read the photo, let the user fix misread colour groups, then site and wall, then the
/// result. The photo stays in memory only: it is never saved or uploaded.
@MainActor
@Observable
final class PhotoModel {
    static let labels = ["solid", "glass", "frame", "plant"]
    static let labelNames = ["solid": "Wall", "glass": "Glass or opening", "frame": "Frame or louver", "plant": "Planting"]
    /// colours of the label overlay (the web's `LABEL_RGB`)
    static let labelRGB: [String: [UInt8]] = [
        "solid": [205, 200, 190], "glass": [40, 70, 120], "frame": [190, 60, 50], "plant": [60, 150, 80],
    ]

    let site = QuickstartModel()
    private(set) var image: UIImage?
    private(set) var pixels: PhotoPixels?
    /// corrections by colour group index
    var corrections: [Int: String] = [:]
    var floorH = 3.2
    private(set) var report: PrecedentReport?
    private(set) var overlay: UIImage?
    /// corrections and floor height the report was read with
    private var readWith: ([Int: String], Double)?
    private(set) var progress: EngineProgress?
    private(set) var error: String?
    private var task: Task<Void, Never>?

    var running: Bool { task != nil }
    var changed: Bool { readWith.map { $0.0 != corrections || $0.1 != floorH } ?? false }

    var sizeText: String? {
        report.map { r in
            let n = r.floors == 1 ? "1 floor" : "\(r.floors) floors"
            return "\(Self.metres(r.w)) × \(Self.metres(r.h)) m from the photo (\(n)\(r.floorsFound ? "" : ", assumed"))"
        }
    }

    private static func metres(_ v: Double) -> String {
        v.formatted(.number.precision(.fractionLength(1)).locale(Locale(identifier: "en_US")))
    }

    func load(_ image: UIImage, base: JSONValue) {
        task?.cancel()
        self.image = image
        pixels = nil
        report = nil
        overlay = nil
        corrections = [:]
        error = nil
        let id = ObjectIdentifier(image)
        Task {
            let px = await Task.detached(priority: .userInitiated) { PhotoPixels.of(image) }.value
            guard let current = self.image, ObjectIdentifier(current) == id else { return }
            guard let px else { self.error = "Could not read that image."; return }
            pixels = px
            read(base: base)
        }
    }

    /// Read (or read again with the corrections) on the base design; the preview uses the default design.
    func read(base: JSONValue) {
        guard let pixels, task == nil else { return }
        error = nil
        progress = EngineProgress(fraction: 0, message: "Reading the photo…")
        let corrections = corrections, floorH = floorH
        task = Task {
            defer { task = nil; progress = nil }
            do {
                let out = try await EngineHost.shared.precedent(base, photo: pixels, labels: corrections, floorH: floorH) {
                    self.progress = $0
                }
                guard let r = try out["precedent"]?.decode(PrecedentReport.self) else { throw EngineError.badReply }
                report = r
                overlay = Self.overlay(r)
                readWith = (corrections, floorH)
                site.width = r.w
                site.height = r.h
            } catch is CancellationError {
            } catch {
                self.error = error.localizedDescription
            }
        }
    }

    /// The final design: the Quickstart base for the site and wall, rebuilt from the photo, then saved.
    func check(catalog: EngineCatalog, onDone: @escaping (Design) -> Void) {
        guard let pixels, var input = site.input, task == nil else { return }
        if let r = report { input.w = r.w; input.h = r.h }
        error = nil
        progress = EngineProgress(fraction: 0, message: "Rebuilding the facade…")
        let corrections = corrections, floorH = floorH
        task = Task {
            defer { task = nil; progress = nil }
            do {
                let engine = EngineHost.shared
                let base = try await engine.quickstart(input)
                let out = try await engine.precedent(base, photo: pixels, labels: corrections, floorH: floorH) {
                    self.progress = $0
                }
                guard let S = out["S"], let summary = try out["summary"]?.decode(ResultSummary.self) else {
                    throw EngineError.badReply
                }
                let matKey = if case .string(let m)? = S["mat"] { m } else { "" }
                let material = catalog.materials.first { $0.key == matKey }?.name ?? matKey
                let city = site.city.map { catalog.cities[$0].name } ?? "Facade"
                let place = site.siteText.map { "Site \($0) near \(city)" } ?? city
                onDone(Design(project: site.project, facade: "From a photo · \(material)",
                              title: "\(place), \(Format.direction(input.az).lowercased()) wall",
                              source: .photo, params: S, summary: summary, engineVersion: engine.version ?? ""))
            } catch is CancellationError {
            } catch {
                self.error = error.localizedDescription
            }
        }
    }

    func cancel() { task?.cancel() }

    /// The label map as an image the size of the analysed photo.
    private static func overlay(_ r: PrecedentReport) -> UIImage? {
        guard let map = Data(base64Encoded: r.labelMap), map.count == r.aw * r.ah else { return nil }
        var rgba = [UInt8](repeating: 255, count: map.count * 4)
        for (i, l) in map.enumerated() {
            let c = labels.indices.contains(Int(l)) ? labelRGB[labels[Int(l)]]! : [0, 0, 0]
            rgba[i * 4] = c[0]; rgba[i * 4 + 1] = c[1]; rgba[i * 4 + 2] = c[2]
        }
        guard let provider = CGDataProvider(data: Data(rgba) as CFData),
              let cg = CGImage(width: r.aw, height: r.ah, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: r.aw * 4,
                               space: CGColorSpace(name: CGColorSpace.sRGB)!,
                               bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.noneSkipLast.rawValue),
                               provider: provider, decode: nil, shouldInterpolate: false, intent: .defaultIntent)
        else { return nil }
        return UIImage(cgImage: cg)
    }

    /// UI tests: a drawn facade (light wall, dark window grid), so the flow runs without the photo library.
    static func testPhoto() -> UIImage {
        UIGraphicsImageRenderer(size: CGSize(width: 480, height: 360)).image { c in
            UIColor(red: 0.84, green: 0.82, blue: 0.77, alpha: 1).setFill()
            c.fill(CGRect(x: 0, y: 0, width: 480, height: 360))
            UIColor(red: 0.16, green: 0.24, blue: 0.35, alpha: 1).setFill()
            for row in 0..<3 { for col in 0..<4 { c.fill(CGRect(x: 30 + col * 120, y: 30 + row * 120, width: 70, height: 60)) } }
        }
    }
}

extension EngineHost {
    /// Rebuild a design from a photo (bridge `precedent`).
    func precedent(_ params: JSONValue, photo: PhotoPixels, labels: [Int: String], floorH: Double,
                   onProgress: ((EngineProgress) -> Void)? = nil) async throws -> JSONValue {
        try await request(
            op: "precedent",
            input: .object([
                "S": params, "photo": photo.json, "floorH": .number(floorH),
                "labels": .object(Dictionary(uniqueKeysWithValues: labels.map { ("\($0.key)", JSONValue.string($0.value)) })),
            ]),
            onProgress: onProgress
        )
    }
}
