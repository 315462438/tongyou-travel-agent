import Foundation
import SceneKit
import AppKit
import simd

@main struct FootprintGlobeTests {
    @MainActor static func main() throws {
        var checks = 0
        func check(_ condition: @autoclosure () -> Bool, _ message: String) {
            precondition(condition(), message); checks += 1
        }
        func near(_ a: Double, _ b: Double) -> Bool { abs(a - b) < 0.00001 }
        let equator = FootprintGlobeLogic.point(latitude: 0, longitude: 0)
        check(near(equator.x, 0) && near(equator.y, 0) && near(equator.z, 1), "Greenwich faces camera")
        let east = FootprintGlobeLogic.point(latitude: 0, longitude: 90)
        check(near(east.x, 1) && near(east.z, 0), "East longitude faces right")
        let north = FootprintGlobeLogic.point(latitude: 90, longitude: 0)
        check(near(north.y, 1), "North pole points up")
        let south = FootprintGlobeLogic.point(latitude: -90, longitude: 0)
        check(near(south.y, -1), "South pole points down")
        let seam1 = FootprintGlobeLogic.point(latitude: 30, longitude: -180)
        let seam2 = FootprintGlobeLogic.point(latitude: 30, longitude: 180)
        check(near(seam1.x, seam2.x) && near(seam1.z, seam2.z), "Date line meets without gap")
        check(near(FootprintGlobeLogic.longitude(1080), 0), "Multiple wraps normalize")
        check(near(FootprintGlobeLogic.longitude(-190), 170), "Negative wrap")
        let bounded = FootprintGlobeLogic.bounded(.init(latitude: 100, longitude: 200, distance: 1))
        check(bounded.latitude == 85 && bounded.longitude == -160 && bounded.distance == 2.15, "No poles flip or camera inside earth")
        check(FootprintGlobeLogic.bounded(.init(latitude: .nan, longitude: .infinity, distance: .nan)) == .init(), "Invalid poses recover")
        check(FootprintGlobeLogic.bounded(.init(distance: 100)).distance == 5.2, "Zoom out bounded")

        func visit(_ id: String, city: String, country: String, region: String, lat: Double?, lon: Double?, day: String) -> FootprintVisit {
            var v = FootprintVisit(); v.id = id; v.city = city; v.countryCode = country; v.region = region
            v.latitude = lat; v.longitude = lon; v.visitedOn = day; return v
        }
        let wuhan = visit("1", city: "武汉", country: "CN", region: "湖北", lat: 30.59, lon: 114.3, day: "2026-10-02")
        var earlier = wuhan; earlier.id = "2"; earlier.visitedOn = "2025-01-01"
        let paris = visit("3", city: "Paris", country: "FR", region: "Île-de-France", lat: 48.85, lon: 2.35, day: "2026-01-01")
        let texas = visit("4", city: "Paris", country: "US", region: "Texas", lat: 33.66, lon: -95.55, day: "2024-01-01")
        let manual = visit("5", city: "未定位城市", country: "CN", region: "某省", lat: nil, lon: nil, day: "2026-01-02")
        let places = FootprintGlobeLogic.places([earlier, paris, manual, wuhan, texas])
        check(places.count == 4, "Same city visits merge")
        check(places[0].visits.map(\.id) == ["1", "2"], "Newest visit first")
        check(places.filter { $0.latest.city == "Paris" }.count == 2, "Same name different countries remain separate")
        check(places.first { $0.latest.id == "5" }?.coordinate == nil, "Unknown city remains without fake zero coordinate")
        check(FootprintGlobeLogic.selection("removed", in: places) == nil, "Deleted selection clears")
        check(FootprintGlobeLogic.selection(places[0].id, in: places) == places[0].id, "Selection survives refresh")
        var invalid = manual; invalid.latitude = 100; invalid.longitude = .nan
        check(FootprintGlobeLogic.places([invalid])[0].coordinate == nil, "Invalid coordinate excluded")
        var source = wuhan; source.cityKey = "geonames:1791247"
        check(FootprintGlobeLogic.key(source) == "geonames:1791247", "Server canonical key preserved")
        let preview = FootprintPreview.visits
        check(preview.map(\.city) == ["合肥", "武汉", "长沙", "北京"], "Preview includes only requested cities")
        check(Set(preview.map(\.id)).count == 4, "Preview identifiers unique")
        check(preview.allSatisfy { !$0.valid && $0.visitedOn.isEmpty && $0.version == nil && $0.tripId == nil }, "Preview cannot be saved as dated visits")
        let previewPlaces = FootprintGlobeLogic.places(preview)
        check(previewPlaces.count == 4 && previewPlaces.allSatisfy { $0.coordinate != nil }, "All preview coordinates valid")
        check(previewPlaces.map { $0.latest.city } == ["合肥", "武汉", "长沙", "北京"], "Preview order stable")
        check(places.count == 4 && places.first?.latest.id == "1", "Preview leaves real visit collection unchanged")

        let root = URL(fileURLWithPath: FileManager.default.currentDirectoryPath)
        let textureURL = root.appendingPathComponent("ios/Tongyou/Resources/Assets.xcassets/FootprintEarth.imageset/earth-blue-marble.jpg")
        let texture = NSImage(contentsOf: textureURL)!
        let model = FootprintGlobeScene(texture: texture)
        model.show(places, selected: places[0].id)
        model.scene.background.contents = NSColor(red: 0.025, green: 0.045, blue: 0.095, alpha: 1)
        let renderer = SCNRenderer(device: MTLCreateSystemDefaultDevice(), options: nil)
        renderer.scene = model.scene; renderer.pointOfView = model.camera
        let directory = URL(fileURLWithPath: "/tmp/tongyou-globe-qa")
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        func snapshot(_ name: String) throws {
            let image = renderer.snapshot(atTime: 0, with: CGSize(width: 900, height: 900), antialiasingMode: .multisampling4X)
            let bitmap = NSBitmapImageRep(data: image.tiffRepresentation!)!
            try bitmap.representation(using: .png, properties: [:])!.write(to: directory.appendingPathComponent(name + ".png"))
            check(bitmap.pixelsWide == 900 && bitmap.pixelsHigh == 900, "Offscreen snapshot size")
            let center = bitmap.colorAt(x: 450, y: 450)!.usingColorSpace(.deviceRGB)!
            check(center.blueComponent > 0.08 || center.greenComponent > 0.08, "Earth renders actual pixels")
        }
        try snapshot("asia")
        model.focus(places[0], animated: false)
        let p = FootprintGlobeLogic.point(latitude: 30.59, longitude: 114.3, radius: 1.012)
        let world = model.globe.simdConvertPosition(SIMD3(Float(p.x), Float(p.y), Float(p.z)), to: nil)
        check(abs(world.x) < 0.00001 && abs(world.y) < 0.00001 && world.z > 1, "Focus centers correct city")
        try snapshot("wuhan")
        check(model.city(at: CGPoint(x: 450, y: 450), renderer: renderer) == places[0].id, "Visible city taps select")
        model.setPose(.init(latitude: -30.59, longitude: 114.3 - 180))
        try snapshot("opposite")
        check(model.city(at: CGPoint(x: 450, y: 450), renderer: renderer) != places[0].id, "Back side cannot be selected through earth")
        model.setPose(.init(latitude: 25, longitude: -85))
        try snapshot("americas")
        model.setPose(.init()); model.show([], selected: nil)
        try snapshot("empty")
        check(model.city(at: CGPoint(x: 450, y: 450), renderer: renderer) == nil, "Empty globe has no invented cities")
        model.show(previewPlaces, selected: previewPlaces[0].id)
        model.focus(previewPlaces[0], animated: false)
        try snapshot("four-cities")
        print("Footprint globe: \(checks) checks passed; rendered to \(directory.path)")
    }
}
