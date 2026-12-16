import SwiftUI
import SceneKit

struct FootprintGlobeView: UIViewRepresentable {
    var places: [FootprintPlace]
    var selectedID: String?
    var focusRevision: Int
    var resetRevision: Int
    var active: Bool
    var reduceMotion: Bool
    var select: (String) -> Void

    func makeCoordinator() -> Coordinator { Coordinator(self) }
    func makeUIView(context: Context) -> SCNView {
        let view = GlobeSurface(frame: .zero, options: [SCNView.Option.preferredRenderingAPI.rawValue: SCNRenderingAPI.metal.rawValue])
        view.backgroundColor = .clear; view.isOpaque = false
        view.antialiasingMode = .multisampling4X; view.preferredFramesPerSecond = 30
        view.autoenablesDefaultLighting = false; view.allowsCameraControl = false
        view.rendersContinuously = false
        view.scene = context.coordinator.model.scene; view.pointOfView = context.coordinator.model.camera
        view.addGestureRecognizer(UIPanGestureRecognizer(target: context.coordinator, action: #selector(Coordinator.pan(_:))))
        view.addGestureRecognizer(UIPinchGestureRecognizer(target: context.coordinator, action: #selector(Coordinator.pinch(_:))))
        view.addGestureRecognizer(UITapGestureRecognizer(target: context.coordinator, action: #selector(Coordinator.tap(_:))))
        view.isAccessibilityElement = true
        view.accessibilityLabel = "旅行地球"
        view.accessibilityHint = "可以拖动旋转、双指缩放。也可以通过下方全部足迹选择城市。"
        view.accessibilityIdentifier = "footprintGlobe"
        context.coordinator.view = view
        return view
    }
    func updateUIView(_ view: SCNView, context: Context) {
        let c = context.coordinator; c.parent = self
        view.isPlaying = active
        view.scene?.isPaused = !active
        c.model.camera.camera?.projectionDirection = view.bounds.width > view.bounds.height ? .vertical : .horizontal
        let fingerprint = places.map { "\($0.id)|\($0.coordinate?.latitude ?? 999)|\($0.coordinate?.longitude ?? 999)" }.joined(separator: ";") + "|" + (selectedID ?? "")
        if fingerprint != c.fingerprint { c.model.show(places, selected: selectedID); c.fingerprint = fingerprint }
        if focusRevision != c.focusRevision {
            c.focusRevision = focusRevision
            if let place = places.first(where: { $0.id == selectedID }) { c.model.focus(place, animated: !reduceMotion && active) }
        }
        if resetRevision != c.resetRevision {
            c.resetRevision = resetRevision
            c.model.setPose(.init(), animated: !reduceMotion && active)
        }
        if active { view.setNeedsDisplay() }
    }
    static func dismantleUIView(_ view: SCNView, coordinator: Coordinator) {
        view.isPlaying = false; view.scene?.isPaused = true; view.scene = nil
        view.gestureRecognizers?.forEach { view.removeGestureRecognizer($0) }
    }
    @MainActor final class Coordinator: NSObject {
        var parent: FootprintGlobeView
        let model = FootprintGlobeScene(texture: UIImage(named: "FootprintEarth"))
        weak var view: SCNView?
        var fingerprint = "", focusRevision = 0, resetRevision = 0
        private var gesturePose = FootprintGlobeLogic.Pose()
        init(_ parent: FootprintGlobeView) { self.parent = parent }
        @objc func pan(_ gesture: UIPanGestureRecognizer) {
            guard let view, parent.active else { return }
            if gesture.state == .began { gesturePose = model.pose }
            let delta = gesture.translation(in: view)
            let sensitivity = 160 / max(240, view.bounds.width)
            model.setPose(.init(latitude: gesturePose.latitude + Double(delta.y * sensitivity),
                                longitude: gesturePose.longitude - Double(delta.x * sensitivity), distance: model.pose.distance))
            view.setNeedsDisplay()
        }
        @objc func pinch(_ gesture: UIPinchGestureRecognizer) {
            guard let view, parent.active else { return }
            if gesture.state == .began { gesturePose = model.pose }
            var pose = model.pose; pose.distance = gesturePose.distance / max(0.1, Double(gesture.scale))
            model.setPose(pose); view.setNeedsDisplay()
        }
        @objc func tap(_ gesture: UITapGestureRecognizer) {
            guard let view, parent.active, let id = model.city(at: gesture.location(in: view), renderer: view) else { return }
            UISelectionFeedbackGenerator().selectionChanged(); parent.select(id)
        }
    }
}

private final class GlobeSurface: SCNView {
    override func layoutSubviews() {
        super.layoutSubviews()
        pointOfView?.camera?.projectionDirection = bounds.width > bounds.height ? .vertical : .horizontal
        setNeedsDisplay()
    }
}
