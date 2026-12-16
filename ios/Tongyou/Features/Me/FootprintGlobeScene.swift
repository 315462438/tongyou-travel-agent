import SceneKit
import simd
#if canImport(UIKit)
import UIKit
private typealias GlobeColor = UIColor
#else
import AppKit
private typealias GlobeColor = NSColor
#endif

/// The same native scene is rendered by the phone and by the macOS offscreen checks.
@MainActor final class FootprintGlobeScene {
    let scene = SCNScene()
    let camera = SCNNode()
    let globe = SCNNode()
    let earth: SCNNode
    private let markers = SCNNode()
    private var markerNodes: [String: SCNNode] = [:]
    private(set) var pose = FootprintGlobeLogic.Pose()
    private(set) var selectedID: String?

    init(texture: Any?) {
        earth = SCNNode(geometry: Self.earthGeometry())
        let material = SCNMaterial()
        material.diffuse.contents = texture ?? GlobeColor(red: 0.04, green: 0.2, blue: 0.48, alpha: 1)
        material.lightingModel = .lambert
        material.ambient.contents = GlobeColor(white: 0.5, alpha: 1)
        material.emission.contents = texture
        material.emission.intensity = 0.12
        material.diffuse.magnificationFilter = .linear
        material.diffuse.minificationFilter = .linear
        material.diffuse.mipFilter = .linear
        earth.geometry?.materials = [material]
        earth.name = "earth"
        globe.addChildNode(earth)
        globe.addChildNode(markers)
        scene.rootNode.addChildNode(globe)

        let atmosphere = SCNSphere(radius: 1.018); atmosphere.segmentCount = 96
        let glow = SCNMaterial()
        glow.lightingModel = .constant
        glow.diffuse.contents = GlobeColor(red: 0.12, green: 0.48, blue: 1, alpha: 1)
        glow.writesToDepthBuffer = false
        glow.blendMode = .add
        glow.shaderModifiers = [.surface: """
            #pragma transparent
            float rim = 1.0 - abs(dot(normalize(_surface.normal), normalize(_surface.view)));
            float strength = pow(rim, 3.5) * 0.62;
            _surface.diffuse = float4(float3(0.13, 0.48, 1.0) * strength, strength);
            """]
        atmosphere.materials = [glow]
        let atmosphereNode = SCNNode(geometry: atmosphere)
        atmosphereNode.name = "atmosphere"; atmosphereNode.categoryBitMask = 2
        globe.addChildNode(atmosphereNode)

        camera.camera = SCNCamera()
        camera.camera?.fieldOfView = 42
        camera.camera?.zNear = 0.1; camera.camera?.zFar = 30
        camera.camera?.wantsHDR = false
        scene.rootNode.addChildNode(camera)
        let sun = SCNNode(); sun.light = SCNLight(); sun.light?.type = .directional
        sun.light?.intensity = 950
        sun.light?.color = GlobeColor(red: 0.86, green: 0.93, blue: 1, alpha: 1)
        sun.simdPosition = SIMD3(-3, 4, 5); sun.look(at: SCNVector3Zero)
        scene.rootNode.addChildNode(sun)
        let ambient = SCNNode(); ambient.light = SCNLight(); ambient.light?.type = .ambient
        ambient.light?.intensity = 360
        ambient.light?.color = GlobeColor(red: 0.52, green: 0.65, blue: 0.85, alpha: 1)
        scene.rootNode.addChildNode(ambient)
        setPose(pose)
    }

    func setPose(_ value: FootprintGlobeLogic.Pose, animated: Bool = false) {
        pose = FootprintGlobeLogic.bounded(value)
        SCNTransaction.begin(); SCNTransaction.animationDuration = animated ? 0.65 : 0
        SCNTransaction.animationTimingFunction = CAMediaTimingFunction(name: .easeInEaseOut)
        // Rotate longitude to the central meridian first, then tilt latitude to the viewer.
        let yaw = simd_quatf(angle: Float(-pose.longitude * .pi / 180), axis: SIMD3(0, 1, 0))
        let pitch = simd_quatf(angle: Float(pose.latitude * .pi / 180), axis: SIMD3(1, 0, 0))
        globe.simdOrientation = pitch * yaw
        camera.simdPosition = SIMD3(0, 0, Float(pose.distance))
        SCNTransaction.commit()
    }

    func show(_ places: [FootprintPlace], selected: String?) {
        selectedID = selected
        markers.childNodes.forEach { $0.removeFromParentNode() }; markerNodes.removeAll()
        for place in places {
            guard let coordinate = place.coordinate else { continue }
            let point = FootprintGlobeLogic.point(latitude: coordinate.latitude, longitude: coordinate.longitude, radius: 1.012)
            let anchor = SCNNode()
            anchor.name = "city:" + place.id
            anchor.simdPosition = SIMD3(Float(point.x), Float(point.y), Float(point.z))
            let active = place.id == selected
            let dot = SCNSphere(radius: active ? 0.022 : 0.013)
            dot.segmentCount = 16
            let material = SCNMaterial(); material.lightingModel = .constant
            material.diffuse.contents = active ? GlobeColor.white : GlobeColor(red: 0.37, green: 0.92, blue: 0.98, alpha: 1)
            dot.materials = [material]
            anchor.geometry = dot

            // A raised ring makes a real city discoverable without drawing imaginary journeys.
            let ring = SCNTorus(ringRadius: active ? 0.042 : 0.028, pipeRadius: 0.002)
            ring.ringSegmentCount = 32; ring.pipeSegmentCount = 6; ring.materials = [material]
            let halo = SCNNode(geometry: ring)
            halo.simdOrientation = simd_quatf(from: SIMD3<Float>(0, 1, 0), to: simd_normalize(anchor.simdPosition))
            anchor.addChildNode(halo)
            markers.addChildNode(anchor); markerNodes[place.id] = anchor
        }
    }

    func focus(_ place: FootprintPlace, animated: Bool) {
        guard let coordinate = place.coordinate else { return }
        setPose(.init(latitude: coordinate.latitude, longitude: coordinate.longitude, distance: 2.9), animated: animated)
    }

    /// Screen-space targets are at least 44 points. Front-facing check excludes far-side points.
    func city(at point: CGPoint, renderer: SCNSceneRenderer) -> String? {
        let cameraPosition = camera.presentation.simdWorldPosition
        let candidates = markerNodes.compactMap { id, node -> (String, CGFloat)? in
            let world = node.presentation.simdWorldPosition
            guard simd_dot(world, cameraPosition - world) > 0 else { return nil }
            let projected = renderer.projectPoint(node.presentation.worldPosition)
            guard projected.z > 0 && projected.z < 1 else { return nil }
            let distance = hypot(CGFloat(projected.x) - point.x, CGFloat(projected.y) - point.y)
            return distance <= 24 ? (id, distance) : nil
        }
        return candidates.min { $0.1 < $1.1 }?.0
    }

    /// Explicit equirectangular UVs keep east/west and pole orientation testable.
    private static func earthGeometry() -> SCNGeometry {
        let columns = 160, rows = 80
        var vertices: [SCNVector3] = [], normals: [SCNVector3] = [], uv: [CGPoint] = [], indices: [Int32] = []
        for row in 0...rows {
            for column in 0...columns {
                let point = FootprintGlobeLogic.point(latitude: 90 - Double(row) / Double(rows) * 180, longitude: Double(column) / Double(columns) * 360 - 180)
                let vertex = SCNVector3(Float(point.x), Float(point.y), Float(point.z))
                vertices.append(vertex); normals.append(vertex)
                uv.append(CGPoint(x: Double(column) / Double(columns), y: Double(row) / Double(rows)))
            }
        }
        for row in 0..<rows {
            for column in 0..<columns {
                let a = Int32(row * (columns + 1) + column), b = a + Int32(columns + 1)
                indices.append(contentsOf: [a, b, a + 1, a + 1, b, b + 1])
            }
        }
        return SCNGeometry(sources: [.init(vertices: vertices), .init(normals: normals), .init(textureCoordinates: uv)],
                           elements: [SCNGeometryElement(indices: indices, primitiveType: .triangles)])
    }
}
