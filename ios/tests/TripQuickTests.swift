import Foundation

@main struct TripQuickTests {
    @MainActor static func main() async throws {
        var checks = 0
        func check(_ condition: @autoclosure () -> Bool, _ message: String) {
            precondition(condition(), message); checks += 1
        }
        let decoder = JSONDecoder(); decoder.keyDecodingStrategy = .convertFromSnakeCase
        let original = try decoder.decode(TripDetail.Stop.self, from: Data(#"{"id":"s1","name":"黄鹤楼","day":1,"start_time":"09:00","note":"原备注","location":"114.3,30.5"}"#.utf8))
        for (input, expected) in [("930","09:30"),("0930","09:30"),("18：20","18:20"),("", "")] {
            let value = try TripQuickField.startTime.normalized(input)
            check(value == expected, "normalize time")
        }
        for input in ["24:00","09:99","下午","12345"] {
            do { _ = try TripQuickField.startTime.normalized(input); preconditionFailure("invalid time accepted") } catch { checks += 1 }
        }
        do { _ = try TripQuickField.name.normalized("  "); preconditionFailure("empty name accepted") } catch { checks += 1 }
        let nameBody = TripQuickField.name.body(value: "东湖", before: original)
        check((nameBody["expected"] as? [String:String]) == ["name":"黄鹤楼","location":"114.3,30.5"], "rename guards coordinates")
        var renamed = original; renamed.name = "东湖"; renamed.location = ""
        let undoBody = TripQuickField.name.undoBody(before: original, after: renamed)
        check(undoBody["location"] as? String == original.location, "undo restores original coordinates")
        check((undoBody["expected"] as? [String:String])?["location"] == "", "undo guards newer location")

        let model = TripInlineEditModel(field: .note)
        model.begin(original); model.text = "新的\n多行备注"
        var sent: [String:Any] = [:]
        var newer = original; newer.startTime = "11:00"; newer.note = model.text
        let saved = await model.save { body in sent = body; return newer }
        check(saved?.startTime == "11:00", "preserves concurrent other field")
        check((sent["expected"] as? [String:String]) == ["note":"原备注"], "only guard edited fields")
        check(!model.editing && model.status == "已保存", "success closes editor")
        check(model.undo != nil, "successful save can be undone")
        let reverted = await model.revert { body in
            check(body["note"] as? String == "原备注", "undo uses initial value")
            check((body["expected"] as? [String:String])?["note"] == "新的\n多行备注", "undo compares saved value")
            var stop = newer; stop.note = "原备注"; return stop
        }
        check(reverted?.startTime == "11:00" && model.undo == nil, "undo preserves other fields")
        model.begin(original); model.text = "本地输入"
        _ = await model.save { _ in throw TripQuickError("网络不可用") }
        check(model.editing && model.text == "本地输入", "failed save preserves input")
        var conflictStop = original; conflictStop.note = "同伴的输入"
        _ = await model.save { _ in throw TripStopConflict(message: "已被修改", current: conflictStop) }
        check(model.conflict?.note == "同伴的输入" && model.text == "本地输入", "same field conflict preserves both versions")
        _ = await model.save(using: { body in
            check((body["expected"] as? [String:String])?["note"] == "同伴的输入", "explicit conflict resolution uses fresh baseline")
            var stop = conflictStop; stop.note = "本地输入"; return stop
        }, useConflict: true)
        _ = await model.revert { _ in throw TripStopConflict(message: "已被修改", current: conflictStop) }
        check(model.error == "同伴已修改这项内容，本次未撤销", "undo cannot erase a subsequent edit")
        model.begin(original); model.text = "不要保存"; model.cancel()
        var called = false
        _ = await model.save { _ in called = true; return original }
        check(!called, "cancel never persists")

        let envelope = Data(#"{"detail":{"message":"这项安排已被修改","current":{"id":"s1","name":"东湖","day":2,"start_time":"12:00"}}}"#.utf8)
        check(TripStopConflict.parse(envelope)?.current.startTime == "12:00", "HTTP conflict decodes snake case")
        check(TripStopConflict.parse(Data(#"{"detail":"普通冲突"}"#.utf8)) == nil, "ordinary 409 keeps original API behavior")
        var moved = original; moved.day = 2
        let move = TripQuickMove(before: original, after: moved)
        check(move.undoBody["day"] as? Int == 1 && (move.undoBody["expected"] as? [String:Int])?["day"] == 2, "cross-day undo is guarded")

        let draftJSON = Data(#"{"id":"draft1","items":[{"name":"东湖","day":null,"start_time":"","note":"下午"},{"name":"江滩","day":2,"start_time":"14:00","note":""}],"notice":"请选择日期"}"#.utf8)
        let draft = try decoder.decode(TripQuickDraft.self, from: draftJSON)
        check(draft.items[0].id != draft.items[1].id, "draft rows have stable distinct identities")
        let add = TripQuickDraftModel(); add.text = "下午去东湖，再去江滩"
        await add.generate(day: 1) { text, day in check(day == 1 && text == add.text, "selected day accompanies prompt"); return draft }
        var applyCount = 0
        _ = await add.apply(days: 3) { _, _ in applyCount += 1; return [] }
        check(applyCount == 0 && add.draft?.id == "draft1", "unclear dates require selection")
        add.draft?.items[0].day = 1
        _ = await add.apply(days: 3) { _, _ in throw TripQuickError("响应丢失") }
        check(add.draft?.id == "draft1" && add.draft?.items.count == 2, "failed confirmation retains persistent id and editable items")
        let result = await add.apply(days: 3) { id, items in
            check(id == "draft1" && items.count == 2, "retry uses same draft id")
            check(items[0]["start_time"] as? String == "", "vague time stays empty")
            return [original, moved]
        }
        check(result?.count == 2 && add.draft == nil && add.text.isEmpty, "clear draft only after success")
        print("TripQuick: \(checks) checks passed")
    }
}
