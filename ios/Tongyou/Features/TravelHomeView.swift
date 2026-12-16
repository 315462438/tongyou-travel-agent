import SwiftUI

struct HomeView: View {
    @Environment(AppSession.self) private var session
    @Environment(AppRouter.self) private var router
    @State private var path = NavigationPath()
    @State private var trips: [TripSummary] = []
    @State private var cities = ["杭州", "平潭岛", "武功山", "武汉"]
    @State private var covers: [String: String] = [:]
    @State private var recent: ConversationSummary?
    @State private var loading = true
    @State private var error: String?
    @State private var showAll = false
    @State private var showNotifications = false
    @State private var creating = false
    @State private var title = ""
    @State private var hasDate = false
    @State private var startDate = Date()
    @State private var busy = false
    @State private var unread = 0
    @State private var today: TodayTrip?
    @Environment(\.openURL) private var openURL
    @Namespace private var transition

    var body: some View {
        NavigationStack(path: $path) {
            ScrollView {
                VStack(alignment: .leading, spacing: 28) {
                    Text("\(session.account?.displayName ?? "朋友")，你好").font(.subheadline).foregroundStyle(.secondary).lineLimit(1)
                    if let today { todayCard(today) }
                    HStack(spacing: 12) {
                        Button { creating = true } label: { Label("新建旅行", systemImage: "plus").frame(minHeight: 32) }.buttonStyle(.glassProminent)
                        Button { ask("帮我把这篇攻略整理成行程：") } label: { Label("导入攻略", systemImage: "arrow.up.right").frame(minHeight: 32) }.buttonStyle(.glass)
                    }.font(.subheadline)
                    VStack(alignment: .leading, spacing: 16) {
                        HStack { Text("我的旅行").font(.title3.weight(.semibold)); Spacer(); Button("全部行程 ↗") { showAll = true }.font(.caption).frame(minHeight: 44) }
                        PendingInvites { Task { await load() } }
                        if loading { ProgressView("正在打开旅行册…").frame(maxWidth: .infinity).padding(24) }
                        else if let error {
                            VStack(spacing: 12) { Text(error).font(.subheadline); Button("重新加载") { Task { await load() } } }.padding()
                        } else if trips.isEmpty {
                            Button { ask("帮我规划一次轻松的周末旅行") } label: {
                                VStack(alignment: .leading, spacing: 12) {
                                    Text("第一本旅行册，等你翻开").font(.headline)
                                    Text("一起想想去哪儿 ↗").font(.subheadline)
                                }.foregroundStyle(.white).padding(20)
                                    .frame(maxWidth: .infinity, minHeight: 190, alignment: .bottomLeading)
                                    .background { AlbumPhoto(url: nil, index: 0) }
                                    .clipShape(.rect(cornerRadius: 20))
                            }.buttonStyle(TravelPressStyle())
                        } else {
                            ScrollView(.horizontal, showsIndicators: false) {
                                HStack(spacing: 14) {
                                    ForEach(Array(trips.prefix(4).enumerated()), id: \.element.id) { index, trip in
                                        NavigationLink(value: TripRef(id: trip.id)) {
                                            TravelBookCard(trip: trip, index: index, cover: covers[trip.coverCity])
                                                .containerRelativeFrame(.horizontal) { width, _ in trips.count == 1 ? width : width * 0.86 }
                                                .matchedTransitionSource(id: trip.id, in: transition)
                                        }.buttonStyle(TravelPressStyle())
                                    }
                                }.scrollTargetLayout().padding(.vertical, 6)
                            }.scrollTargetBehavior(.viewAligned).scrollClipDisabled()
                        }
                    }
                    VStack(alignment: .leading, spacing: 14) {
                        if let recent {
                            Button {
                                router.petChatRequest = PetChatRoute(id: recent.id, title: recent.title)
                                router.aiOpen = true
                            } label: {
                                HStack {
                                    Label("继续规划", systemImage: "message")
                                    Text(recent.title).foregroundStyle(.secondary).lineLimit(1)
                                    Spacer()
                                    Image(systemName: "chevron.right")
                                }.font(.subheadline).frame(minHeight: 44)
                            }
                        }
                        Text("下一站灵感").font(.title3.weight(.semibold))
                        ScrollView(.horizontal, showsIndicators: false) {
                            HStack(spacing: 14) {
                                ForEach(Array(cities.prefix(4).enumerated()), id: \.element) { index, city in
                                    Button { ask("我想去\(city)，帮我规划一次旅行") } label: {
                                        ZStack(alignment: .bottomLeading) {
                                            AlbumPhoto(url: covers[city], index: index + 2)
                                            Text(city).font(.headline).foregroundStyle(.white).padding(16)
                                        }.frame(width: 220, height: 150).clipShape(.rect(cornerRadius: 22))
                                    }.buttonStyle(TravelPressStyle())
                                }
                            }.padding(.vertical, 4)
                        }.scrollClipDisabled()
                    }
                }.padding(.horizontal, 18).padding(.bottom, 26)
            }
            .screenBackground().toolbar(.hidden, for: .tabBar)
            .toolbar {
                ToolbarItem(placement: .topBarLeading) { Text("17同游").font(.headline).fixedSize() }.sharedBackgroundVisibility(.hidden)
                ToolbarItem(placement: .topBarTrailing) { Button { showNotifications = true } label: { Image(systemName: unread > 0 ? "bell.badge" : "bell") }.accessibilityLabel(unread > 0 ? "通知，\(unread) 条未读" : "通知") }
            }
            .navigationDestination(for: TripRef.self) { ref in
                TripDetailView(tripID: ref.id, notification: ref.notification).navigationTransition(.zoom(sourceID: ref.id, in: transition))
                    .onDisappear { Task { await load() } }
            }
            .sheet(isPresented: $showAll, onDismiss: { Task { await load() } }) { TripsView() }
            .sheet(isPresented: $showNotifications, onDismiss: { Task { await loadUnread() } }) { NotificationsView() }
            .sheet(isPresented: $creating) { createSheet }
            .onChange(of: router.openTripNotification, initial: true) { _, target in
                if let target {
                    path.append(TripRef(id: target.tripID, notification: target))
                    router.openTripNotification = nil
                }
            }
            .onChange(of: router.openTripID, initial: true) { _, id in
                if let id { path.append(TripRef(id: id)); router.openTripID = nil }
            }
            .task { await load(); await loadUnread() }
            .task(id: trips.prefix(4).map(\.coverCity)) { await loadInspiration() }
            .task(id: router.aiOpen) {
                guard !router.aiOpen else { return }
                recent = try? await API.shared.get("chat/conversations", as: [ConversationSummary].self).first
                if !loading { await load() }
            }
            .refreshable { await load() }
        }
        .onChange(of: path.count) { _, count in router.travelDetailOpen = count > 0 }
    }
    private func ask(_ prompt: String) { router.aiPrompt = prompt; router.aiOpen = true }

    /// 出行期间（或临出发）先给今天的安排，不用再去翻行程。
    private func todayCard(_ trip: TodayTrip) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Button { path.append(TripRef(id: trip.id)) } label: {
                HStack {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(trip.day.map { "今天 · 第 \($0) / \(trip.days ?? $0) 天" } ?? (trip.startsIn == 1 ? "明天出发" : "还有 \(trip.startsIn ?? 0) 天出发"))
                            .font(.footnote.weight(.semibold)).foregroundStyle(Palette.sky)
                        Text((trip.dayTitle ?? "").isEmpty ? trip.title : trip.dayTitle!).font(.title3.weight(.semibold)).foregroundStyle(.primary)
                            .multilineTextAlignment(.leading)
                    }
                    Spacer()
                    Image(systemName: "chevron.right").font(.footnote).foregroundStyle(.secondary)
                }
            }.buttonStyle(TravelPressStyle())
            if trip.day != nil, (trip.stops ?? []).isEmpty {
                Text("今天还没有安排，打开行程加几个地点。").font(.footnote).foregroundStyle(.secondary)
            }
            ForEach((trip.stops ?? []).prefix(5)) { stop in
                Divider()
                HStack(spacing: 8) {
                    if !(stop.startTime ?? "").isEmpty { Text(stop.startTime!).font(.footnote).monospacedDigit().foregroundStyle(.secondary) }
                    Text(stop.name).font(.subheadline).lineLimit(1)
                    Spacer(minLength: 8)
                    if let url = stop.navURL {
                        Button("导航") { openURL(url) }.buttonStyle(.glassProminent).font(.footnote)
                            .accessibilityLabel("导航到 \(stop.name)")
                    }
                }
            }
            if (trip.stops ?? []).count > 5 { Text("还有 \((trip.stops ?? []).count - 5) 个地点").font(.footnote).foregroundStyle(.secondary) }
        }
        .padding(16).glassCard(cornerRadius: 24)
    }
    private var createSheet: some View {
        NavigationStack {
            Form {
                Section("给这次旅行起个名字") { TextField("比如：杭州的慢周末", text: $title) }
                Section {
                    Toggle("已确定出发日期", isOn: $hasDate.animation())
                    if hasDate { DatePicker("出发日期", selection: $startDate, displayedComponents: .date) }
                } footer: { Text("填了之后，出行当天首页会直接显示今天的安排。之后也可以在行程里改。") }
                Section { Button(busy ? "正在创建…" : "创建旅行") { Task { await create() } }.disabled(busy || title.trimmingCharacters(in: .whitespaces).isEmpty) }
                if let error { Text(error).foregroundStyle(.red).font(.footnote) }
            }.navigationTitle("新建旅行").navigationBarTitleDisplayMode(.inline)
                .toolbar { ToolbarItem(placement: .cancellationAction) { Button("取消") { creating = false } } }
        }.presentationDetents([.medium, .large]).presentationDragIndicator(.visible)
    }
    private func create() async {
        guard !busy else { return }; busy = true
        defer { busy = false }
        do {
            struct Created: Decodable { var id: String }
            let day = AlbumDate.day(startDate)
            let result = try await API.shared.post("trips", body: ["title": title, "days": 2, "start_date": hasDate ? String(day.prefix(10)) : ""], as: Created.self)
            Haptics.success()
            creating = false; title = ""; hasDate = false; await load(); path.append(TripRef(id: result.id))
        } catch { Haptics.error(); self.error = error.localizedDescription }
    }
    private func load() async {
        let date = AlbumDate.day(Date())
        struct Today: Decodable { var trip: TodayTrip? }
        today = (try? await API.shared.get("trips/today", query: ["date": String(date.prefix(10))], as: Today.self))?.trip
        do { trips = try await API.shared.get("trips", as: [TripSummary].self); error = nil }
        catch { self.error = error.localizedDescription }
        loading = false
    }
    private func loadUnread() async {
        struct Count: Decodable { var unread: Int }
        async let notes = try? API.shared.get("notifications/unread-count", as: Count.self)
        async let news = try? API.shared.get("announcements/unread", as: Count.self)
        unread = (await notes)?.unread ?? 0
        unread += (await news)?.unread ?? 0
    }
    private func loadInspiration() async {
        struct Inspiration: Decodable { var trending: [String] }
        if let data = try? await API.shared.get("onboarding", as: Inspiration.self), !data.trending.isEmpty { cities = data.trending }
        struct Covers: Decodable { var covers: [String: String] }
        let places = Set(trips.prefix(4).map(\.coverCity) + cities.prefix(4)).filter { !$0.isEmpty }
        let names = places.sorted()
        for offset in stride(from: 0, to: names.count, by: 5) {
            let query = names.dropFirst(offset).prefix(5).map { URLQueryItem(name: "destinations", value: $0) }
            if let data = try? await API.shared.request("GET", "onboarding/covers", items: query),
               let reply = try? API.shared.decode(Covers.self, data), !Task.isCancelled {
                covers.merge(reply.covers) { _, new in new }
            }
        }
    }
}

private extension TripSummary {
    var coverCity: String {
        String((destination ?? "").components(separatedBy: CharacterSet(charactersIn: "、,，→/;；")).first?.trimmingCharacters(in: .whitespacesAndNewlines).prefix(12) ?? "")
    }
}

private struct AlbumPhoto: View {
    let url: String?
    let index: Int
    @State private var image: UIImage?
    private static let names = ["1476514525535-07fb3b4ae5f1", "1507525428034-b723cf961d3e", "1469474968028-56623f02e42e", "1436491865332-7a61a109cc05"]
    var body: some View {
        GeometryReader { bounds in
            ZStack {
                Color.black.opacity(0.6)
                if let image { Image(uiImage: image).resizable().scaledToFill() }
                LinearGradient(colors: [.clear, .black.opacity(0.74)], startPoint: .top, endPoint: .bottom)
            }.frame(width: bounds.size.width, height: bounds.size.height).clipped()
        }.task(id: url) {
            image = UIImage(named: "travel-" + Self.names[index % 4] + ".webp")
            if let url, let source = ImageCache.url(for: API.proxied(url)),
               let loaded = await ImageCache.shared.load(source), !Task.isCancelled { image = loaded }
        }
    }
}

struct TravelBookCard: View {
    var trip: TripSummary
    var index: Int
    var cover: String?
    var body: some View {
        let days = max(1, trip.days ?? 1)
        let info = AlbumDate.caption(trip.startDate, days: days)
        VStack(alignment: .leading, spacing: 7) {
            HStack {
                Text(info.status)
                if trip.role != "owner" { Label("一起规划", systemImage: "person.2") }
            }.font(.caption.weight(.medium)).padding(.horizontal, 10).padding(.vertical, 6).background(.black.opacity(0.55), in: Capsule())
            Spacer(minLength: 32)
            Label(trip.coverCity.isEmpty ? "目的地待定" : trip.destination ?? "", systemImage: "mappin").font(.caption).lineLimit(1)
            Text(trip.title).font(.title3.bold()).lineLimit(2).multilineTextAlignment(.leading)
            Label("\(info.dates)  ·  \(days) 天", systemImage: "calendar").font(.caption).monospacedDigit()
        }.foregroundStyle(.white).padding(17)
            .frame(maxWidth: .infinity, minHeight: 218, alignment: .leading)
            .background { AlbumPhoto(url: cover, index: index) }
            .clipShape(.rect(cornerRadius: 20))
    }
}


struct TodayTrip: Decodable {
    struct Stop: Decodable, Identifiable {
        var id: String; var name: String; var startTime: String?; var nav: JSONValue?
        /// 境内开高德，境外开苹果地图（高德没有当地数据）
        var navURL: URL? {
            (nav?["domestic"]?.bool == false ? nav?["apple"]?.string : nav?["amap"]?.string).flatMap(URL.init(string:))
        }
    }
    var id: String; var title: String; var days: Int?
    var day: Int?; var dayTitle: String?; var startsIn: Int?; var stops: [Stop]?
}
