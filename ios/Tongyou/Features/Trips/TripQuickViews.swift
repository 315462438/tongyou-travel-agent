import SwiftUI

struct TripInlineField: View {
    let tripID: String
    let stop: TripDetail.Stop
    let field: TripQuickField
    var display: String? = nil
    let onSaved: (TripDetail.Stop) -> Void
    let onRefresh: () -> Void
    @State private var model: TripInlineEditModel
    @FocusState private var focused: Bool

    init(tripID: String, stop: TripDetail.Stop, field: TripQuickField, display: String? = nil,
         onSaved: @escaping (TripDetail.Stop) -> Void, onRefresh: @escaping () -> Void) {
        self.tripID = tripID; self.stop = stop; self.field = field; self.display = display
        self.onSaved = onSaved; self.onRefresh = onRefresh
        _model = State(initialValue: TripInlineEditModel(field: field))
    }

    private var shown: String {
        let value = display ?? field.value(in: stop)
        return value.isEmpty ? (field == .note ? "＋ 添加备注" : "＋ 设置时间") : value
    }
    var body: some View {
        VStack(alignment: .leading, spacing: 5) {
            if model.editing {
                TextField(field == .startTime ? "0930 或 09:30" : field.label, text: $model.text, axis: field == .note ? .vertical : .horizontal)
                    .font(.system(size: field == .name ? 16 : 14, weight: field == .name ? .semibold : .regular))
                    .lineLimit(field == .note ? 2...6 : 1...1)
                    .keyboardType(field == .startTime ? .numberPad : .default)
                    .textInputAutocapitalization(.never)
                    .padding(8).background(.background, in: .rect(cornerRadius: 8))
                    .overlay(RoundedRectangle(cornerRadius: 8).stroke(Palette.sky.opacity(0.65)))
                    .focused($focused).disabled(model.busy)
                    .submitLabel(.done)
                    .onSubmit { focused = false; save() }
                    .onAppear { focused = true }
                    .onChange(of: model.text) { _, value in
                        if value.count > field.limit { model.text = String(value.prefix(field.limit)) }
                        model.error = nil
                    }
                    .accessibilityIdentifier("quick-input-\(stop.id)-\(field.rawValue)")
                HStack(spacing: 12) {
                    Text(model.busy ? "正在保存…" : "离开自动保存").font(.caption2).foregroundStyle(.secondary)
                    Spacer(minLength: 0)
                    Button("取消") { model.cancel(); focused = false }.disabled(model.busy)
                    Button("完成") { focused = false; save() }.disabled(model.busy)
                }.font(.caption).buttonStyle(.plain).foregroundStyle(Palette.sky)
            } else {
                Button { model.begin(stop) } label: {
                    HStack(alignment: .firstTextBaseline, spacing: 6) {
                        Text(shown).multilineTextAlignment(.leading)
                            .font(.system(size: field == .name ? 16 : 13, weight: field == .note ? .regular : .semibold))
                            .foregroundStyle(field == .note ? .secondary : .primary)
                        Image(systemName: "pencil").font(.system(size: 10)).foregroundStyle(.tertiary)
                    }.frame(minHeight: 30, alignment: .leading).contentShape(.rect)
                }.buttonStyle(.plain).disabled(model.busy)
                    .accessibilityLabel("修改\(field.label) \(stop.name)")
                    .accessibilityIdentifier("quick-edit-\(stop.id)-\(field.rawValue)")
            }
            if let error = model.error {
                VStack(alignment: .leading, spacing: 6) {
                    Text(error).foregroundStyle(.red).font(.caption)
                    if let conflict = model.conflict, model.editing {
                        Text("当前内容：\(field.value(in: conflict).isEmpty ? "空" : field.value(in: conflict))").font(.caption).foregroundStyle(.secondary)
                        HStack {
                            Button("采用最新内容") { model.useLatest(); focused = false; onRefresh() }
                            Button("保存我的内容") { save(useConflict: true) }
                        }
                    } else { Button("重试") { if model.editing { save() } else { revert() } } }
                }.font(.caption).buttonStyle(.plain).foregroundStyle(Palette.sky).disabled(model.busy)
            }
            if !model.editing, let status = model.status {
                HStack {
                    Text(model.busy ? "正在保存…" : status).foregroundStyle(.secondary)
                    if model.undo != nil { Button("撤销") { revert() }.foregroundStyle(Palette.sky).disabled(model.busy) }
                }.font(.caption).buttonStyle(.plain)
            }
        }
        .onChange(of: focused) { wasFocused, isFocused in
            if wasFocused && !isFocused && model.error == nil && model.conflict == nil { save() }
        }
    }
    private func persist(_ body: [String: Any]) async throws -> TripDetail.Stop {
        try API.shared.decode(TripDetail.Stop.self, await API.shared.request("PATCH", "trips/\(tripID)/stops/\(stop.id)", body: body))
    }
    private func save(useConflict: Bool = false) {
        Task { if let changed = await model.save(using: persist, useConflict: useConflict) { Haptics.success(); onSaved(changed) } }
    }
    private func revert() {
        Task { if let changed = await model.revert(using: persist) { Haptics.success(); onSaved(changed) } }
    }
}

struct TripQuickAddView: View {
    let tripID: String
    let day: Int
    let days: Int
    let onExpand: () -> Void
    let onAdded: ([TripDetail.Stop]) -> Void
    @State private var expanded = false
    @State private var model = TripQuickDraftModel()
    @FocusState private var promptFocused: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Button {
                expanded.toggle()
                if expanded { onExpand() }
            } label: {
                HStack {
                    Label("快速添加 · 一句话或截图", systemImage: "sparkles").font(.subheadline.weight(.semibold))
                    Spacer(minLength: 8)
                    Image(systemName: expanded ? "chevron.up" : "chevron.down").font(.caption)
                }.foregroundStyle(.primary).frame(minHeight: 30).contentShape(.rect)
            }.buttonStyle(.plain).disabled(model.busy).accessibilityIdentifier("tripQuickAdd")
            if expanded {
                if let draft = model.draft {
                    Text(model.text).font(.caption).foregroundStyle(.secondary)
                    if !draft.notice.isEmpty { Text(draft.notice).font(.caption).foregroundStyle(.secondary) }
                    ForEach(draft.items) { item in
                        TripQuickDraftRow(item: Binding(get: {
                            model.draft?.items.first { $0.id == item.id } ?? item
                        }, set: { value in
                            if let index = model.draft?.items.firstIndex(where: { $0.id == item.id }) { model.draft?.items[index] = value; model.error = nil }
                        }), days: days) { model.draft?.items.removeAll { $0.id == item.id } }
                            .disabled(model.busy)
                    }
                    HStack {
                        Button("返回修改原话") { model.draft = nil; model.error = nil }.buttonStyle(.glass)
                        Spacer(minLength: 4)
                        Button(model.busy ? "正在加入…" : "确认加入 \(draft.items.count) 项") { apply() }
                            .buttonStyle(.glassProminent).tint(Palette.sky).disabled(draft.items.isEmpty)
                            .accessibilityIdentifier("tripQuickConfirm")
                    }.font(.caption.weight(.semibold)).disabled(model.busy)
                } else {
                    ScreenshotImportButton(path: "trips/\(tripID)", disabled: model.busy, onBusy: { model.busy = $0 }) { data in
                        model.draft = try API.shared.decode(TripQuickDraft.self, data); model.text = "截图导入"; model.error = nil
                    }
                    TextField("例如：上午去黄鹤楼，中午户部巷吃饭，下午逛江滩", text: $model.text, axis: .vertical)
                        .lineLimit(2...5).font(.subheadline).focused($promptFocused)
                        .padding(10).background(.background, in: .rect(cornerRadius: 10))
                        .accessibilityIdentifier("tripQuickPrompt")
                        .onChange(of: model.text) { _, value in if value.count > 2000 { model.text = String(value.prefix(2000)) } }
                        .disabled(model.busy)
                    HStack(alignment: .center) {
                        Text(model.busy ? "正在整理地点与日期…" : "未指定日期默认第 \(day) 天\n先看草稿，再一起加入")
                            .font(.caption2).foregroundStyle(.secondary)
                        Spacer(minLength: 6)
                        Button(model.busy ? "整理中…" : "生成草稿") { generate() }
                            .font(.caption.weight(.semibold)).buttonStyle(.glassProminent).tint(Palette.sky)
                            .disabled(model.busy || model.text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                            .accessibilityIdentifier("tripQuickGenerate")
                    }
                }
            }
            if let error = model.error { Text(error).font(.caption).foregroundStyle(.red) }
            if let status = model.status { Text(status).font(.caption).foregroundStyle(.secondary) }
        }.padding(14).glassCard(cornerRadius: 18)
    }
    private func generate() {
        promptFocused = false
        Task {
            await model.generate(day: day) { text, day in
                try API.shared.decode(TripQuickDraft.self, await API.shared.request("POST", "trips/\(tripID)/quick-plan", body: ["text":text,"day":day], timeout: 90))
            }
        }
    }
    private func apply() {
        Task {
            if let stops = await model.apply(days: days, using: { id, items in
                try API.shared.decode(TripQuickApplied.self, await API.shared.request("POST", "trips/\(tripID)/quick-plan/\(id)/apply", body: ["items": items])).stops
            }) { Haptics.success(); onAdded(stops) }
        }
    }
}

private struct TripQuickDraftRow: View {
    @Binding var item: TripQuickDraftItem
    let days: Int
    let onRemove: () -> Void
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .top) {
                TextField("地点或活动", text: $item.name).font(.subheadline.weight(.semibold))
                    .accessibilityLabel("草稿地点")
                Button(action: onRemove) { Image(systemName: "xmark").frame(width: 30, height: 30) }
                    .foregroundStyle(.secondary).buttonStyle(.plain).accessibilityLabel("移除 \(item.name)")
            }
            HStack {
                Picker("日期", selection: Binding(get: { item.day ?? 0 }, set: { item.day = $0 == 0 ? nil : $0 })) {
                    Text("选择日期").tag(0)
                    ForEach(1...max(days,1), id: \.self) { Text("第 \($0) 天").tag($0) }
                }.pickerStyle(.menu).labelsHidden()
                TextField("时间待定", text: $item.startTime).keyboardType(.numbersAndPunctuation)
                    .font(.subheadline).frame(maxWidth: 110).accessibilityLabel("草稿时间")
            }
            TextField("备注（选填）", text: $item.note, axis: .vertical).lineLimit(1...4).font(.subheadline)
            Text("未填写的时间保持待定").font(.caption2).foregroundStyle(.secondary)
        }.padding(12).background(.quaternary.opacity(0.25), in: .rect(cornerRadius: 12))
    }
}
