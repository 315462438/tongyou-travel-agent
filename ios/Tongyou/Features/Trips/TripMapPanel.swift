import SwiftUI

/// Drag only the handle so map gestures and itinerary scrolling remain independent.
struct TripMapPanel<MapContent: View, Content: View>: View {
    var expandSignal = 0
    @ViewBuilder let map: (CGFloat) -> MapContent
    @ViewBuilder let content: () -> Content
    @State private var level = 1
    @GestureState private var drag: CGFloat?
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    var body: some View {
        GeometryReader { geometry in
            let landscape = geometry.size.width > geometry.size.height * 1.3
            let available = geometry.size.height
            let high = max(0, min(available - 70, available * 0.83))
            let heights = [min(240, high * 0.6), min(high * 0.86, max(300, available * 0.58)), high]
            let height = heights[level]
            let proposed = height - (drag ?? 0)
            let bounded = min(high, max(heights[0], proposed))
            let overshoot = proposed - bounded
            let displayed = bounded + overshoot / (4 + abs(overshoot) / 24)
            if landscape {
                HStack(spacing: 0) { map(0); content().padding(12).frame(width: geometry.size.width * 0.48).background(.regularMaterial) }
            } else {
                ZStack(alignment: .bottom) {
                    map(height).ignoresSafeArea(edges: .bottom)
                    VStack(spacing: 8) {
                        HStack {
                            Text("当天行程").font(.caption2).foregroundStyle(.secondary)
                            Spacer()
                            Button { change(level == 2 ? 0 : level + 1) } label: {
                                Image(systemName: level == 2 ? "chevron.down" : "chevron.up").frame(width: 44, height: 30)
                            }.accessibilityLabel(level == 2 ? "收起行程面板" : "展开行程面板")
                        }
                        .overlay(alignment: .top) { Capsule().fill(.secondary.opacity(0.35)).frame(width: 36, height: 4).padding(.top, 4).allowsHitTesting(false) }
                        .contentShape(.rect)
                        .gesture(DragGesture(minimumDistance: 5, coordinateSpace: .global)
                            .updating($drag) { value, offset, transaction in
                                transaction.animation = nil
                                offset = value.translation.height
                            }
                            .onEnded { value in
                                let travel = value.translation.height
                                let momentum = (value.predictedEndTranslation.height - travel) * 0.48
                                let target = height - travel - (reduceMotion ? 0 : momentum)
                                change(heights.indices.min { abs(heights[$0] - target) < abs(heights[$1] - target) } ?? level)
                            })
                        .accessibilityIdentifier("tripPanelHandle")
                        content()
                    }
                    .padding(.horizontal, 16).padding(.top, 8)
                    .frame(height: max(0, displayed), alignment: .top)
                    .animation(drag == nil && !reduceMotion ? .spring(response: 0.35, dampingFraction: 0.86) : nil, value: displayed)
                    .background { UnevenRoundedRectangle(topLeadingRadius: 28, topTrailingRadius: 28).fill(.regularMaterial).ignoresSafeArea(edges: .bottom) }
                    .overlay(alignment: .top) { UnevenRoundedRectangle(topLeadingRadius: 28, topTrailingRadius: 28).stroke(.white.opacity(0.18), lineWidth: 0.5).allowsHitTesting(false) }
                    .shadow(color: .black.opacity(0.08), radius: 16, y: -4)
                    .accessibilityIdentifier("tripRoutePanel")
                }
            }
        }
        .onChange(of: expandSignal) { _, _ in change(2) }
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillShowNotification)) { _ in change(2) }
    }
    private func change(_ value: Int) {
        withAnimation(reduceMotion ? nil : .spring(response: 0.35, dampingFraction: 0.86)) { level = min(2, max(0, value)) }
    }
}
