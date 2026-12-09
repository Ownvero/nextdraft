import Foundation
import AppKit

struct CueInput: Codable {
    let index: Int
    let text: String
}

struct RenderJob: Codable {
    let width: Int
    let height: Int
    let style: String
    let outDir: String
    let cues: [CueInput]
}

guard CommandLine.arguments.count >= 2 else {
    fputs("Usage: render-captions <job.json>\n", stderr)
    exit(1)
}

let jobPath = CommandLine.arguments[1]
let jobData = try Data(contentsOf: URL(fileURLWithPath: jobPath))
let job = try JSONDecoder().decode(RenderJob.self, from: jobData)

try FileManager.default.createDirectory(
    atPath: job.outDir,
    withIntermediateDirectories: true
)

let width = CGFloat(job.width)
let height = CGFloat(job.height)
let isVertical = height > width
let fontSize: CGFloat = isVertical ? max(46, width * 0.058) : max(42, height * 0.056)

let primaryColor: NSColor
let pillColor: NSColor?
switch job.style {
case "creator-indigo":
    primaryColor = NSColor.white
    pillColor = NSColor(calibratedRed: 0.39, green: 0.40, blue: 0.95, alpha: 0.92)
case "clean-white":
    primaryColor = NSColor.white
    pillColor = NSColor(calibratedWhite: 0.05, alpha: 0.72)
default: // "bold-yellow"
    primaryColor = NSColor(calibratedRed: 1.0, green: 0.87, blue: 0.12, alpha: 1.0)
    pillColor = nil
}

let font = NSFont.systemFont(ofSize: fontSize, weight: .black)

for cue in job.cues {
    let rep = NSBitmapImageRep(
        bitmapDataPlanes: nil,
        pixelsWide: job.width,
        pixelsHigh: job.height,
        bitsPerSample: 8,
        samplesPerPixel: 4,
        hasAlpha: true,
        isPlanar: false,
        colorSpaceName: .deviceRGB,
        bytesPerRow: 0,
        bitsPerPixel: 0
    )!

    NSGraphicsContext.saveGraphicsState()
    let ctx = NSGraphicsContext(bitmapImageRep: rep)!
    NSGraphicsContext.current = ctx

    NSColor.clear.setFill()
    NSRect(x: 0, y: 0, width: width, height: height).fill()

    let paragraph = NSMutableParagraphStyle()
    paragraph.alignment = .center
    paragraph.lineBreakMode = .byWordWrapping
    paragraph.lineSpacing = 4

    let displayText = cue.text.trimmingCharacters(in: .whitespacesAndNewlines).uppercased()
    let maxTextWidth = width * 0.84

    let shadow = NSShadow()
    shadow.shadowColor = NSColor(calibratedWhite: 0, alpha: 0.85)
    shadow.shadowOffset = NSSize(width: 0, height: -4)
    shadow.shadowBlurRadius = 10

    let strokeAttrs: [NSAttributedString.Key: Any] = [
        .font: font,
        .paragraphStyle: paragraph,
        .foregroundColor: NSColor.black,
        .strokeColor: NSColor.black,
        .strokeWidth: 8.0,
        .shadow: shadow
    ]

    let fillAttrs: [NSAttributedString.Key: Any] = [
        .font: font,
        .paragraphStyle: paragraph,
        .foregroundColor: primaryColor
    ]

    let strokeStr = NSAttributedString(string: displayText, attributes: strokeAttrs)
    let fillStr = NSAttributedString(string: displayText, attributes: fillAttrs)
    let bounding = fillStr.boundingRect(
        with: NSSize(width: maxTextWidth, height: height * 0.35),
        options: [.usesLineFragmentOrigin, .usesFontLeading]
    )

    let textHeight = ceil(bounding.height) + 12
    let textWidth = min(maxTextWidth, ceil(bounding.width) + 28)
    let bottomMargin: CGFloat = isVertical ? height * 0.19 : height * 0.10
    let boxX = (width - textWidth) / 2.0
    let boxY = bottomMargin

    if let bg = pillColor {
        let padX: CGFloat = 24
        let padY: CGFloat = 12
        let pillRect = NSRect(
            x: max(16, boxX - padX),
            y: max(16, boxY - padY),
            width: min(width - 32, textWidth + padX * 2),
            height: textHeight + padY * 2
        )
        let path = NSBezierPath(roundedRect: pillRect, xRadius: 18, yRadius: 18)
        bg.setFill()
        path.fill()
    }

    let drawRect = NSRect(x: boxX, y: boxY, width: textWidth, height: textHeight)
    ctx.cgContext.setLineJoin(.round)
    ctx.cgContext.setLineCap(.round)
    strokeStr.draw(with: drawRect, options: [.usesLineFragmentOrigin, .usesFontLeading])
    fillStr.draw(with: drawRect, options: [.usesLineFragmentOrigin, .usesFontLeading])

    NSGraphicsContext.restoreGraphicsState()

    if let pngData = rep.representation(using: .png, properties: [:]) {
        let outFile = URL(fileURLWithPath: job.outDir)
            .appendingPathComponent("cue-\(cue.index).png")
        try pngData.write(to: outFile)
    }
}
