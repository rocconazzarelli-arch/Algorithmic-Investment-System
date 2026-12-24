import AppKit

let destination = CommandLine.arguments[1]
let image = NSImage(size: NSSize(width: 1024, height: 1024), flipped: false) { rect in
    NSColor(calibratedRed: 0.025, green: 0.055, blue: 0.11, alpha: 1).setFill()
    NSBezierPath(roundedRect: rect.insetBy(dx: 30, dy: 30), xRadius: 210, yRadius: 210).fill()
    NSColor(calibratedWhite: 1, alpha: 0.055).setStroke()
    for i in 0...6 {
        let axis = NSBezierPath(); axis.lineWidth = 2
        let t = 150 + Double(i) * 120
        axis.move(to: NSPoint(x: t, y: 170));axis.line(to: NSPoint(x: t, y: 860))
        axis.move(to: NSPoint(x: 150, y: t));axis.line(to: NSPoint(x: 870, y: t));axis.stroke()
    }
    let curve = NSBezierPath();curve.lineWidth = 24;curve.lineCapStyle = .round
    for i in 0...240 {
        let x = Double(i)/240
        let point = NSPoint(x: 170 + 680*x, y: 235 + 540/(1+exp(-10*(x-0.5))))
        if i==0 {curve.move(to: point)} else {curve.line(to:point)}
    }
    NSColor(calibratedRed: 0.27, green: 0.65, blue: 0.96, alpha: 1).setStroke();curve.stroke()
    NSColor(calibratedRed: 1, green: 0.79, blue: 0.31, alpha: 1).setFill()
    NSBezierPath(ovalIn: NSRect(x: 486, y: 482, width: 52, height: 52)).fill()
    let cap = NSBezierPath();cap.move(to:NSPoint(x:350,y:816));cap.line(to:NSPoint(x:510,y:880));cap.line(to:NSPoint(x:670,y:816));cap.line(to:NSPoint(x:510,y:752));cap.close();cap.fill()
    return true
}
guard let tiff = image.tiffRepresentation, let rep = NSBitmapImageRep(data:tiff), let png = rep.representation(using:.png,properties:[:]) else { fatalError("Cannot render icon") }
try png.write(to: URL(fileURLWithPath: destination))
