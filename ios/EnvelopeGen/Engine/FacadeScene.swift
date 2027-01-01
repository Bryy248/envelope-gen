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
    let model: FacadeModel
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
        orbit.attach(to: view, model: model, texture: texture)
        view.addGestureRecognizer(UIPanGestureRecognizer(target: orbit, action: #selector(Orbit.pan(_:))))
        view.addGestureRecognizer(UIPinchGestureRecognizer(target: orbit, action: #selector(Orbit.pinch(_:))))
        let reset = UITapGestureRecognizer(target: orbit, action: #selector(Orbit.reset))
        reset.numberOfTapsRequired = 2
        view.addGestureRecognizer(reset)
        view.isAccessibilityElement = true
        view.accessibilityLabel = "3D model of the facade. Drag to turn it, pinch to zoom."
        return view
    }

    func updateUIView(_ view: ARView, context: Context) {}

    @MainActor
    final class Orbit: NSObject {
        private let camera = PerspectiveCamera()
        private static let start: (yaw: Float, pitch: Float) = (-0.6, 0.12)
        private var yaw = start.yaw
        private var pitch = start.pitch
        private var distance: Float = 1
        private var base: Float = 1
        private var target: SIMD3<Float> = .zero

        func attach(to view: ARView, model: FacadeModel, texture: CGImage) {
            let anchor = AnchorEntity(world: .zero)
            anchor.addChild(FacadeScene.build(model, texture: texture))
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

    /// Flat-shaded mesh: every triangle gets its own vertices and face normal, and texture coordinates from its
    /// position on the wall (u across, v up).
    static func mesh(_ part: ObjMesh.Part, w: Float, h: Float) -> MeshResource? {
        var pos: [SIMD3<Float>] = [], nor: [SIMD3<Float>] = [], uv: [SIMD2<Float>] = []
        pos.reserveCapacity(part.indices.count)
        for t in stride(from: 0, to: part.indices.count - 2, by: 3) {
            let a = part.positions[Int(part.indices[t])], b = part.positions[Int(part.indices[t + 1])],
                c = part.positions[Int(part.indices[t + 2])]
            let n = simd_normalize(simd_cross(b - a, c - a))
            for p in [a, b, c] {
                pos.append(p)
                nor.append(n.x.isFinite ? n : [0, 0, 1])
                uv.append([p.x / w, p.y / h])
            }
        }
        var d = MeshDescriptor(name: part.name)
        d.positions = MeshBuffers.Positions(pos)
        d.normals = MeshBuffers.Normals(nor)
        d.textureCoordinates = MeshBuffers.TextureCoordinates(uv)
        d.primitives = .triangles((0..<UInt32(pos.count)).map { $0 })
        return try? MeshResource.generate(from: [d])
    }

    /// The wall centred on the origin: textured screen, glazing with floor slabs, the building behind, the ground.
    static func build(_ model: FacadeModel, texture: CGImage) -> Entity {
        let root = Entity()
        let w = Float(model.w), h = Float(model.h)
        var screen = PhysicallyBasedMaterial()
        if let tex = try? TextureResource(image: texture, options: .init(semantic: .color)) {
            screen.baseColor = .init(tint: .white, texture: .init(tex))
        } else {
            screen.baseColor = .init(tint: UIColor(hex: model.color) ?? .gray)
        }
        screen.roughness = 0.55
        screen.metallic = 0.15
        screen.faceCulling = .none
        for part in ObjMesh.parts(model.obj) {
            guard let mesh = mesh(part, w: w, h: h) else { continue }
            var m = screen
            if part.name.hasPrefix("SUBFRAME") {
                m = PhysicallyBasedMaterial()
                m.baseColor = .init(tint: .darkGray)
            }
            root.addChild(ModelEntity(mesh: mesh, materials: [m]))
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
        return root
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
