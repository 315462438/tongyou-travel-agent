import SwiftUI

struct FootprintEditor: View {
    struct Cities: Decodable { var cities: [FootprintCity]; var notice: String }
    struct Trip: Decodable, Identifiable { var id: String; var title: String; var destination: String? }
    @Environment(\.dismiss) private var dismiss
    @State private var visit: FootprintVisit
    @State private var query = ""
    @State private var candidates: [FootprintCity] = []
    @State private var trips: [Trip] = []
    @State private var manual = false
    @State private var busy = false
    @State private var error: String?
    @State private var notice: String?
    let saved: () -> Void
    init(initial: FootprintVisit, saved: @escaping () -> Void) { _visit = State(initialValue: initial); _query = State(initialValue: initial.city); self.saved = saved }
    private static let day: DateFormatter = { let f = DateFormatter(); f.calendar = Calendar(identifier: .gregorian); f.locale = Locale(identifier: "en_US_POSIX"); f.dateFormat = "yyyy-MM-dd"; return f }()
    private let countries = Locale.Region.isoRegions.filter { $0.identifier.count == 2 }.map { $0.identifier }.sorted()
    var body: some View {
        NavigationStack {
            Form {
                Section("选择实际去过的城市") {
                    Picker("参考行程（选填）", selection: Binding(get: { visit.tripId ?? "" }, set: { id in visit.tripId = id.isEmpty ? nil : id; if let t = trips.first(where: { $0.id == id }) { query = t.destination ?? "" } })) {
                        Text("独立记录").tag(""); ForEach(trips) { Text($0.title).tag($0.id) }
                    }
                    TextField("搜索城市，例如武汉或 Paris", text: $query)
                    Button("查找城市") { search() }.disabled(busy || query.trimmingCharacters(in: .whitespaces).count < 2)
                    ForEach(candidates) { city in Button { visit.choose(city); candidates = []; manual = false } label: { VStack(alignment: .leading) { Text(city.city); Text("\(city.region) · \(city.country)").font(.caption).foregroundStyle(.secondary) } } }
                    Toggle("找不到？手动填写", isOn: $manual)
                    if manual {
                        Picker("国家 / 地区", selection: $visit.countryCode) { ForEach(countries, id: \.self) { Text(Locale(identifier: "zh_CN").localizedString(forRegionCode: $0) ?? $0).tag($0) } }
                            .onChange(of: visit.countryCode) { _, value in visit.country = Locale(identifier: "zh_CN").localizedString(forRegionCode: value) ?? value; visit.manual() }
                        TextField("省 / 州 / 行政区", text: $visit.region).onChange(of: visit.region) { _, _ in visit.manual() }
                        TextField("城市", text: $visit.city).onChange(of: visit.city) { _, _ in visit.manual() }
                    }
                    if !visit.city.isEmpty { Text("已选：\(visit.city) · \(visit.region) · \(visit.country)").font(.subheadline) }
                }
                Section("到访记录") {
                    if visit.visitedOn.isEmpty { Button("选择到访日期") { visit.visitedOn = Self.day.string(from: Date()) } }
                    else { DatePicker("实际到访日期", selection: Binding(get: { Self.day.date(from: visit.visitedOn) ?? Date() }, set: { visit.visitedOn = Self.day.string(from: $0) }), in: ...Date(), displayedComponents: .date) }
                    TextField("留下一个小记忆（选填）", text: $visit.note, axis: .vertical).lineLimit(2...5)
                }
                if let notice { Text(notice).font(.footnote).foregroundStyle(.secondary) }
                if let error { Text(error).foregroundStyle(.red) }
            }.disabled(busy).navigationTitle(visit.version == nil ? "记录足迹" : "编辑足迹").navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("取消") { dismiss() }.disabled(busy) }
                ToolbarItem(placement: .confirmationAction) { Button("确认去过") { save() }.disabled(busy || !visit.valid) }
            }.interactiveDismissDisabled(busy)
            .task { do { trips = try await API.shared.get("trips", as: [Trip].self) } catch { notice = "参考行程暂时无法加载，仍可独立记录" } }
        }
    }
    private func search() { busy = true; error = nil; Task { defer { busy = false }; do { let reply = try await API.shared.get("footprints/cities", query: ["q":query], as: Cities.self); candidates = reply.cities; notice = reply.notice } catch { self.error = error.localizedDescription } } }
    private func save() { busy = true; error = nil; Task { defer { busy = false }; do { _ = try await API.shared.request("PUT", "footprints/\(visit.id)", body: visit.body); saved(); dismiss() } catch { self.error = error.localizedDescription } } }
}
