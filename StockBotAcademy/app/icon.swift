// Draws the icon: a logistic curve, the days that taught it, and the point being asked about.
import AppKit

let image = NSImage(size: NSSize(width: 1024, height: 1024), flipped: false) { _ in
    func color(_ hex: Int, _ a: CGFloat = 1) -> NSColor { NSColor(srgbRed: CGFloat(hex >> 16 & 255) / 255, green: CGFloat(hex >> 8 & 255) / 255, blue: CGFloat(hex & 255) / 255, alpha: a) }
    func dot(_ x: Double, _ y: Double, _ r: Double, _ c: NSColor) { c.setFill(); NSBezierPath(ovalIn: NSRect(x: x - r, y: y - r, width: r * 2, height: r * 2)).fill() }
    let body = NSBezierPath(roundedRect: NSRect(x: 100, y: 100, width: 824, height: 824), xRadius: 185, yRadius: 185)
    NSGradient(starting: color(0x1B1D22), ending: color(0x0B0C0E))!.draw(in: body, angle: -90)
    color(0xFFFFFF, 0.10).setStroke(); body.lineWidth = 3; body.stroke()
    body.addClip()

    func at(_ z: Double) -> (Double, Double) { (512 + z * 55, 262 + 500 / (1 + exp(-1.15 * z))) }
    let axes = NSBezierPath(); axes.lineWidth = 7; axes.lineCapStyle = .round
    axes.move(to: NSPoint(x: 188, y: 236)); axes.line(to: NSPoint(x: 836, y: 236))
    color(0x4A4D54).setStroke(); axes.stroke()

    // days that rose are blue, the others grey, scattered around the curve
    var seed: UInt32 = 7
    func random() -> Double { seed = seed &* 1664525 &+ 1013904223; return Double(seed >> 8) / 16777216 }
    for i in 0..<64 {
        let z = -5.4 + 10.8 * (Double(i) + random()) / 64, p = 1 / (1 + exp(-1.15 * z)), up = random() < p, (x, y) = at(z)
        dot(x + (random() - 0.5) * 30, y + (random() - 0.5) * 175 * (0.35 + 2.6 * p * (1 - p)), 11 + random() * 6, up ? color(0x3F9BDC, 0.95) : color(0x6B6E75, 0.8))
    }
    let curve = NSBezierPath(); curve.lineWidth = 30; curve.lineCapStyle = .round; curve.lineJoinStyle = .round
    for i in 0...200 { let (x, y) = at(-5.7 + 11.4 * Double(i) / 200); i == 0 ? curve.move(to: NSPoint(x: x, y: y)) : curve.line(to: NSPoint(x: x, y: y)) }
    color(0xF2F1EC).setStroke(); curve.stroke()

    let (x, y) = at(1.15), drop = NSBezierPath(); drop.lineWidth = 11
    drop.move(to: NSPoint(x: x, y: 240)); drop.line(to: NSPoint(x: x, y: y)); color(0xE0AE22).setStroke(); drop.stroke()
    dot(x, y, 58, color(0x0B0C0E)); dot(x, y, 45, color(0xE0AE22))
    return true
}
let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: 1024, pixelsHigh: 1024, bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
rep.size = NSSize(width: 1024, height: 1024)
NSGraphicsContext.saveGraphicsState()
NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
image.draw(in: NSRect(x: 0, y: 0, width: 1024, height: 1024))
NSGraphicsContext.restoreGraphicsState()
try rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: CommandLine.arguments[1]))
