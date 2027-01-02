import SwiftUI

/// The elevation as recorded by `src/bridge/recorder.ts`: Canvas 2D ops in a w × h box.
struct ElevationRecording: Decodable, Sendable {
    struct Source: Decodable, Sendable {
        var w: Double
        var h: Double
        var ops: [JSONValue]?
        var rgba: String?
    }

    struct Placement: Decodable, Sendable { var k: Double; var ox: Double; var oy: Double }
    struct Wall: Decodable, Sendable { var w: Double; var h: Double }
    struct Legend: Decodable, Sendable { var stops: [[Double]]; var lo: String; var hi: String }

    var w: Double
    var h: Double
    var ops: [JSONValue]
    var sources: [Source]
    /// where the wall sits in the drawing: x = ox + metres × k
    var view: Placement
    var wall: Wall
    var legend: Legend?

    /// The wall's rectangle in drawing units (the 3D texture crops to it).
    var wallRect: CGRect { CGRect(x: view.ox, y: view.oy, width: wall.w * view.k, height: wall.h * view.k) }
}

/// Layers shown on the elevation and the 3D model.
enum FacadeLayer: String, CaseIterable, Identifiable, Sendable {
    case plain, heat, wind, runoff
    var id: String { rawValue }
    var title: String {
        switch self {
        case .plain: "Elevation"
        case .heat: "Heat"
        case .wind: "Wind"
        case .runoff: "Runoff"
        }
    }
}

/// Draws an `ElevationRecording` scaled to fit, with the Canvas 2D semantics the web drawing relies on: paths are
/// built under the current transform, `save`/`restore` keep style, transform and clip.
struct ElevationCanvas: View {
    let recording: ElevationRecording
    /// false for pictures (type thumbnails, the 3D texture): the drawing's small captions are left out
    var showsText = true

    var body: some View {
        Canvas { context, size in
            let k = min(size.width / recording.w, size.height / recording.h)
            var ctx = context
            ctx.translateBy(x: (size.width - recording.w * k) / 2, y: (size.height - recording.h * k) / 2)
            var player = CanvasPlayer(recording: recording, showsText: showsText)
            player.play(recording.ops, in: ctx, base: CGAffineTransform(scaleX: k, y: k))
        }
        .aspectRatio(recording.w / recording.h, contentMode: .fit)
    }
}

private struct CanvasPlayer {
    struct State {
        var fill = Paint.color(.black)
        var stroke = Paint.color(.black)
        var lineWidth = 1.0
        var alpha = 1.0
        var dash: [CGFloat] = []
        var fontSize = 10.0
        var ctm = CGAffineTransform.identity
    }

    enum Paint {
        case color(Color)
        case radial(Gradient, CGPoint, CGFloat, CGPoint, CGFloat)
        case linear(Gradient, CGPoint, CGPoint)
    }

    let recording: ElevationRecording
    var showsText = true
    var images: [Int: CGImage] = [:]

    init(recording: ElevationRecording, showsText: Bool = true) {
        self.recording = recording
        self.showsText = showsText
    }

    mutating func play(_ ops: [JSONValue], in context: GraphicsContext, base: CGAffineTransform) {
        var ctx = context
        var st = State()
        st.ctm = base
        var stack: [(GraphicsContext, State)] = []
        var path = Path()

        for case .array(let op) in ops {
            guard case .string(let name)? = op.first else { continue }
            let n = { (i: Int) -> CGFloat in CGFloat(op.indices.contains(i) ? op[i].double ?? 0 : 0) }
            let pt = { (i: Int) -> CGPoint in CGPoint(x: n(i), y: n(i + 1)).applying(st.ctm) }
            switch name {
            case "fs": st.fill = Self.paint(op[1], ctm: st.ctm)
            case "ss": st.stroke = Self.paint(op[1], ctm: st.ctm)
            case "lw": st.lineWidth = n(1)
            case "ga": st.alpha = n(1)
            case "ld":
                if case .array(let d) = op[1] { st.dash = d.map { CGFloat($0.double ?? 0) } }
            case "font":
                if case .string(let f) = op[1], let px = f.split(separator: " ").first(where: { $0.hasSuffix("px") }) {
                    st.fontSize = Double(px.dropLast(2)) ?? 10
                }
            case "save": stack.append((ctx, st))
            case "restore":
                if let (c, s) = stack.popLast() { ctx = c; st = s }
            case "t": st.ctm = CGAffineTransform(translationX: n(1), y: n(2)).concatenating(st.ctm)
            case "ro": st.ctm = CGAffineTransform(rotationAngle: n(1)).concatenating(st.ctm)
            case "sc": st.ctm = CGAffineTransform(scaleX: n(1), y: n(2)).concatenating(st.ctm)
            case "tf": st.ctm = CGAffineTransform(a: n(1), b: n(2), c: n(3), d: n(4), tx: n(5), ty: n(6)).concatenating(st.ctm)
            case "stf": st.ctm = CGAffineTransform(a: n(1), b: n(2), c: n(3), d: n(4), tx: n(5), ty: n(6)).concatenating(base)
            case "bp": path = Path()
            case "cp": path.closeSubpath()
            case "m": path.move(to: pt(1))
            case "l": path.addLine(to: pt(1))
            case "q": path.addQuadCurve(to: pt(3), control: pt(1))
            case "bz": path.addCurve(to: pt(5), control1: pt(1), control2: pt(3))
            case "r": path.addPath(Path(CGRect(x: n(1), y: n(2), width: n(3), height: n(4))).applying(st.ctm))
            case "rr":
                let rect = CGRect(x: n(1), y: n(2), width: n(3), height: n(4)).standardized
                path.addPath(Path(roundedRect: rect, cornerRadius: min(n(5), rect.width / 2, rect.height / 2)).applying(st.ctm))
            case "a":
                var p = Path()
                p.addArc(center: CGPoint(x: n(1), y: n(2)), radius: n(3), startAngle: .radians(n(4)),
                         endAngle: .radians(n(5)), clockwise: op.indices.contains(6) && op[6] == .bool(true))
                path.addPath(p.applying(st.ctm))
            case "e":
                var p = Path()
                p.addArc(center: .zero, radius: 1, startAngle: .radians(n(6)), endAngle: .radians(n(7)),
                         clockwise: op.indices.contains(8) && op[8] == .bool(true))
                let t = CGAffineTransform(scaleX: n(3), y: n(4)).rotated(by: n(5))
                    .concatenating(CGAffineTransform(translationX: n(1), y: n(2)))
                path.addPath(p.applying(t.concatenating(st.ctm)))
            case "f": fill(path, &ctx, st, eoFill: op.indices.contains(1) && op[1] == .bool(true))
            case "s": stroke(path, &ctx, st)
            case "fr": fill(Path(CGRect(x: n(1), y: n(2), width: n(3), height: n(4))).applying(st.ctm), &ctx, st)
            case "sr": stroke(Path(CGRect(x: n(1), y: n(2), width: n(3), height: n(4))).applying(st.ctm), &ctx, st)
            case "cr": break // the view is drawn on a clear background
            case "clip": ctx.clip(to: path, style: FillStyle(eoFill: op.indices.contains(1) && op[1] == .bool(true)))
            case "ft", "st": if showsText { text(op, &ctx, st) }
            case "img": image(op, &ctx, st)
            default: break
            }
        }
    }

    private func fill(_ p: Path, _ ctx: inout GraphicsContext, _ st: State, eoFill: Bool = false) {
        var c = ctx
        c.opacity = st.alpha
        c.fill(p, with: shading(st.fill), style: FillStyle(eoFill: eoFill))
    }

    private func stroke(_ p: Path, _ ctx: inout GraphicsContext, _ st: State) {
        var c = ctx
        c.opacity = st.alpha
        // line width scales with the transform, as on a canvas
        let scale = sqrt(abs(st.ctm.a * st.ctm.d - st.ctm.b * st.ctm.c))
        c.stroke(p, with: shading(st.stroke),
                 style: StrokeStyle(lineWidth: st.lineWidth * scale, lineJoin: .round, dash: st.dash.map { $0 * scale }))
    }

    private func shading(_ p: Paint) -> GraphicsContext.Shading {
        switch p {
        case .color(let c): .color(c)
        case .radial(let g, let c0, let r0, _, let r1): .radialGradient(g, center: c0, startRadius: r0, endRadius: r1)
        case .linear(let g, let a, let b): .linearGradient(g, startPoint: a, endPoint: b)
        }
    }

    private func text(_ op: [JSONValue], _ ctx: inout GraphicsContext, _ st: State) {
        guard case .string(let s)? = op[safe: 1] else { return }
        let p = CGPoint(x: op[safe: 2]?.double ?? 0, y: op[safe: 3]?.double ?? 0).applying(st.ctm)
        let align = op[safe: 4], baseline = op[safe: 5]
        let x: CGFloat = align == .string("center") ? 0.5 : (align == .string("right") || align == .string("end")) ? 1 : 0
        let y: CGFloat = baseline == .string("middle") ? 0.5 : baseline == .string("top") ? 0 : 0.85
        var c = ctx
        c.opacity = st.alpha
        let color: Color = if case .color(let col) = st.fill { col } else { .primary }
        let scale = sqrt(abs(st.ctm.a * st.ctm.d - st.ctm.b * st.ctm.c))
        c.draw(Text(s).font(.system(size: st.fontSize * scale)).foregroundStyle(color), at: p, anchor: UnitPoint(x: x, y: y))
    }

    private mutating func image(_ op: [JSONValue], _ ctx: inout GraphicsContext, _ st: State) {
        guard let i = op[safe: 1]?.double.map(Int.init), recording.sources.indices.contains(i) else { return }
        let src = recording.sources[i]
        let v = (2...9).map { CGFloat(op[safe: $0]?.double ?? 0) }
        let (sx, sy, sw, sh, dx, dy, dw, dh) = (v[0], v[1], v[2], v[3], v[4], v[5], v[6], v[7])
        guard sw > 0, sh > 0 else { return }
        // map the source rect onto the destination rect under the current transform
        let t = CGAffineTransform(translationX: -sx, y: -sy)
            .concatenating(CGAffineTransform(scaleX: dw / sw, y: dh / sh))
            .concatenating(CGAffineTransform(translationX: dx, y: dy))
            .concatenating(st.ctm)
        if let ops = src.ops {
            var c = ctx
            c.clip(to: Path(CGRect(x: dx, y: dy, width: dw, height: dh)).applying(st.ctm))
            var nested = CanvasPlayer(recording: recording, showsText: showsText)
            nested.play(ops, in: c, base: t)
        } else if let cg = bitmap(i, src) {
            var c = ctx
            c.opacity = st.alpha
            c.concatenate(t)
            c.draw(Image(decorative: cg, scale: 1).interpolation(op[safe: 10] == .bool(false) ? .none : .medium),
                   in: CGRect(x: 0, y: 0, width: src.w, height: src.h))
        }
    }

    private mutating func bitmap(_ i: Int, _ src: ElevationRecording.Source) -> CGImage? {
        if let cached = images[i] { return cached }
        guard let b64 = src.rgba, let data = Data(base64Encoded: b64), let provider = CGDataProvider(data: data as CFData),
              let img = CGImage(width: Int(src.w), height: Int(src.h), bitsPerComponent: 8, bitsPerPixel: 32,
                                bytesPerRow: Int(src.w) * 4, space: CGColorSpaceCreateDeviceRGB(),
                                bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.last.rawValue),
                                provider: provider, decode: nil, shouldInterpolate: false, intent: .defaultIntent)
        else { return nil }
        images[i] = img
        return img
    }

    static func paint(_ v: JSONValue, ctm: CGAffineTransform) -> Paint {
        func rgba(_ v: JSONValue?) -> Color {
            guard case .array(let c)? = v, c.count == 4 else { return .gray }
            return Color(.sRGB, red: (c[0].double ?? 0) / 255, green: (c[1].double ?? 0) / 255,
                         blue: (c[2].double ?? 0) / 255, opacity: c[3].double ?? 1)
        }
        func gradient(_ stops: JSONValue?) -> Gradient {
            guard case .array(let s)? = stops else { return Gradient(colors: []) }
            return Gradient(stops: s.compactMap {
                guard case .array(let p) = $0, p.count == 2 else { return nil }
                return Gradient.Stop(color: rgba(p[1]), location: p[0].double ?? 0)
            })
        }
        func args(_ a: JSONValue?) -> [CGFloat] {
            guard case .array(let xs)? = a else { return [] }
            return xs.map { CGFloat($0.double ?? 0) }
        }
        if case .array = v { return .color(rgba(v)) }
        let scale = sqrt(abs(ctm.a * ctm.d - ctm.b * ctm.c))
        if let r = v["radial"], case let a = args(r), a.count == 6 {
            return .radial(gradient(v["stops"]), CGPoint(x: a[0], y: a[1]).applying(ctm), a[2] * scale,
                           CGPoint(x: a[3], y: a[4]).applying(ctm), a[5] * scale)
        }
        if let l = v["linear"], case let a = args(l), a.count == 4 {
            return .linear(gradient(v["stops"]), CGPoint(x: a[0], y: a[1]).applying(ctm), CGPoint(x: a[2], y: a[3]).applying(ctm))
        }
        return .color(.gray)
    }
}

extension Array {
    subscript(safe i: Int) -> Element? { indices.contains(i) ? self[i] : nil }
}
