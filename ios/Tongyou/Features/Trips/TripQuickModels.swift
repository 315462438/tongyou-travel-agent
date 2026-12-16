import Foundation
import Observation

enum TripQuickField: String, CaseIterable {
    case name, startTime = "start_time", note
    var label: String { switch self { case .name: "地点名称"; case .startTime: "开始时间"; case .note: "备注" } }
    var limit: Int { switch self { case .name: 128; case .startTime: 5; case .note: 4000 } }
    func value(in stop: TripDetail.Stop) -> String {
        switch self { case .name: stop.name; case .startTime: stop.startTime ?? ""; case .note: stop.note ?? "" }
    }
    func normalized(_ text: String) throws -> String {
        var value = text.trimmingCharacters(in: .whitespacesAndNewlines)
        if self == .startTime {
            value = value.replacingOccurrences(of: "：", with: ":")
            if value.range(of: "^[0-9]{3,4}$", options: .regularExpression) != nil {
                value = String(format: "%02d", Int(value.dropLast(2))!) + ":" + value.suffix(2)
            }
            if !value.isEmpty && value.range(of: "^(?:[01][0-9]|2[0-3]):[0-5][0-9]$", options: .regularExpression) == nil {
                throw TripQuickError("时间可填 0930 或 09:30")
            }
        }
        if self == .name && value.isEmpty { throw TripQuickError("请填写地点名称") }
        if value.count > limit { throw TripQuickError("\(label)不能超过 \(limit) 个字") }
        return value
    }
    func body(value: String, before: TripDetail.Stop) -> [String: Any] {
        var expected = [rawValue: self.value(in: before)]
        if self == .name { expected["location"] = before.location ?? "" }
        return [rawValue: value, "expected": expected]
    }
    func undoBody(before: TripDetail.Stop, after: TripDetail.Stop) -> [String: Any] {
        var body = self.body(value: value(in: before), before: after)
        if self == .name { body["location"] = before.location ?? "" }
        return body
    }
}

struct TripQuickError: LocalizedError {
    var message: String
    init(_ message: String) { self.message = message }
    var errorDescription: String? { message }
}

struct TripStopConflict: Decodable, LocalizedError {
    var message: String
    var current: TripDetail.Stop
    var errorDescription: String? { message }
    static func parse(_ data: Data) -> Self? {
        struct Envelope: Decodable { var detail: TripStopConflict }
        let decoder = JSONDecoder(); decoder.keyDecodingStrategy = .convertFromSnakeCase
        return try? decoder.decode(Envelope.self, from: data).detail
    }
}

struct TripQuickMove {
    var before: TripDetail.Stop
    var after: TripDetail.Stop
    static func body(from stop: TripDetail.Stop, to day: Int) -> [String: Any] {
        ["day": day, "expected": ["day": stop.day]]
    }
    var undoBody: [String: Any] { Self.body(from: after, to: before.day) }
}

/// The edit snapshot is independent from polling. An operation only changes its own fields.
@MainActor @Observable final class TripInlineEditModel {
    let field: TripQuickField
    var text = ""
    var editing = false
    var busy = false
    var error: String?
    var conflict: TripDetail.Stop?
    var status: String?
    private var baseline: TripDetail.Stop?
    private(set) var undo: TripQuickMove?
    typealias Persist = ([String: Any]) async throws -> TripDetail.Stop

    init(field: TripQuickField) { self.field = field }
    func begin(_ stop: TripDetail.Stop) {
        guard !busy else { return }
        baseline = stop; text = field.value(in: stop); editing = true; error = nil; conflict = nil; status = nil
    }
    func cancel() { guard !busy else { return }; editing = false; error = nil; conflict = nil }
    func useLatest() { baseline = conflict; cancel(); undo = nil }

    @discardableResult func save(using persist: Persist, useConflict: Bool = false) async -> TripDetail.Stop? {
        guard editing, !busy, let before = useConflict ? conflict : baseline else { return nil }
        let value: String
        do { value = try field.normalized(text) } catch { self.error = error.localizedDescription; return nil }
        guard value != field.value(in: before) else { cancel(); return nil }
        busy = true; error = nil
        defer { busy = false }
        do {
            let after = try await persist(field.body(value: value, before: before))
            undo = TripQuickMove(before: before, after: after)
            editing = false; conflict = nil; status = "已保存"
            return after
        } catch let issue as TripStopConflict {
            conflict = issue.current; self.error = issue.message
        } catch { self.error = error.localizedDescription }
        return nil
    }

    @discardableResult func revert(using persist: Persist) async -> TripDetail.Stop? {
        guard !busy, let undo else { return nil }
        busy = true; error = nil
        defer { busy = false }
        do {
            let after = try await persist(field.undoBody(before: undo.before, after: undo.after))
            self.undo = nil; status = "已撤销"
            return after
        } catch is TripStopConflict { error = "同伴已修改这项内容，本次未撤销"; status = nil }
        catch { self.error = error.localizedDescription; status = nil }
        return nil
    }
}

struct TripQuickDraftItem: Decodable, Identifiable {
    var id = UUID()
    var name: String
    var day: Int?
    var startTime: String
    var note: String
    enum CodingKeys: String, CodingKey { case name, day, startTime, note }
    func body(days: Int) throws -> [String: Any] {
        guard let day, (1...max(days,1)).contains(day) else { throw TripQuickError("请为每项选择行程内的日期") }
        return ["name": try TripQuickField.name.normalized(name), "day": day,
                "start_time": try TripQuickField.startTime.normalized(startTime), "note": try TripQuickField.note.normalized(note)]
    }
}

struct TripQuickDraft: Decodable {
    var id: String
    var items: [TripQuickDraftItem]
    var notice: String
}

struct TripQuickApplied: Decodable { var stops: [TripDetail.Stop] }

@MainActor @Observable final class TripQuickDraftModel {
    var text = ""
    var draft: TripQuickDraft?
    var busy = false
    var error: String?
    var status: String?

    func generate(day: Int, using operation: (String, Int) async throws -> TripQuickDraft) async {
        guard !busy else { return }
        let prompt = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !prompt.isEmpty, prompt.count <= 2000 else { error = "请填写想添加的安排，最多 2000 个字"; return }
        busy = true; error = nil; status = nil
        defer { busy = false }
        do { draft = try await operation(prompt, day) }
        catch { self.error = error.localizedDescription }
    }

    @discardableResult func apply(days: Int, using operation: (String, [[String: Any]]) async throws -> [TripDetail.Stop]) async -> [TripDetail.Stop]? {
        guard !busy, let draft else { return nil }
        busy = true; error = nil
        defer { busy = false }
        do {
            guard (1...15).contains(draft.items.count) else { throw TripQuickError("请保留 1–15 项安排") }
            let items = try draft.items.map { try $0.body(days: days) }
            let stops = try await operation(draft.id, items)
            self.draft = nil; text = ""; status = "已加入 \(stops.count) 项安排"
            return stops
        } catch { self.error = error.localizedDescription }
        return nil
    }
}
