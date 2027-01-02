import SwiftUI
import UIKit

/// Files a check can be exported as (revision 2 Jan 2027): a full PDF report and the 3D model as OBJ.
@MainActor
enum Export {
    /// "Menteng house" → "Menteng-house"; empty or unusable names fall back to "envelope-gen".
    static func fileName(_ design: Design) -> String {
        let base = design.projectName.components(separatedBy: CharacterSet.alphanumerics.inverted)
            .filter { !$0.isEmpty }.joined(separator: "-")
        return base.isEmpty || design.project.isEmpty ? "envelope-gen" : base
    }

    private static func file(_ design: Design, _ ext: String, suffix: String = "") -> URL {
        let dir = FileManager.default.temporaryDirectory.appending(path: "export", directoryHint: .isDirectory)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir.appending(path: "\(fileName(design))\(suffix).\(ext)")
    }

    /// The facade as OBJ (the web export: metres, y up).
    static func obj(_ design: Design) async throws -> URL {
        let model = try await EngineHost.shared.model(design.paramsValue)
        let url = file(design, "obj")
        try Data(model.obj.utf8).write(to: url, options: .atomic)
        return url
    }

    /// Design professional (#016): one A4 page for a client, in plain words, no calculation detail.
    static func brief(_ design: Design) async throws -> URL {
        let plain = try await EngineHost.shared.elevation(design.paramsValue, width: 720, dark: false)
        let url = file(design, "pdf", suffix: "-brief")
        var box = CGRect(x: 0, y: 0, width: 595, height: 842)
        guard let pdf = CGContext(url as CFURL, mediaBox: &box, nil) else { throw EngineError.badReply }
        let renderer = ImageRenderer(content: BriefPage(design: design, summary: design.summaryValue, plain: plain))
        renderer.proposedSize = .init(width: 595, height: 842)
        renderer.render { _, draw in
            pdf.beginPDFPage(nil)
            draw(pdf)
            pdf.endPDFPage()
        }
        pdf.closePDF()
        return url
    }

    /// A4 report: summary page (elevation, metrics, savings), layers page, then the calculation step by step.
    static func pdf(_ design: Design) async throws -> URL {
        let engine = EngineHost.shared, params = design.paramsValue
        async let plain = engine.elevation(params, width: 720, dark: false)
        async let heat = engine.elevation(params, width: 480, dark: false, layer: .heat)
        async let wind = engine.elevation(params, width: 480, dark: false, layer: .wind)
        async let runoff = engine.elevation(params, width: 480, dark: false, layer: .runoff)
        async let trace = engine.trace(params)
        let report = ReportData(
            design: design, summary: design.summaryValue, plain: try await plain,
            layers: [(.heat, try await heat), (.wind, try await wind), (.runoff, try await runoff)],
            trace: try await trace, engineVersion: engine.version ?? ""
        )
        let url = file(design, "pdf")
        var box = CGRect(x: 0, y: 0, width: 595, height: 842)
        guard let pdf = CGContext(url as CFURL, mediaBox: &box, nil) else { throw EngineError.badReply }
        let pages = ReportPages.all(report)
        for (i, page) in pages.enumerated() {
            let renderer = ImageRenderer(content: ReportPage(number: i + 1, of: pages.count, report: report) { page })
            renderer.proposedSize = .init(width: 595, height: 842)
            renderer.render { _, draw in
                pdf.beginPDFPage(nil)
                // ImageRenderer already flips SwiftUI's top-down drawing into the PDF's bottom-up space
                draw(pdf)
                pdf.endPDFPage()
            }
        }
        pdf.closePDF()
        return url
    }
}

struct ReportData {
    let design: Design
    let summary: ResultSummary?
    let plain: ElevationRecording
    let layers: [(FacadeLayer, ElevationRecording)]
    let trace: CalculationTrace
    let engineVersion: String
}

/// Page bodies of the report. Ground-truth steps are split so each page holds about 13.
@MainActor
enum ReportPages {
    static func all(_ r: ReportData) -> [AnyView] {
        var pages: [AnyView] = [AnyView(SummaryPage(r: r)), AnyView(LayersPage(r: r))]
        let steps = r.trace.groups.flatMap { g in g.steps.map { (g.group, $0) } }
        stride(from: 0, to: steps.count, by: 13).forEach { i in
            pages.append(AnyView(TracePage(r: r, steps: Array(steps[i..<min(i + 13, steps.count)]), first: i == 0)))
        }
        return pages
    }
}

/// An elevation as a picture for the report: raster at 2× (sharp on A4 print), far smaller than thousands of vector
/// paths in the PDF.
private struct ReportDrawing: View {
    let recording: ElevationRecording
    let height: CGFloat

    var body: some View {
        let r = ImageRenderer(content: ElevationCanvas(recording: recording, showsText: false)
            .frame(width: recording.w, height: recording.h))
        r.scale = 2
        return Group {
            if let cg = r.cgImage {
                Image(decorative: cg, scale: 2).resizable().scaledToFit()
            }
        }
        .frame(maxWidth: .infinity)
        .frame(height: height)
    }
}

/// The client brief: project, picture, three headline numbers, what passes and what does not, in sentences.
private struct BriefPage: View {
    let design: Design
    let summary: ResultSummary?
    let plain: ElevationRecording

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            VStack(alignment: .leading, spacing: 4) {
                Text("Facade brief").font(.system(size: 10)).foregroundStyle(.secondary)
                Text(design.projectName).font(.system(size: 26, weight: .bold))
                Text([design.facade, design.title].filter { !$0.isEmpty }.joined(separator: " · ")).font(.system(size: 11))
            }
            ReportDrawing(recording: plain, height: 280)
            if let s = summary {
                HStack(alignment: .top, spacing: 24) {
                    headline("Saves a year", Format.rupiah(s.savings.idrPerYear))
                    if let c = s.metrics.first(where: { $0.key == "cooling" }) {
                        headline("Heat through the wall", "\(Format.metric(c)) \(c.unit)")
                    }
                    headline("Pays back in", Format.years(s.savings.payback))
                }
                let pass = s.metrics.filter(\.pass).map(\.label), fail = s.metrics.filter { !$0.pass }.map(\.label)
                VStack(alignment: .leading, spacing: 6) {
                    if !pass.isEmpty { Text("Meets its goal: \(pass.joined(separator: ", ")).") }
                    if !fail.isEmpty { Text("Still above its goal: \(fail.joined(separator: ", ")).") }
                }
                .font(.system(size: 11))
            }
            Spacer(minLength: 0)
            Text("Estimates from Envelope Gen, not yet validated against measured buildings. Savings are estimates until measured on site.")
                .font(.system(size: 8)).foregroundStyle(.secondary)
        }
        .padding(40)
        .frame(width: 595, height: 842, alignment: .topLeading)
        .background(.white)
        .environment(\.colorScheme, .light)
    }

    private func headline(_ label: String, _ value: String) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(label).font(.system(size: 9)).foregroundStyle(.secondary)
            Text(value).font(.system(size: 16, weight: .semibold))
        }
    }
}

/// A4 frame: content, then the footer with the project and page number.
private struct ReportPage<Content: View>: View {
    let number: Int
    let of: Int
    let report: ReportData
    @ViewBuilder var content: Content

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            content
            Spacer(minLength: 0)
            HStack {
                Text("\(report.design.projectName) · Envelope Gen · engine \(report.engineVersion)")
                Spacer()
                Text("Page \(number) of \(of)")
            }
            .font(.system(size: 8))
            .foregroundStyle(.secondary)
        }
        .padding(40)
        .frame(width: 595, height: 842, alignment: .topLeading)
        .background(.white)
        .environment(\.colorScheme, .light)
    }
}

private struct SummaryPage: View {
    let r: ReportData

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(r.design.projectName).font(.system(size: 22, weight: .bold))
            Text([r.design.facade, r.design.title].filter { !$0.isEmpty }.joined(separator: " · "))
                .font(.system(size: 11))
            Text(r.design.updatedAt.formatted(date: .long, time: .omitted)).font(.system(size: 9)).foregroundStyle(.secondary)
        }
        ReportDrawing(recording: r.plain, height: 250)
        if let s = r.summary {
            Text("Performance").font(.system(size: 13, weight: .semibold))
            Grid(alignment: .leading, horizontalSpacing: 16, verticalSpacing: 5) {
                GridRow {
                    Text("Metric"); Text("Value"); Text("Goal"); Text("Status")
                }
                .font(.system(size: 9, weight: .semibold)).foregroundStyle(.secondary)
                ForEach(s.metrics) { m in
                    GridRow {
                        Text(m.label)
                        Text("\(Format.metric(m)) \(m.unit)").monospacedDigit()
                        Text(Format.target(m))
                        Text(m.pass ? "Pass" : "Fail").foregroundStyle(m.pass ? .green : .red)
                    }
                    .font(.system(size: 10))
                }
            }
            Text("Savings against bare glazing").font(.system(size: 13, weight: .semibold))
            Grid(alignment: .leading, horizontalSpacing: 16, verticalSpacing: 5) {
                GridRow { Text("Saves per year"); Text(Format.rupiah(s.savings.idrPerYear)) }
                GridRow { Text("Energy saved"); Text("\(Int(s.savings.kwhSaved).formatted()) kWh a year") }
                GridRow { Text("Payback"); Text(Format.years(s.savings.payback)) }
            }
            .font(.system(size: 10))
            Text("""
                Tariff \(Format.rupiah(s.savings.tariffIdr)) per kWh. Cooling is checked against SNI 6389; the other \
                goals are design targets. The calculation reproduces its own results step by step (see the last \
                pages) but is not yet validated against measured buildings. Savings are estimates until measured on site.
                """)
            .font(.system(size: 8)).foregroundStyle(.secondary)
        }
    }
}

private struct LayersPage: View {
    let r: ReportData

    var body: some View {
        Text("Analysis layers").font(.system(size: 15, weight: .semibold))
        ForEach(r.layers, id: \.0) { layer, rec in
            VStack(alignment: .leading, spacing: 4) {
                Text(layer.title).font(.system(size: 11, weight: .semibold))
                ReportDrawing(recording: rec, height: 170)
                if let legend = rec.legend { LegendBar(legend: legend).frame(width: 260) }
            }
        }
    }
}

private struct TracePage: View {
    let r: ReportData
    let steps: [(String, CalculationTrace.Step)]
    let first: Bool

    var body: some View {
        if first {
            Text("Ground truth: how the numbers are calculated").font(.system(size: 15, weight: .semibold))
            Text("""
                Reproducible: \(r.trace.matched) of \(r.trace.results) results and \(r.trace.reproduced) of \
                \(r.trace.steps) steps match the model. Validated against measured buildings: not yet.
                """)
            .font(.system(size: 9))
        }
        ForEach(Array(steps.enumerated()), id: \.offset) { _, item in
            let (group, s) = item
            VStack(alignment: .leading, spacing: 2) {
                HStack(alignment: .firstTextBaseline) {
                    Text("\(group) · \(s.label)").font(.system(size: 10, weight: .semibold))
                    Spacer()
                    Text("\(s.value.double.map { $0.formatted(.number.precision(.significantDigits(1...4))) } ?? "–") \(s.unit)")
                        .font(.system(size: 10)).monospacedDigit()
                    Text(s.check ? "Match" : "Check").font(.system(size: 8)).foregroundStyle(s.check ? .green : .red)
                }
                Text(s.formula).font(.system(size: 8, design: .monospaced)).foregroundStyle(.secondary)
                Text(s.subst).font(.system(size: 8, design: .monospaced)).foregroundStyle(.secondary)
            }
        }
    }
}

/// The system share sheet for exported files.
struct ShareSheet: UIViewControllerRepresentable {
    let items: [Any]
    func makeUIViewController(context: Context) -> UIActivityViewController {
        UIActivityViewController(activityItems: items, applicationActivities: nil)
    }
    func updateUIViewController(_ controller: UIActivityViewController, context: Context) {}
}
