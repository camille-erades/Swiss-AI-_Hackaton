// Local, offline screenshot reader for macOS (built-in Vision framework). No network.
// Reads image bytes from stdin (the image never touches disk), prints one JSON object:
//   {"lines": [{"text": "...", "confidence": 0.98, "x": 0.1, "y": 0.2, "h": 0.03}], "qr_code": false}
// x/y = top-left of the line box (0..1, y from the top), h = line height.
// QR codes are only detected, never decoded: their payload is not read or printed.
// Build: swiftc -O macos-text.swift -o <bin>   (done automatically by ocr/local.ts)
import Foundation
import Vision
import ImageIO

func fail(_ msg: String) -> Never {
  FileHandle.standardError.write((msg + "\n").data(using: .utf8)!)
  exit(2)
}

let data = FileHandle.standardInput.readDataToEndOfFile()
guard !data.isEmpty,
      let src = CGImageSourceCreateWithData(data as CFData, nil),
      let image = CGImageSourceCreateImageAtIndex(src, 0, nil) else {
  fail("not an image")
}

let textRequest = VNRecognizeTextRequest()
textRequest.recognitionLevel = .accurate
textRequest.usesLanguageCorrection = true
textRequest.recognitionLanguages = ["de-DE", "fr-FR", "it-IT", "en-US"]

let qrRequest = VNDetectBarcodesRequest()
qrRequest.symbologies = [.qr]

let handler = VNImageRequestHandler(cgImage: image, options: [:])
do {
  try handler.perform([textRequest, qrRequest])
} catch {
  fail("recognition failed")
}

var lines: [[String: Any]] = []
for obs in textRequest.results ?? [] {
  guard let top = obs.topCandidates(1).first else { continue }
  let b = obs.boundingBox
  lines.append([
    "text": top.string,
    "confidence": Double(top.confidence),
    "x": Double(b.minX),
    "y": Double(1 - b.maxY),
    "h": Double(b.height),
  ])
}
let qr = !(qrRequest.results ?? []).isEmpty
let out: [String: Any] = ["lines": lines, "qr_code": qr]
guard let json = try? JSONSerialization.data(withJSONObject: out, options: []) else { fail("json") }
FileHandle.standardOutput.write(json)
FileHandle.standardOutput.write("\n".data(using: .utf8)!)
