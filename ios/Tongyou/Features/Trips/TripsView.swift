import MapKit
import SwiftUI

struct TripsView: View {
    @Environment(AppRouter.self) private var router
    @State private var path = NavigationPath()
    @State private var creating = false
    @State private var newTitle = ""
    @State private var trips: [TripSummary] = []
    @State private var removal: TripSummary?
    @State private var removing = false
    @State private var loading = true
    @State private var error: String?

    var body: some View {
        NavigationStack(path: $path) {
            ScrollView {
                LazyVStack(spacing: 14) {
                    PendingInvites { Task { await load() } }
                    if let error {
                        Label(error, systemImage: "wifi.exclamationmark").font(.footnote).foregroundStyle(.secondary)
                    }
                    ForEach(trips) { trip in
                        HStack(spacing: 6) {
                            NavigationLink(value: TripRef(id: trip.id)) { TripRow(trip: trip) }
                                .buttonStyle(TravelPressStyle())
                            Button { removal = trip } label: {
                                Image(systemName: trip.role == "owner" ? "trash" : "rectangle.portrait.and.arrow.right")
                                    .frame(width: 44, height: 44)
                            }
                            .tint(trip.role == "owner" ? .red : Palette.sky)
                            .accessibilityLabel(trip.role == "owner" ? "删除行程 \(trip.title)" : "退出行程 \(trip.title)")
                            .disabled(removing)
                        }
                    }
                }
                .padding(16)
            }
            .overlay {
                if loading && trips.isEmpty { ProgressView() }
                else if !loading && trips.isEmpty && error == nil {
                    EmptyState(symbol: "map", title: "还没有协同行程", message: "在对话里生成攻略后，点“转成协同行程”就会出现在这里。")
                }
            }
            .navigationTitle("行程")
            .navigationDestination(for: TripRef.self) { TripDetailView(tripID: $0.id, notification: $0.notification).onDisappear { Task { await load() } } }
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button { newTitle = ""; creating = true } label: { Image(systemName: "plus") }.accessibilityLabel("新建行程")
                }
            }
            .alert("新建行程", isPresented: $creating) {
                TextField("比如：国庆杭州 3 天", text: $newTitle)
                Button("取消", role: .cancel) {}
                Button("创建") { create() }
            }
            .confirmationDialog(removal?.role == "owner" ? "删除这份行程？" : "退出这份行程？", isPresented: Binding(get: { removal != nil }, set: { if !$0 { removal = nil } }), titleVisibility: .visible) {
                if let target = removal {
                    Button(target.role == "owner" ? "删除行程" : "退出行程", role: .destructive) { remove(target) }
                }
                Button("取消", role: .cancel) { removal = nil }
            } message: {
                Text(removal?.role == "owner" ? "所有成员都将失去此行程及其共同账单，无法恢复。" : "只从你的列表移除，不影响其他成员和已有共同账单。")
            }
            .onChange(of: router.openTripID, initial: true) { _, id in
                if let id { path.append(TripRef(id: id)); router.openTripID = nil }
            }
            .refreshable { await load() }
            .task { await load() }
            .screenBackground()
        }
    }

    private func remove(_ trip: TripSummary) {
        guard !removing else { return }
        removing = true
        Task {
            defer { removing = false }
            do {
                _ = try await API.shared.request(trip.role == "owner" ? "DELETE" : "POST", "trips/\(trip.id)" + (trip.role == "owner" ? "" : "/leave"))
                trips.removeAll { $0.id == trip.id }
                error = nil
            } catch { self.error = error.localizedDescription }
        }
    }

    private func create() {
        Task {
            struct Created: Decodable { var id: String }
            do {
                let trip = try await API.shared.post("trips", body: ["title": newTitle.isEmpty ? "新行程" : newTitle, "days": 2], as: Created.self)
                await load()
                path.append(TripRef(id: trip.id))
            } catch { self.error = error.localizedDescription }
        }
    }

    private func load() async {
        do {
            trips = try await API.shared.get("trips", as: [TripSummary].self)
            error = nil
        } catch is CancellationError {
        } catch { self.error = error.localizedDescription }
        loading = false
    }
}

private struct TripRow: View {
    let trip: TripSummary
    var body: some View {
        HStack(spacing: 14) {
            VStack(spacing: 0) {
                Text("\(trip.days ?? 1)").font(.title2.bold()).foregroundStyle(Palette.sky)
                Text("天").font(.caption2).foregroundStyle(.secondary)
            }
            .frame(width: 56, height: 56)
            .glassEffect(.regular.tint(Palette.sky.opacity(0.12)), in: .rect(cornerRadius: 16))
            VStack(alignment: .leading, spacing: 4) {
                Text(trip.title).font(.headline).lineLimit(1)
                HStack(spacing: 6) {
                    if let destination = trip.destination, !destination.isEmpty { Text(destination) }
                    if trip.role == "editor" { Text("· 受邀编辑") }
                    Text("· " + ISODate.relative(trip.updatedAt))
                }
                .font(.caption).foregroundStyle(.secondary).lineLimit(1)
            }
            Spacer()
            Image(systemName: "chevron.right").foregroundStyle(.tertiary)
        }
        .padding(14)
        .glassCard(cornerRadius: 22, interactive: true)
    }
}

struct TripDetailView: View {
    let tripID: String
    var notification: TripNotificationTarget? = nil
    @State private var notificationConsumed = false
    @State private var focusPollID: String?
    @State private var trip: TripDetail?
    @State private var expenses: ExpenseSummary?
    @State private var day = 1
    @State private var error: String?
    @State private var camera: MapCameraPosition = .automatic
    @State private var selectedStop: String?
    @State private var viewingStop: TripDetail.Stop?
    @State private var editing: TripDetail.Stop?
    @State private var quickExpandSignal = 0
    @State private var quickWriteVersion = 0
    @State private var lastQuickMove: TripQuickMove?
    @State private var quickMoveNotice: String?
    @State private var quickMoving = false
    @State private var adding = false
    @State private var sheet: Sheet?
    @State private var showingLedger = false
    @State private var newPoll = false
    @State private var polls: [TripPoll] = []
    @State private var askingDate = false
    @State private var retryingImport = false
    @State private var confirmingRemoval = false
    @State private var removing = false
    @State private var petMemberBaseline: [String]?
    @State private var petBaselineTrip: String?
    @State private var petWelcome = ""
    @Environment(AppRouter.self) private var router
    @Environment(\.verticalSizeClass) private var verticalSizeClass
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL
    @Environment(AppSession.self) private var session

    private enum Sheet: String, Identifiable { case settings, reorder, members, copilot, expense; var id: String { rawValue } }
    private var isOwner: Bool {
        trip?.members?.first { $0.username == session.account?.username }?.role == "owner"
    }

    var body: some View {
        Group {
            if let trip {
                TripMapPanel(expandSignal: quickExpandSignal) { inset in
                    map(trip).safeAreaInset(edge: .bottom) { Color.clear.frame(height: inset) }
                } content: {
                VStack(spacing: 10) {
                if !petWelcome.isEmpty && router.petPreferences.visible {
                    PetMemberWelcome(text: petWelcome, quiet: router.petPreferences.quiet) { petWelcome = "" }
                }
                daySelector(trip)
                dayOverview(trip)
                ScrollViewReader { proxy in
                    ScrollView {
                        VStack(alignment: .leading, spacing: 14) {
                    if let error {
                        Label(error, systemImage: "exclamationmark.circle")
                            .font(.subheadline).foregroundStyle(.secondary)
                            .padding(14).frame(maxWidth: .infinity, alignment: .leading).glassCard(cornerRadius: 18)
                    }
                    if ["seeding", "reviewing", "copilot", "locating"].contains(trip.aiStatus ?? "") {
                        HStack(alignment: .top, spacing: 10) {
                            ProgressView().padding(.top, 3)
                            Text(trip.aiStatus == "locating" ? "路线已导入，正在补充地图位置。现在可以先查看和编辑行程。" : (trip.aiReview?.isEmpty == false ? trip.aiReview! : "正在整理行程，完成后会自动更新。"))
                                .font(.subheadline).foregroundStyle(.secondary)
                        }
                        .padding(16).frame(maxWidth: .infinity, alignment: .leading).glassCard(cornerRadius: 18)
                    }
                            pollSection(trip)
                            TripQuickAddView(tripID: tripID, day: day, days: trip.dayCount,
                                             onExpand: { quickExpandSignal += 1 }, onAdded: applyQuickChanges)
                            if let notice = quickMoveNotice {
                                HStack {
                                    Text(notice).font(.caption).foregroundStyle(.secondary)
                                    Spacer(minLength: 4)
                                    if lastQuickMove != nil { Button("撤销移动") { undoQuickMove() }.disabled(quickMoving) }
                                }.font(.caption).padding(10).glassCard(cornerRadius: 12)
                            }
                            timeline(trip)
                            Button { newPoll = true } label: { Label("第 \(day) 天有拿不准的？发起投票", systemImage: "checklist") }
                                .font(.footnote).foregroundStyle(Palette.sky)
                    if let expenses, expenses.count > 0 { expenseCard(expenses) }
                    if let review = trip.aiReview, !review.isEmpty {
                        VStack(alignment: .leading, spacing: 8) {
                            Label("行程提示", systemImage: "info.circle").font(.headline)
                            MarkdownView(review)
                            if ["failed", "partial"].contains(trip.aiStatus ?? "") {
                                Button(retryingImport ? "正在重试…" : "继续导入失败的部分", systemImage: "arrow.clockwise") {
                                    Task {
                                        retryingImport = true
                                        defer { retryingImport = false }
                                        do {
                                            _ = try await API.shared.request("POST", "trips/\(tripID)/import/retry")
                                            await load()
                                        } catch { self.error = error.localizedDescription }
                                    }
                                }.buttonStyle(.glass).disabled(retryingImport)
                            }
                        }
                        .padding(16).glassCard(cornerRadius: 22)
                    }
                        }.padding(.bottom, 18)
                    }
                    .accessibilityIdentifier("tripTimeline")
                    .task(id: focusPollID) {
                        guard let id = focusPollID else { return }
                        await Task.yield()
                        proxy.scrollTo("poll-" + id, anchor: .top)
                    }
                    .onChange(of: selectedStop) { _, id in
                        guard let id else { return }
                        if reduceMotion { proxy.scrollTo(id, anchor: .top) }
                        else { withAnimation(.easeInOut(duration: 0.25)) { proxy.scrollTo(id, anchor: .top) } }
                        if let coordinate = trip.stops.first(where: { $0.id == id })?.coordinate {
                            camera = .region(MKCoordinateRegion(center: coordinate, span: MKCoordinateSpan(latitudeDelta: 0.025, longitudeDelta: 0.025)))
                        }
                    }
                    .refreshable { await load() }
                }
                }
                }
            } else if let error {
                EmptyState(symbol: "exclamationmark.triangle", title: "打不开这个行程", message: error)
            } else {
                ProgressView().padding(.top, 120)
            }
        }
        .screenBackground()
        .navigationTitle(trip?.title ?? "行程")
        .navigationBarTitleDisplayMode(.inline)
        .task(id: petWelcome) {
            guard !petWelcome.isEmpty else { return }
            do { try await Task.sleep(nanoseconds: 4_500_000_000) } catch { return }
            petWelcome = ""
        }
        .sheet(item: $viewingStop) { stop in
            PlaceDetailView(tripID: tripID, stop: stop) {
                Task { @MainActor in
                    try? await Task.sleep(for: .milliseconds(350))
                    editing = stop
                }
            }
        }
        .sheet(isPresented: $newPoll) { NewPollSheet(tripID: tripID, dayCount: trip?.dayCount ?? 1, onCreated: { polls.insert($0, at: 0) }, day: day) }
        .sheet(isPresented: $askingDate) { StartDatePrompt(tripID: tripID) { Task { await load() } }.presentationDetents([.height(300)]) }
        .sheet(isPresented: $showingLedger) { LedgerView(initialTrip: LedgerTrip(id: tripID, title: trip?.title ?? "行程")) }
        .toolbar(.hidden, for: .tabBar)
        .toolbar {
            ToolbarItemGroup(placement: .topBarTrailing) {
                NavigationLink { TripChatView(tripID: tripID) } label: { Image(systemName: "bubble.left.and.bubble.right") }
                    .accessibilityLabel("行程群聊")
                Menu {
                    Button("让 AI 改行程", systemImage: "wand.and.stars") { sheet = .copilot }
                    Button("添加地点", systemImage: "plus") { adding = true }
                    Button("调整当天顺序", systemImage: "arrow.up.arrow.down") { sheet = .reorder }
                    Button("旅行账本", systemImage: "book.closed") { showingLedger = true }
                    Button("记一笔共同账单", systemImage: "creditcard") { sheet = .expense }
                    Divider()
                    Button("成员与邀请", systemImage: "person.2") { sheet = .members }
                    Button("行程设置", systemImage: "gearshape") { sheet = .settings }
                    Divider()
                    Button(isOwner ? "删除行程" : "退出行程", systemImage: isOwner ? "trash" : "rectangle.portrait.and.arrow.right", role: .destructive) { confirmingRemoval = true }
                        .disabled(removing)
                } label: { Image(systemName: "ellipsis") }
                .disabled(trip == nil)
            }
        }
        .confirmationDialog(isOwner ? "删除这份行程？" : "退出这份行程？", isPresented: $confirmingRemoval, titleVisibility: .visible) {
            Button(isOwner ? "删除行程" : "退出行程", role: .destructive) {
                guard !removing else { return }
                removing = true
                Task {
                    defer { removing = false }
                    do {
                        _ = try await API.shared.request(isOwner ? "DELETE" : "POST", "trips/\(tripID)" + (isOwner ? "" : "/leave"))
                        dismiss()
                    } catch { self.error = error.localizedDescription }
                }
            }
        } message: {
            Text(isOwner ? "行程及共同账单会对所有成员删除，无法恢复。" : "退出不影响其他成员和已有共同账单。")
        }
        .sheet(isPresented: $adding) {
            if let trip { StopEditor(tripID: tripID, dayCount: trip.dayCount, defaultDay: day) { Task { await load() } } }
        }
        .sheet(item: $editing) { stop in
            StopEditor(tripID: tripID, dayCount: trip?.dayCount ?? 1, stop: stop) { Task { await load() } }
        }
        .sheet(item: $sheet) { which in
            if let trip {
                switch which {
                case .settings: TripSettingsSheet(trip: trip) { Task { await load() } }
                case .reorder: ReorderSheet(tripID: tripID, day: day, stops: trip.stops(on: day)) { Task { await load() } }
                case .members: MembersSheet(trip: trip, isOwner: isOwner) { Task { await load() } }
                case .copilot: CopilotSheet(tripID: tripID) { Task { await load() } }
                case .expense: ExpenseEditor(trip: trip, me: session.account?.username ?? "") { Task { await load() } }
                }
            }
        }
        .task { await load(); await poll() }
    }

    private func header(_ trip: TripDetail) -> some View {
        HStack(spacing: 8) {
            Text([trip.destination, "\(trip.dayCount) 天", trip.startDate].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: " · "))
                .lineLimit(1)
            if (trip.startDate ?? "").isEmpty {
                // 多数人不会去翻右上角的设置：没定日期时把入口放在眼前
                Button { sheet = .settings } label: { Label("设置出发日期", systemImage: "calendar.badge.plus") }
                    .foregroundStyle(Palette.sky)
            }
            Spacer(minLength: 4)
            Button { sheet = .members } label: {
                Label("\(trip.members?.count ?? 1) 人同行", systemImage: "person.2")
            }.accessibilityLabel("成员与邀请")
        }
        .font(.caption).foregroundStyle(.secondary)
        .frame(minHeight: 30)
    }

    /// 投票跟着天走：顶部一句话提示有几个等我选（点了跳到那天）；整趟行程的投票每天都看得到，当天的紧跟在当天安排上面。
    @ViewBuilder private func pollSection(_ trip: TripDetail) -> some View {
        let waiting = polls.filter(\.waitingForMe)
        let waitingDays = Set(waiting.compactMap(\.day)).sorted()
        if !waiting.isEmpty {
            Button { if let first = waitingDays.first { day = first } } label: {
                HStack(spacing: 8) {
                    Image(systemName: "checklist")
                    Text("有 \(waiting.count) 个投票等你选" + (waitingDays.isEmpty ? "" : "（第 " + waitingDays.map(String.init).joined(separator: "、") + " 天）"))
                    Spacer(minLength: 0)
                    if !waitingDays.isEmpty { Text("去投票").fontWeight(.semibold) }
                }
                .font(.subheadline).foregroundStyle(Palette.sky)
                .padding(14).frame(maxWidth: .infinity, alignment: .leading)
                .background(Palette.sky.opacity(0.1), in: .rect(cornerRadius: 16))
            }.buttonStyle(TravelPressStyle())
        }
        ForEach(polls.filter { $0.day == nil || $0.day == day }) { poll in
            PollCardView(tripID: tripID, poll: poll) { updated in
                if let updated, let index = polls.firstIndex(where: { $0.id == updated.id }) { polls[index] = updated }
                else { polls.removeAll { $0.id == poll.id } }
            }
            .id("poll-" + poll.id)
            .overlay(RoundedRectangle(cornerRadius: 20).stroke(poll.id == focusPollID ? Palette.sky : .clear, lineWidth: 2))
        }
    }

    private func dayOverview(_ trip: TripDetail) -> some View {
        HStack(spacing: 10) {
            VStack(alignment: .leading, spacing: 3) {
                Text(trip.dayTitles?[String(day)] ?? "当天安排").font(.subheadline.bold()).lineLimit(1)
                Text("\(trip.stops(on: day).count) 个地点")
                    .font(.caption2).foregroundStyle(.secondary)
            }
            Spacer(minLength: 0)
            Button { sheet = .copilot } label: { Image(systemName: "wand.and.stars").frame(width: 30, height: 30) }
                .buttonStyle(.glass).accessibilityLabel("AI 调整行程")
                .disabled(["seeding", "reviewing", "copilot"].contains(trip.aiStatus ?? ""))
            Button { adding = true } label: { Image(systemName: "plus").frame(width: 30, height: 30) }
                .buttonStyle(.glassProminent).tint(Palette.sky).accessibilityLabel("添加地点")
                .disabled(trip.aiStatus == "seeding")
        }
    }

    private func daySelector(_ trip: TripDetail) -> some View {
        ScrollView(.horizontal, showsIndicators: false) {
            GlassEffectContainer(spacing: 8) {
                HStack(spacing: 8) {
                    ForEach(1...trip.dayCount, id: \.self) { value in
                        Button {
                            day = value; selectedStop = nil; camera = .automatic
                        } label: {
                            HStack(spacing: 4) {
                                Text("Day \(value)").font(.subheadline.weight(.semibold))
                                // 这一天有投票等我选：标签上带个红点
                                if polls.contains(where: { $0.day == value && $0.waitingForMe }) { Circle().fill(.red).frame(width: 6, height: 6) }
                            }
                            .foregroundStyle(day == value ? .white : .primary)
                            .padding(.horizontal, 14).padding(.vertical, 8)
                        }
                        .accessibilityIdentifier("tripDay_\(value)")
                        .glassEffect(day == value ? .regular.tint(Palette.sky).interactive() : .regular.interactive(), in: .capsule)
                    }
                }
            }
            .padding(.vertical, 2)
        }
        .scrollClipDisabled()
    }

    @ViewBuilder private func map(_ trip: TripDetail) -> some View {
        let stops = trip.stops(on: day)
        let located = Array(stops.enumerated()).filter { $0.element.coordinate != nil }
        if !located.isEmpty {
            Map(position: $camera, selection: $selectedStop) {
                ForEach(located, id: \.element.id) { index, stop in
                    Marker(stop.name, monogram: Text("\(index + 1)"), coordinate: stop.coordinate!)
                        .tint(Palette.sky)
                        .tag(stop.id)
                }
                if stops.count > 1 {
                    MapPolyline(coordinates: stops.compactMap(\.coordinate)).stroke(Palette.sky.opacity(0.7), lineWidth: 3)
                }
            }
            .mapStyle(.standard(pointsOfInterest: .excludingAll))
            .accessibilityIdentifier("tripRouteMap")
            .overlay(alignment: .topTrailing) {
                Button { selectedStop = nil; camera = .automatic } label: { Label("全览", systemImage: "arrow.up.left.and.arrow.down.right").font(.caption).padding(8) }
                    .buttonStyle(.glass).padding(8)
            }
        } else {
            VStack(spacing: 8) {
                Image(systemName: "mappin.slash").font(.title2).foregroundStyle(Palette.sky)
                Text("这一天还没有定位的地点").font(.subheadline)
                Text("可以继续编辑下方行程，补充位置后自动显示").font(.caption).foregroundStyle(.secondary)
            }.frame(maxWidth: .infinity, maxHeight: .infinity).background(Palette.sky.opacity(0.07)).accessibilityIdentifier("tripRouteMapEmpty")
        }
    }

    private func timeline(_ trip: TripDetail) -> some View {
        let stops = trip.stops(on: day)
        return LazyVStack(alignment: .leading, spacing: 18) {
            if stops.isEmpty {
                EmptyState(symbol: "calendar.badge.plus", title: "这一天还没有安排", message: "添加一个地点，或者让 AI 帮你规划。")
            }
            ForEach(Array(stops.enumerated()), id: \.element.id) { index, stop in
                VStack(alignment: .leading, spacing: 4) {
                    HStack(spacing: 8) {
                        Button { selectedStop = stop.id; viewingStop = stop } label: {
                            TripStopThumbnail(tripID: tripID, stop: stop, index: index + 1).contentShape(.rect)
                        }.buttonStyle(TravelPressStyle()).accessibilityIdentifier("tripStop_\(stop.id)")
                            .accessibilityLabel("查看景点 \(stop.name)")
                        TripInlineField(tripID: tripID, stop: stop, field: .name,
                                        onSaved: { applyQuickChanges([$0]) }, onRefresh: { Task { await load() } })
                            .frame(maxWidth: .infinity, alignment: .leading)
                        Menu {
                            Menu("移至其他天", systemImage: "calendar") {
                                ForEach(1...trip.dayCount, id: \.self) { targetDay in
                                    Button("第 \(targetDay) 天") { moveQuickly(stop, to: targetDay) }.disabled(targetDay == stop.day || quickMoving)
                                }
                            }
                            Button("在地图上看", systemImage: "map") { selectedStop = stop.id }
                            if let url = stop.navigationURL { Button("导航", systemImage: "location.north") { openURL(url) } }
                            Button("调整当天顺序", systemImage: "arrow.up.arrow.down") { sheet = .reorder }
                        } label: { Image(systemName: "ellipsis").foregroundStyle(.secondary).frame(width: 32, height: 44) }
                    }
                    VStack(alignment: .leading, spacing: 2) {
                        HStack {
                            TripInlineField(tripID: tripID, stop: stop, field: .startTime, display: stop.compactTimeRange,
                                            onSaved: { applyQuickChanges([$0]) }, onRefresh: { Task { await load() } })
                                .frame(maxWidth: .infinity, alignment: .leading)
                            Button { editing = stop } label: { Image(systemName: "pencil").font(.system(size: 15)).foregroundStyle(.secondary).frame(width: 38, height: 34) }
                                .buttonStyle(TravelPressStyle()).accessibilityLabel("编辑\(stop.name)")
                        }
                        TripInlineField(tripID: tripID, stop: stop, field: .note,
                                        onSaved: { applyQuickChanges([$0]) }, onRefresh: { Task { await load() } })
                        if let price = stop.ticketPrice { Text("参考 ¥\(Int(price))").font(.caption2).foregroundStyle(.secondary) }
                        if stop.coordinate == nil { Text(trip.aiStatus == "locating" ? "位置补充中" : "位置待补充").font(.caption2).foregroundStyle(.secondary) }
                    }.padding(.horizontal, 10).padding(.bottom, 8)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(.quaternary.opacity(0.25), in: .rect(cornerRadius: 12)).padding(.leading, 66)
                }.id(stop.id)
            }
            GlassEffectContainer(spacing: 10) {
                HStack(spacing: 10) {
                    Button { adding = true } label: { Label("继续添加", systemImage: "plus").frame(maxWidth: .infinity) }
                        .buttonStyle(.glass)
                }
                .font(.subheadline.weight(.semibold))
            }
            .padding(.top, 4)
        }
    }

    private func expenseCard(_ summary: ExpenseSummary) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Label("账单", systemImage: "creditcard").font(.headline)
                Spacer()
                Text("¥" + Int(summary.total.rounded()).formatted()).font(.title3.bold()).monospacedDigit()
            }
            ForEach(summary.transfers ?? [], id: \.self) { transfer in
                Text("\(transfer.from) → \(transfer.to)  ¥\(Int(transfer.amount.rounded()))").font(.subheadline)
            }
            if let text = summary.text, !text.isEmpty {
                Button { UIPasteboard.general.string = text } label: { Label("复制账单", systemImage: "doc.on.doc") }
                    .buttonStyle(.glass).font(.footnote)
            }
        }
        .padding(16).glassCard(cornerRadius: 22)
    }

    /// Only the timer polls (`polling`), so only it may be answered with "unchanged"; a refresh after an action always reads the whole trip.
    private func load(polling: Bool = false) async {
        let version = quickWriteVersion
        let since = polling ? trip?.updatedAt : nil
        do {
            let data = try await API.shared.request("GET", "trips/\(tripID)", query: since.map { ["since": $0] } ?? [:])
            guard version == quickWriteVersion else { return }
            if since != nil, let pulse = try? API.shared.decode(TripPulse.self, data), pulse.unchanged == true {
                if let fresh = try? await API.shared.get("trips/\(tripID)/polls", as: [TripPoll].self), fresh != polls { polls = fresh }
                guard version == quickWriteVersion, trip?.updatedAt == since else { return }
                if trip?.members != pulse.members { trip?.members = pulse.members }
                if trip?.aiStatus != pulse.aiStatus { trip?.aiStatus = pulse.aiStatus }
                error = nil
                return
            }
            let detail = try API.shared.decode(TripDetail.self, data)
            if let fresh = try? await API.shared.get("trips/\(tripID)/polls", as: [TripPoll].self) { polls = fresh }
            guard version == quickWriteVersion else { return }
            let names = detail.members?.map(\.username) ?? []
            let added = TravelPetLogic.addedMembers(previous: petBaselineTrip == tripID ? petMemberBaseline : nil, current: names, username: session.account?.username ?? "")
            petMemberBaseline = names; petBaselineTrip = tripID
            if !added.isEmpty { petWelcome = added.prefix(2).joined(separator: "、") + (added.count > 2 ? "等搭子" : "") + " 加入啦，一起出发！" }
            trip = detail
            if let notification, !notificationConsumed {
                let target = notification.resolve(days: detail.dayCount, polls: polls.map { (id: $0.id, day: $0.day) }, currentDay: day)
                day = target.day; focusPollID = target.pollID
                notificationConsumed = true
            }
            // 没定出发日期的行程（导入的、早先建的）主动问一次；点「还没定」后不再问
            let asked = "tripDateAsked-\(tripID)"
            if notification == nil, (detail.startDate ?? "").isEmpty, !UserDefaults.standard.bool(forKey: asked) {
                UserDefaults.standard.set(true, forKey: asked)
                askingDate = true
            }
            if day > detail.dayCount { day = 1 }
            error = nil
            expenses = try? await API.shared.get("trips/\(tripID)/expenses/summary", as: ExpenseSummary.self)
        } catch is CancellationError {
        } catch { self.error = error.localizedDescription }
    }

    private func applyQuickChanges(_ stops: [TripDetail.Stop]) {
        quickWriteVersion += 1
        if var detail = trip {
            for stop in stops {
                if let index = detail.stops.firstIndex(where: { $0.id == stop.id }) { detail.stops[index] = stop }
                else { detail.stops.append(stop) }
            }
            trip = detail
        }
        Task { await load() }
    }

    private func moveQuickly(_ stop: TripDetail.Stop, to targetDay: Int) {
        guard !quickMoving else { return }
        quickMoving = true; quickMoveNotice = "正在移动…"
        Task {
            defer { quickMoving = false }
            do {
                let changed = try API.shared.decode(TripDetail.Stop.self, await API.shared.request("PATCH", "trips/\(tripID)/stops/\(stop.id)", body: TripQuickMove.body(from: stop, to: targetDay)))
                lastQuickMove = TripQuickMove(before: stop, after: changed)
                quickMoveNotice = "「\(changed.name)」已移到第 \(targetDay) 天"
                applyQuickChanges([changed]); Haptics.success()
            } catch { quickMoveNotice = error.localizedDescription }
        }
    }

    private func undoQuickMove() {
        guard !quickMoving, let move = lastQuickMove else { return }
        quickMoving = true
        Task {
            defer { quickMoving = false }
            do {
                let changed = try API.shared.decode(TripDetail.Stop.self, await API.shared.request("PATCH", "trips/\(tripID)/stops/\(move.after.id)", body: move.undoBody))
                lastQuickMove = nil; quickMoveNotice = "已撤销移动"
                applyQuickChanges([changed]); Haptics.success()
            } catch is TripStopConflict { quickMoveNotice = "同伴已调整日期，本次未撤销" }
            catch { quickMoveNotice = error.localizedDescription }
        }
    }

    /// Refresh collaborators' changes as well as ongoing AI extraction; local input has its own snapshot.
    private func poll() async {
        while !Task.isCancelled {
            do { try await Task.sleep(nanoseconds: 3_000_000_000) } catch { return }
            await load(polling: true)
        }
    }
}

/// Invitations to other people's trips, accepted or declined in place.
struct PendingInvites: View {
    let onChange: () -> Void
    struct Invite: Decodable, Identifiable { var tripId: String; var title: String?; var inviter: String?; var id: String { tripId } }
    @State private var invites: [Invite] = []

    var body: some View {
        ForEach(invites) { invite in
            VStack(alignment: .leading, spacing: 10) {
                Label("\(invite.inviter ?? "有人")邀请你一起编辑「\(invite.title ?? "行程")」", systemImage: "envelope.open")
                    .font(.subheadline.weight(.medium))
                GlassEffectContainer {
                    HStack {
                        Button("接受") { respond(invite, true) }.buttonStyle(.glassProminent).tint(Palette.sky)
                        Button("拒绝") { respond(invite, false) }.buttonStyle(.glass)
                    }
                }
            }
            .padding(16).frame(maxWidth: .infinity, alignment: .leading).glassCard(cornerRadius: 22)
        }
        .task { await load() }
    }

    private func load() async {
        if let data = try? await API.shared.request("GET", "trips/invites/pending") {
            if let list = try? API.shared.decode([Invite].self, data) { invites = list }
            else if let wrapped = try? API.shared.decode([String: [Invite]].self, data) { invites = wrapped.values.first ?? [] }
        }
    }

    private func respond(_ invite: Invite, _ accept: Bool) {
        Task {
            _ = try? await API.shared.request("POST", "trips/\(invite.tripId)/invites/respond", body: ["accept": accept])
            invites.removeAll { $0.id == invite.id }
            onChange()
        }
    }
}
