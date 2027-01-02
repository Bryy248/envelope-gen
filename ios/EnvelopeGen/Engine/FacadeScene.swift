import RealityKit
import SwiftUI
import UIKit

/// `model` in the bridge: the facade as OBJ text (the web OBJ export: metres, y up, x along the wall, z out of it).
struct FacadeModel: Decodable, Sendable {
    struct Sun: Decodable, Sendable { var al: Double; var az: Double }
    var obj: String
    var w: Double
    var h: Double
    var depth: Double
    var color: String
    var sun: Sun
    var az: Double
}

extension EngineHost {
    func model(_ params: JSONValue) async throws -> FacadeModel {
        try await request(op: "model", input: .object(["S": params])).decode(FacadeModel.self)
    }
}

/// Meshes from OBJ text: one part per `o` object, polygons fanned into triangles, lines skipped.
enum ObjMesh {
    struct Part { var name: String; var positions: [SIMD3<Float>]; var indices: [UInt32] }

    static func parts(_ obj: String) -> [Part] {
        var verts: [SIMD3<Float>] = []
        var parts: [Part] = []
        var current = Part(name: "facade", positions: [], indices: [])
        var remap: [Int: UInt32] = [:]
        func flush() {
            if !current.indices.isEmpty { parts.append(current) }
        }
        for line in obj.split(separator: "\n") {
            let f = line.split(separator: " ")
            guard let head = f.first else { continue }
            switch head {
            case "v" where f.count >= 4:
                verts.append(SIMD3(Float(f[1]) ?? 0, Float(f[2]) ?? 0, Float(f[3]) ?? 0))
            case "o":
                flush()
                current = Part(name: f.dropFirst().joined(separator: " "), positions: [], indices: [])
                remap = [:]
            case "f" where f.count >= 4:
                let ids = f.dropFirst().compactMap { Int($0.split(separator: "/").first ?? "") }.map { $0 - 1 }
                let local = ids.map { i -> UInt32 in
                    if let j = remap[i] { return j }
                    let j = UInt32(current.positions.count)
                    current.positions.append(verts.indices.contains(i) ? verts[i] : .zero)
                    remap[i] = j
                    return j
                }
                for k in 1..<(local.count - 1) { current.indices += [local[0], local[k], local[k + 1]] }
            default:
                continue
            }
        }
        flush()
        return parts
    }
}

/// The facade in 3D: the screen textured with the 2D drawing of the chosen layer (so 2D and 3D show the same
/// colours), in front of a glazed building with floor slabs, lit by the sun and a soft fill. RealityKit `ARView`
/// without AR (no camera access), with an orbit camera: drag to turn, pinch to zoom, double-tap to reset.
struct FacadeScene: UIViewRepresentable {
    let geometry: FacadeGeometry
    /// the drawing of the current layer; a new one is swapped into the screen material without rebuilding the scene
    let texture: CGImage

    func makeCoordinator() -> Orbit { Orbit() }

    func makeUIView(context: Context) -> ARView {
        let view = FittingARView(frame: .zero, cameraMode: .nonAR, automaticallyConfigureSession: false)
        view.onLayout = { [weak orbit = context.coordinator] size in orbit?.fit(size) }
        view.environment.background = .color(UIColor { t in
            t.userInterfaceStyle == .dark ? UIColor(white: 0.12, alpha: 1) : UIColor(red: 0.89, green: 0.92, blue: 0.95, alpha: 1)
        })
        view.renderOptions.insert(.disableMotionBlur)
        let orbit = context.coordinator
        orbit.attach(to: view, geometry: geometry, texture: texture)
        let pan = UIPanGestureRecognizer(target: orbit, action: #selector(Orbit.pan(_:)))
        pan.delegate = orbit
        view.addGestureRecognizer(pan)
        view.addGestureRecognizer(UIPinchGestureRecognizer(target: orbit, action: #selector(Orbit.pinch(_:))))
        let reset = UITapGestureRecognizer(target: orbit, action: #selector(Orbit.reset))
        reset.numberOfTapsRequired = 2
        view.addGestureRecognizer(reset)
        view.isAccessibilityElement = true
        view.accessibilityLabel = "3D model of the facade. Drag to turn it, pinch to zoom."
        return view
    }

    func updateUIView(_ view: ARView, context: Context) {
        context.coordinator.show(texture)
    }

    @MainActor
    final class Orbit: NSObject, UIGestureRecognizerDelegate {
        /// Inside a scrolling list only sideways drags turn the model, so vertical drags still scroll the page; in full
        /// screen (no scroll view around it) every drag orbits.
        func gestureRecognizerShouldBegin(_ g: UIGestureRecognizer) -> Bool {
            guard let pan = g as? UIPanGestureRecognizer, let view = pan.view else { return true }
            var v = view.superview
            while let s = v, !(s is UIScrollView) { v = s.superview }
            guard v != nil else { return true }
            let velocity = pan.velocity(in: view)
            return abs(velocity.x) > abs(velocity.y)
        }

        private let camera = PerspectiveCamera()
        private static let start: (yaw: Float, pitch: Float) = (-0.6, 0.12)
        private var yaw = start.yaw
        private var pitch = start.pitch
        private var distance: Float = 1
        private var base: Float = 1
        private var target: SIMD3<Float> = .zero
        private var screens: [ModelEntity] = []
        private var shown: CGImage?

        func attach(to view: ARView, geometry: FacadeGeometry, texture: CGImage) {
            let model = geometry.model
            let anchor = AnchorEntity(world: .zero)
            let (root, screens) = FacadeScene.build(geometry)
            self.screens = screens
            show(texture)
            anchor.addChild(root)
            // sun from its altitude and azimuth relative to the direction the wall faces; lights shine along -Z
            let sun = DirectionalLight()
            sun.light.intensity = 4000
            sun.shadow = DirectionalLightComponent.Shadow(maximumDistance: Float(max(model.w, model.h)) * 4, depthBias: 2)
            let rel = Float(model.sun.az) - Float(model.az) * .pi / 180
            let alt = min(max(Float(model.sun.al), 0.35), 1.2)
            sun.look(at: .zero, from: [sin(rel) * cos(alt), sin(alt), max(0.3, cos(rel)) * cos(alt)] * 40,
                     relativeTo: nil, forward: .negativeZ)
            anchor.addChild(sun)
            let fill = DirectionalLight()
            fill.light.intensity = 900
            fill.look(at: .zero, from: [-20, 8, 30], relativeTo: nil, forward: .negativeZ)
            anchor.addChild(fill)
            camera.camera.fieldOfViewInDegrees = 40
            anchor.addChild(camera)
            view.scene.addAnchor(anchor)
            target = [0, -Float(model.h) * 0.1, 0]
            wall = [Float(model.w), Float(model.h)]
            place()
        }

        /// Put a layer's drawing on the screen parts (no-op when it is already shown).
        func show(_ texture: CGImage) {
            guard texture !== shown,
                  let tex = try? TextureResource(image: texture, options: .init(semantic: .color))
            else { return }
            shown = texture
            for e in screens {
                guard var m = e.model?.materials.first as? PhysicallyBasedMaterial else { continue }
                m.baseColor = .init(tint: .white, texture: .init(tex))
                e.model?.materials = [m]
            }
        }

        private var wall: SIMD2<Float> = [1, 1]
        private var fitted = false

        /// Distance at which the whole wall fits the view, for its aspect (wide inline card or portrait full screen).
        func fit(_ size: CGSize) {
            guard size.width > 0, size.height > 0 else { return }
            let v = camera.camera.fieldOfViewInDegrees * .pi / 180, aspect = Float(size.width / size.height)
            let h = 2 * atan(tan(v / 2) * aspect)
            let old = base
            base = max(wall.y / (2 * tan(v / 2)), wall.x / (2 * tan(h / 2))) * 1.45
            // keep the user's zoom when the view resizes
            distance = fitted ? distance * base / old : base
            fitted = true
            place()
        }

        private func place() {
            let p = SIMD3<Float>(sin(yaw) * cos(pitch), sin(pitch), cos(yaw) * cos(pitch)) * distance
            camera.look(at: target, from: target + p, relativeTo: nil, forward: .negativeZ)
        }

        @objc func pan(_ g: UIPanGestureRecognizer) {
            let t = g.translation(in: g.view)
            g.setTranslation(.zero, in: g.view)
            yaw -= Float(t.x) * 0.008
            pitch = min(1.3, max(-0.05, pitch + Float(t.y) * 0.006))
            place()
        }

        @objc func pinch(_ g: UIPinchGestureRecognizer) {
            distance = min(base * 3, max(base * 0.25, distance / Float(g.scale)))
            g.scale = 1
            place()
        }

        @objc func reset() {
            (yaw, pitch, distance) = (Self.start.yaw, Self.start.pitch, base)
            place()
        }
    }

    /// ARView that reports its size, so the camera can frame the wall for the view's aspect.
    final class FittingARView: ARView {
        var onLayout: ((CGSize) -> Void)?
        override func layoutSubviews() {
            super.layoutSubviews()
            onLayout?(bounds.size)
        }
    }

    /// The wall centred on the origin: screen parts (textured later by `show`), glazing with floor slabs, the building
    /// behind, the ground. Returns the root and the screen entities.
    static func build(_ geometry: FacadeGeometry) -> (Entity, [ModelEntity]) {
        let model = geometry.model
        let root = Entity()
        let w = Float(model.w), h = Float(model.h)
        var screen = PhysicallyBasedMaterial()
        screen.baseColor = .init(tint: UIColor(hex: model.color) ?? .gray)
        screen.roughness = 0.55
        screen.metallic = 0.15
        screen.faceCulling = .none
        var screens: [ModelEntity] = []
        for part in geometry.parts {
            var d = MeshDescriptor(name: part.name)
            d.positions = MeshBuffers.Positions(part.positions)
            d.normals = MeshBuffers.Normals(part.normals)
            d.textureCoordinates = MeshBuffers.TextureCoordinates(part.uv)
            d.primitives = .triangles((0..<UInt32(part.positions.count)).map { $0 })
            guard let mesh = try? MeshResource.generate(from: [d]) else { continue }
            if part.name.hasPrefix("SUBFRAME") {
                var m = PhysicallyBasedMaterial()
                m.baseColor = .init(tint: .darkGray)
                root.addChild(ModelEntity(mesh: mesh, materials: [m]))
            } else {
                let e = ModelEntity(mesh: mesh, materials: [screen])
                screens.append(e)
                root.addChild(e)
            }
        }
        let concrete = SimpleMaterial(color: UIColor(white: 0.78, alpha: 1), roughness: 0.9, isMetallic: false)
        // glazing just behind the screen
        let glass = ModelEntity(
            mesh: .generatePlane(width: w, height: h),
            materials: [SimpleMaterial(color: UIColor(red: 0.16, green: 0.24, blue: 0.32, alpha: 1), roughness: 0.08, isMetallic: true)]
        )
        glass.position = [w / 2, h / 2, -0.45]
        root.addChild(glass)
        // floor slab edges every 3.2 m
        let floors = max(1, Int((h / 3.2).rounded()))
        for f in 0...floors {
            let slab = ModelEntity(mesh: .generateBox(width: w, height: 0.25, depth: 0.5), materials: [concrete])
            slab.position = [w / 2, min(h, Float(f) * h / Float(floors)), -0.5]
            root.addChild(slab)
        }
        // the building behind, with its side walls
        let depth: Float = max(8, w * 0.6)
        let mass = ModelEntity(mesh: .generateBox(width: w, height: h, depth: depth), materials: [concrete])
        mass.position = [w / 2, h / 2, -0.75 - depth / 2]
        root.addChild(mass)
        let ground = ModelEntity(
            mesh: .generatePlane(width: w * 6, depth: w * 6),
            materials: [SimpleMaterial(color: UIColor(white: 0.86, alpha: 1), roughness: 1, isMetallic: false)]
        )
        ground.position = [w / 2, -0.01, 0]
        root.addChild(ground)
        root.position = [-w / 2, -h / 2, 0]
        return (root, screens)
    }
}

/// The 3D model ready for RealityKit: OBJ parsed and flattened into flat-shaded triangles (own vertices, face
/// normal, texture coordinates from the position on the wall). Built off the main thread.
struct FacadeGeometry: Sendable {
    struct Part: Sendable {
        var name: String
        var positions: [SIMD3<Float>]
        var normals: [SIMD3<Float>]
        var uv: [SIMD2<Float>]
    }

    let model: FacadeModel
    let parts: [Part]

    init(_ model: FacadeModel) {
        self.model = model
        let w = Float(model.w), h = Float(model.h)
        parts = ObjMesh.parts(model.obj).map { part in
            var p = Part(name: part.name, positions: [], normals: [], uv: [])
            p.positions.reserveCapacity(part.indices.count)
            for t in stride(from: 0, to: part.indices.count - 2, by: 3) {
                let a = part.positions[Int(part.indices[t])], b = part.positions[Int(part.indices[t + 1])],
                    c = part.positions[Int(part.indices[t + 2])]
                let n = simd_normalize(simd_cross(b - a, c - a))
                for q in [a, b, c] {
                    p.positions.append(q)
                    p.normals.append(n.x.isFinite ? n : [0, 0, 1])
                    p.uv.append([q.x / w, q.y / h])
                }
            }
            return p
        }
    }
}

extension UIColor {
    convenience init?(hex: String) {
        let s = hex.hasPrefix("#") ? String(hex.dropFirst()) : hex
        guard s.count == 6, let n = Int(s, radix: 16) else { return nil }
        self.init(red: CGFloat((n >> 16) & 255) / 255, green: CGFloat((n >> 8) & 255) / 255,
                  blue: CGFloat(n & 255) / 255, alpha: 1)
    }
}
