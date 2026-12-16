import SwiftUI
import PhotosUI

/// Only sends a selected image to the private draft endpoint; never the public uploads API.
struct ScreenshotImportButton: View {
    let path: String
    var disabled = false
    var onBusy: (Bool) -> Void = { _ in }
    let onResult: (Data) throws -> Void
    @State private var selection: PhotosPickerItem?
    @State private var bytes: Data?
    @State private var busy = false
    @State private var error: String?
    @State private var work: Task<Void, Never>?

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            PhotosPicker(selection: $selection, matching: .images) { Label(bytes == nil ? "选择截图导入" : "重新选择截图", systemImage: "photo.badge.plus") }
                .buttonStyle(.glass).disabled(busy || disabled)
            Text("车票、酒店订单或小票 · 确认后才保存内容").font(.caption).foregroundStyle(.secondary)
            if bytes != nil {
                HStack {
                    Button(busy ? "正在识别…" : "识别这张截图") { recognize() }.buttonStyle(.glassProminent).disabled(busy || disabled)
                    if busy { Button("取消") { work?.cancel() } }
                }
            }
            if let error { Text(error).font(.caption).foregroundStyle(.red) }
        }
        .onChange(of: selection) { _, value in
            bytes = nil; error = nil
            work?.cancel()
            work = Task {
                do {
                    guard let data = try await value?.loadTransferable(type: Data.self), !Task.isCancelled else { return }
                    guard data.count <= 10 * 1024 * 1024 else { throw TripQuickError("请选择不超过 10 MB 的图片") }
                    // Photo library may provide HEIC; convert locally for the vision service.
                    guard let image = UIImage(data: data), let png = image.pngData(), png.count <= 10 * 1024 * 1024 else { throw TripQuickError("图片太大或无法读取，请使用较小的截图") }
                    bytes = png
                } catch { self.error = error.localizedDescription }
            }
        }
        .onDisappear { work?.cancel() }
    }
    private func recognize() {
        guard let bytes, !busy else { return }
        busy = true; error = nil; onBusy(true)
        work = Task {
            defer { busy = false; onBusy(false) }
            do {
                let data = try await API.shared.request("POST", "\(path)/screenshot-draft", body: ["image": bytes.base64EncodedString()], timeout: 95)
                try Task.checkCancellation()
                onBusy(false)
                try onResult(data)
            } catch is CancellationError { error = "已停止识别，可以重试" }
            catch { self.error = error.localizedDescription }
        }
    }
}
