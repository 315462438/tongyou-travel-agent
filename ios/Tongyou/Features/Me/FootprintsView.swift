import SwiftUI

struct FootprintsView: View {
    @Environment(AppRouter.self) private var router
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.dynamicTypeSize) private var typeSize
    @State private var list: FootprintList?
    @State private var editor: FootprintVisit?
    @State private var pendingEditor: FootprintVisit?
    @State private var deleting: FootprintVisit?
    @State private var error: String?
    @State private var busy = false
    @State private var loading = false
    @State private var showRecords = false
    @State private var recordFilter: String?
    @State private var selectedID: String?
    @State private var focusRevision = 0
    @State private var resetRevision = 0
    @State private var preview = false
    private let ice = Color(red: 0.5, green: 0.88, blue: 1)
    private var places: [FootprintPlace] { FootprintGlobeLogic.places(preview ? FootprintPreview.visits : (list?.visits ?? [])) }
    private var selected: FootprintPlace? { places.first { $0.id == selectedID } }
    private var active: Bool { router.tab == .footprints && !router.aiOpen && scenePhase == .active && !showRecords && editor == nil }

    var body: some View {
        GeometryReader { geo in
            ZStack {
                FootprintSky().ignoresSafeArea()
                if geo.size.height < 470 || typeSize.isAccessibilitySize {
                    ScrollView {
                        VStack(spacing: 18) { heading; stats; globe.frame(height: max(250, min(geo.size.width, 390))); bottomCard }.padding(.vertical, 12)
                    }
                } else {
                    VStack(spacing: 12) { heading; stats; globe.frame(maxHeight: .infinity); bottomCard }.padding(.vertical, 12)
                }
            }.foregroundStyle(.white).environment(\.colorScheme, .dark)
        }
        .task(id: router.tab == .footprints) { if router.tab == .footprints { await load() } }
        .onChange(of: scenePhase) { _, phase in if phase == .active && router.tab == .footprints { Task { await load() } } }
        .sheet(item: $editor) { visit in FootprintEditor(initial: visit) { Task { await load() } } }
        .sheet(isPresented: $showRecords, onDismiss: {
            if let pendingEditor { editor = pendingEditor; self.pendingEditor = nil }
        }) { records }
    }
    private var heading: some View {
        HStack(alignment: .top) {
            VStack(alignment: .leading, spacing: 6) {
                Text("我的旅行星球").font(.system(.title, design: .rounded, weight: .bold))
                Label(preview ? "效果预览 · 合肥 / 武汉 / 长沙 / 北京" : "每一次出发，都留下光", systemImage: "sparkle").font(.subheadline).foregroundStyle(ice.opacity(0.85))
            }
            Spacer(minLength: 8)
            Button { recordFilter = nil; showRecords = true } label: {
                Image(systemName: "list.bullet").font(.system(size: 18, weight: .medium)).frame(width: 44, height: 44)
            }.background(.white.opacity(0.08), in: Circle()).overlay(Circle().strokeBorder(.white.opacity(0.12)))
                .accessibilityLabel("全部足迹").accessibilityIdentifier("footprintRecords")
        }.padding(.horizontal, 24)
    }
    private var stats: some View {
        HStack(spacing: 0) {
            stat(preview ? 4 : list?.cityCount, preview ? "座预览城市" : "座城市", prominent: true)
            Rectangle().fill(.white.opacity(0.14)).frame(width: 1, height: 28).padding(.horizontal, 22)
            stat(preview ? 1 : list?.countryCount, "个国家 / 地区")
            Spacer(minLength: 12)
            if preview {
                VStack(alignment: .leading, spacing: 3) { Text("预览").font(.title3.weight(.semibold)).foregroundStyle(ice); Text("未保存").font(.caption).foregroundStyle(.white.opacity(0.65)) }
            } else { stat(list?.visitCount, "次到访") }
        }.padding(.horizontal, 26).padding(.top, 5).accessibilityElement(children: .combine)
    }
    private func stat(_ count: Int?, _ label: String, prominent: Bool = false) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(count.map(String.init) ?? "—").font(.system(size: prominent ? 34 : 26, weight: .semibold, design: .rounded)).foregroundStyle(prominent ? ice : .white).monospacedDigit()
            Text(label).font(.caption).foregroundStyle(.white.opacity(0.65))
        }
    }
    private var globe: some View {
        ZStack(alignment: .bottom) {
            FootprintGlobeView(places: places, selectedID: selectedID, focusRevision: focusRevision, resetRevision: resetRevision,
                               active: active, reduceMotion: reduceMotion, select: select).padding(.bottom, 36)
            HStack {
                Label("拖动探索 · 双指缩放", systemImage: "hand.draw").font(.caption).foregroundStyle(.white.opacity(0.6))
                Spacer()
                Button { selectedID = nil; resetRevision += 1 } label: {
                    Label("全景", systemImage: "globe.asia.australia").font(.caption.weight(.medium)).padding(.horizontal, 14).frame(height: 40)
                }.background(.white.opacity(0.07), in: Capsule()).accessibilityLabel("恢复完整地球").accessibilityIdentifier("footprintReset")
            }.padding(.horizontal, 24)
        }
    }
    private var bottomCard: some View {
        VStack(alignment: .leading, spacing: 14) {
            if let error {
                HStack(alignment: .top) {
                    Image(systemName: "wifi.exclamationmark").foregroundStyle(.orange)
                    Text(error).font(.footnote).lineLimit(3)
                    Spacer(minLength: 0)
                    Button("重试") { Task { await load() } }.font(.footnote.weight(.semibold)).disabled(loading)
                }
            }
            if preview {
                VStack(alignment: .leading, spacing: 8) {
                    HStack {
                        Text(selected?.latest.city ?? "四座城，四束旅行的光").font(.headline)
                        Spacer(); Text("效果预览").font(.caption.weight(.medium)).foregroundStyle(ice)
                    }
                    Text("点城市名，看看它在地球上的位置").font(.footnote).foregroundStyle(.white.opacity(0.65))
                    HStack(spacing: 6) {
                        ForEach(places) { place in
                            Button { select(place.id) } label: {
                                Text(place.latest.city).font(.subheadline.weight(.medium)).frame(maxWidth: .infinity, minHeight: 44)
                            }.foregroundStyle(place.id == selectedID ? Color.black : ice)
                                .background(place.id == selectedID ? ice : .white.opacity(0.08), in: Capsule())
                                .accessibilityIdentifier("footprintPreview_" + place.latest.city)
                        }
                    }
                }
            } else if loading && list == nil {
                HStack(spacing: 10) { ProgressView(); Text("正在找回你的旅行记忆…").font(.subheadline) }
            } else if let place = selected ?? places.first {
                HStack(alignment: .top) {
                    VStack(alignment: .leading, spacing: 5) {
                        Text(selected == nil ? "最近点亮" : "在这里留下的足迹").font(.caption).foregroundStyle(ice)
                        Text(place.latest.city).font(.title2.bold()).lineLimit(1)
                        Text("\(place.latest.country) · \(place.latest.visitedOn.replacingOccurrences(of: "-", with: "."))").font(.footnote).foregroundStyle(.white.opacity(0.65))
                        if place.coordinate == nil { Text("还没有地图位置，已计入足迹").font(.caption).foregroundStyle(.orange) }
                    }
                    Spacer()
                    Button { recordFilter = place.id; showRecords = true } label: {
                        VStack(spacing: 4) { Image(systemName: "arrow.up.right").font(.title3); Text("\(place.visits.count) 次到访").font(.caption) }.frame(minWidth: 64, minHeight: 58)
                    }.foregroundStyle(ice).accessibilityLabel("查看\(place.latest.city)的到访记录")
                }
            } else if list != nil {
                VStack(alignment: .leading, spacing: 6) {
                    Text("世界很大，先点亮一座城").font(.headline)
                    Text("家乡、一次周末出走，都是你的旅行故事。").font(.footnote).foregroundStyle(.white.opacity(0.65)).fixedSize(horizontal: false, vertical: true)
                }
            }
            Button { if preview { setPreview(false) } else { editor = FootprintVisit() } } label: {
                Label(preview ? "返回我的足迹" : "点亮一座城市", systemImage: preview ? "arrow.uturn.backward" : "plus").font(.subheadline.weight(.semibold)).frame(maxWidth: .infinity).padding(.vertical, 14)
            }.foregroundStyle(Color(red: 0.02, green: 0.13, blue: 0.23))
                .background(LinearGradient(colors: [Color(red: 0.67, green: 0.94, blue: 1), ice], startPoint: .topLeading, endPoint: .bottomTrailing), in: Capsule())
                .buttonStyle(TravelPressStyle()).accessibilityIdentifier(preview ? "footprintExitPreview" : "footprintAdd")
            if !preview, list?.visits.isEmpty == true {
                Button("先看四城点亮效果") { setPreview(true) }.font(.footnote.weight(.medium)).foregroundStyle(ice).frame(maxWidth: .infinity, minHeight: 32).accessibilityIdentifier("footprintPreview")
            }
            HStack(spacing: 5) { Image(systemName: preview ? "eye" : "lock"); Text(preview ? "临时展示 · 不计入真实足迹" : "仅自己可见 · 只记录真正去过的地方") }.font(.caption2).foregroundStyle(.white.opacity(0.55)).frame(maxWidth: .infinity)
        }.padding(18)
            .background(LinearGradient(colors: [.white.opacity(0.1), .white.opacity(0.035)], startPoint: .topLeading, endPoint: .bottomTrailing), in: .rect(cornerRadius: 26))
            .overlay(RoundedRectangle(cornerRadius: 26).strokeBorder(.white.opacity(0.12))).padding(.horizontal, 20)
    }
    private var records: some View {
        NavigationStack {
            List {
                if let error { Section { Text(error).foregroundStyle(.red); Button("重试加载") { Task { await load() } }.disabled(loading) } }
                if places.isEmpty {
                    ContentUnavailableView("从第一座城市开始", systemImage: "globe.asia.australia", description: Text("把真正去过的地方，留在你的旅行星球上。"))
                    Button("点亮一座城市") { pendingEditor = FootprintVisit(); showRecords = false }
                }
                ForEach(places.filter { recordFilter == nil || $0.id == recordFilter }) { place in
                    Section {
                        Button { select(place.id); showRecords = false } label: { Label("在地球上看\(place.latest.city)", systemImage: "globe.asia.australia") }.disabled(place.coordinate == nil)
                        ForEach(place.visits) { visit in
                            VStack(alignment: .leading, spacing: 8) {
                                Text(preview ? "效果预览 · 未保存" : visit.visitedOn).font(.headline)
                                Text("\(visit.region) · \(visit.country)").font(.subheadline).foregroundStyle(.secondary)
                                if !visit.note.isEmpty { Text(visit.note).font(.subheadline) }
                                if visit.latitude == nil { Text("未定位，已计入足迹").font(.caption).foregroundStyle(.secondary) }
                                if let id = visit.tripId { Button(visit.tripTitle ?? "查看关联行程") { showRecords = false; router.tab = .home; router.openTripID = id } }
                                if !preview { HStack {
                                    Button("编辑") { pendingEditor = visit; showRecords = false }
                                    Spacer(); Button("删除", role: .destructive) { deleting = visit }
                                }.buttonStyle(.borderless).disabled(busy) }
                            }.padding(.vertical, 5)
                        }
                    } header: { Text(preview ? place.latest.city : "\(place.latest.city) · \(place.visits.count) 次到访") }
                }
            }.navigationTitle(preview ? "预览城市" : recordFilter == nil ? "全部足迹" : "到访记录").navigationBarTitleDisplayMode(.inline)
                .refreshable { await load() }
                .toolbar { ToolbarItem(placement: .confirmationAction) { Button("完成") { showRecords = false } } }
                .confirmationDialog("删除这次到访记录？", isPresented: Binding(get: { deleting != nil }, set: { if !$0 { deleting = nil } })) {
                    Button("删除足迹", role: .destructive) { if let v = deleting { remove(v) }; deleting = nil }
                }
        }.presentationDetents([.medium, .large]).presentationDragIndicator(.visible)
    }
    private func select(_ id: String) { selectedID = id; focusRevision += 1 }
    private func setPreview(_ value: Bool) { preview = value; selectedID = nil; recordFilter = nil; resetRevision += 1 }
    private func load() async {
        guard !loading else { return }; loading = true; defer { loading = false }
        do {
            let reply = try await API.shared.get("footprints", as: FootprintList.self)
            guard !Task.isCancelled else { return }
            list = reply; error = nil
            selectedID = FootprintGlobeLogic.selection(selectedID, in: places)
            recordFilter = FootprintGlobeLogic.selection(recordFilter, in: places)
        } catch { if !Task.isCancelled { self.error = error.localizedDescription } }
    }
    private func remove(_ v: FootprintVisit) {
        busy = true
        Task { defer { busy = false }; do { _ = try await API.shared.request("DELETE", "footprints/\(v.id)", query: ["version":String(v.version ?? 1)]); await load() } catch { self.error = error.localizedDescription } }
    }
}

private struct FootprintSky: View {
    var body: some View {
        ZStack {
            Color(red: 0.025, green: 0.045, blue: 0.095)
            RadialGradient(colors: [Color(red: 0.06, green: 0.19, blue: 0.31), .clear], center: .init(x: 0.4, y: 0.42), startRadius: 20, endRadius: 380)
            Canvas { context, size in
                for index in 0..<72 {
                    let x = CGFloat((index * 137 + 29) % 997) / 997 * size.width
                    let y = CGFloat((index * 251 + 71) % 991) / 991 * size.height
                    let radius: CGFloat = index % 7 == 0 ? 1 : 0.55
                    context.fill(Path(ellipseIn: CGRect(x: x, y: y, width: radius * 2, height: radius * 2)), with: .color(.white.opacity(index % 7 == 0 ? 0.38 : 0.16)))
                }
            }.accessibilityHidden(true)
        }.allowsHitTesting(false)
    }
}
