import Foundation
import PDFKit
import Testing
@testable import EnvelopeGen

/// PDF report and OBJ export (revision 2 Jan 2027).
@MainActor
struct ExportTests {
    private func design() async throws -> Design {
        let engine = EngineHost.shared
        let input = QuickstartInput(city: 0, az: 270, w: 14, h: 10, ftype: "perf", mat: "alu", goal: "bal")
        let out = try await engine.run(.compute, params: try await engine.quickstart(input))
        let summary = try #require(try out["summary"]?.decode(ResultSummary.self))
        return Design(project: "Menteng house", facade: "Perforated panel · Anodized aluminum", title: "Jakarta, west wall",
                      source: .quickstart, params: try #require(out["S"]), summary: summary, engineVersion: "test")
    }

    @Test func pdfReportHasSummaryLayersAndGroundTruthPages() async throws {
        let url = try await Export.pdf(try await design())
        #expect(url.lastPathComponent == "Menteng-house.pdf")
        let doc = try #require(PDFDocument(url: url))
        let size = try #require(try url.resourceValues(forKeys: [.fileSizeKey]).fileSize)
        print("PDF report: \(doc.pageCount) pages, \(size / 1024) KB")
        #expect(size < 2_000_000)
        #expect(doc.pageCount >= 3)
        let text = (0..<doc.pageCount).compactMap { doc.page(at: $0)?.string }.joined(separator: "\n")
        #expect(text.contains("Menteng house"))
        #expect(text.contains("Cooling (OTTV)"))
        #expect(text.contains("Ground truth"))
        #expect(text.contains("Heat"))
    }

    @Test func objExportHasVerticesAndFaces() async throws {
        let url = try await Export.obj(try await design())
        let obj = try String(contentsOf: url, encoding: .utf8)
        #expect(url.pathExtension == "obj")
        #expect(obj.contains("\nv "))
        #expect(obj.contains("\nf "))
    }

    @Test func untitledProjectsExportUnderAGenericName() {
        let d = Design(project: "  ", facade: "", title: "", source: .quickstart, params: .null,
                       summary: ResultSummary(metrics: [], savings: Savings(kwhBare: 0, kwh: 0, kwhSaved: 0,
                       idrPerYear: 0, tariffIdr: 0, paybackYears: .null, capex: 0)), engineVersion: "")
        #expect(Export.fileName(d) == "envelope-gen")
        #expect(d.projectName == "Untitled project")
    }
}
