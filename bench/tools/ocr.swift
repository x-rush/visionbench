import Foundation
import Vision
import AppKit

// macOS Vision OCR：中文 + 英文，离线、无需第三方依赖
guard CommandLine.arguments.count > 1 else { print("usage: ocr <image>"); exit(1) }
let path = CommandLine.arguments[1]
guard let img = NSImage(contentsOfFile: path), let cg = img.cgImage(forProposedRect: nil, context: nil, hints: nil) else {
  print("{\"error\":\"cannot load image\"}"); exit(2)
}
let req = VNRecognizeTextRequest()
req.recognitionLevel = .accurate
req.recognitionLanguages = ["zh-Hans", "en-US"]
req.usesLanguageCorrection = false
let handler = VNImageRequestHandler(cgImage: cg, options: [:])
do { try handler.perform([req]) } catch { print("{\"error\":\"\(error)\"}"); exit(3) }
var lines: [String] = []
for obs in (req.results ?? []) {
  if let top = obs.topCandidates(1).first { lines.append(top.string) }
}
let data = try! JSONSerialization.data(withJSONObject: ["text": lines.joined(separator: "\n"), "lines": lines], options: [])
print(String(data: data, encoding: .utf8)!)
