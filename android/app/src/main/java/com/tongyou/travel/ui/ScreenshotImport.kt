package com.tongyou.travel.ui

import android.net.Uri
import android.util.Base64
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import com.tongyou.travel.data.*
import kotlinx.coroutines.*
import kotlinx.serialization.json.*

@Composable fun ScreenshotImport(api: TravelService, path: String, disabled: Boolean = false, onBusy: (Boolean) -> Unit = {}, onResult: (JsonObject) -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var selected by rememberSaveable(path) { mutableStateOf<Uri?>(null) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var job by remember { mutableStateOf<Job?>(null) }
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { selected = it; error = null }
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        OutlinedButton({ picker.launch("image/*") }, enabled = !busy && !disabled) { Text(if (selected == null) "选择截图导入" else "重新选择截图") }
        if (selected != null) Text("识别结果可修改，确认后才保存。", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        if (selected != null) Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Button({
                val uri = selected ?: return@Button
                busy = true; error = null; onBusy(true)
                job = scope.launch {
                    try {
                        val bytes = withContext(Dispatchers.IO) { context.contentResolver.openInputStream(uri)?.use { it.readBytesLimited() } ?: throw IllegalArgumentException("图片无法读取") }
                        val reply = api.request("POST", "$path/screenshot-draft", jsonBody("image" to Base64.encodeToString(bytes, Base64.NO_WRAP))).obj()
                        onBusy(false); onResult(reply)
                    } catch (e: CancellationException) { error = "已停止识别，可以重试"; throw e }
                    catch (e: Exception) { error = e.message ?: "识别失败，请重试" }
                    finally { busy = false; onBusy(false) }
                }
            }, enabled = !busy && !disabled) { Text(if (busy) "正在识别…" else "识别这张截图") }
            if (busy) TextButton({ job?.cancel() }) { Text("取消") }
        }
        error?.let { Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall) }
    }
}
private fun java.io.InputStream.readBytesLimited(): ByteArray {
    val output = java.io.ByteArrayOutputStream(); val buffer = ByteArray(8192)
    while (true) { val n = read(buffer); if (n < 0) break; require(output.size() + n <= 10 * 1024 * 1024) { "请选择不超过 10 MB 的图片" }; output.write(buffer, 0, n) }
    return output.toByteArray()
}

@Composable fun TripScreenshotImport(api: TravelService, tripId: String, days: Int, saved: () -> Unit) {
    var expanded by remember { mutableStateOf(false) }
    var draftId by remember { mutableStateOf("") }
    var items by remember { mutableStateOf<List<JsonObject>?>(null) }
    var busy by remember { mutableStateOf(false) }
    var message by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    GlassCard(Modifier.fillMaxWidth()) {
        TextButton({ expanded = !expanded }, enabled = !busy) { Text("截图导入车票 / 酒店安排 ${if (expanded) "⌃" else "⌄"}") }
        if (expanded) {
            val list = items
            if (list == null) ScreenshotImport(api, "trips/$tripId", busy, { busy = it }) { d -> draftId = d["id"].string(); items = d["items"].array().map { it.obj() }; message = d["notice"].string() }
            else {
                list.forEachIndexed { index, item ->
                    fun change(key: String, value: JsonElement) { items = list.toMutableList().also { it[index] = JsonObject(item + (key to value)) } }
                    OutlinedTextField(item["name"].string(), { change("name", JsonPrimitive(it.take(128))) }, label = { Text("地点或活动") }, enabled = !busy, modifier = Modifier.fillMaxWidth())
                    var choosing by remember { mutableStateOf(false) }
                    Box { OutlinedButton({ choosing = true }, enabled = !busy) { Text(item["day"].int().takeIf { it > 0 }?.let { "第 $it 天" } ?: "选择日期") }
                        DropdownMenu(choosing, { choosing = false }) { (1..days).forEach { day -> DropdownMenuItem({ Text("第 $day 天") }, { change("day", JsonPrimitive(day)); choosing = false }) } } }
                    OutlinedTextField(item["start_time"].string(), { change("start_time", JsonPrimitive(it.take(5))) }, label = { Text("时间 HH:mm（选填）") }, enabled = !busy)
                    OutlinedTextField(item["note"].string(), { change("note", JsonPrimitive(it.take(4000))) }, label = { Text("备注") }, enabled = !busy, modifier = Modifier.fillMaxWidth())
                    TextButton({ items = list.filterIndexed { i, _ -> i != index } }, enabled = !busy) { Text("移除这项") }
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedButton({ items = null; message = null }, enabled = !busy) { Text("返回") }
                    Button({ busy = true; scope.launch {
                        try { api.request("POST", "trips/$tripId/quick-plan/$draftId/apply", jsonBody("items" to JsonArray(list))); items = null; message = "已加入 ${list.size} 项安排"; saved() }
                        catch (e: CancellationException) { throw e } catch (e: Exception) { message = e.message }
                        finally { busy = false }
                    } }, enabled = !busy && list.isNotEmpty() && list.all { it["name"].string().isNotBlank() && it["day"].int() in 1..days && (it["start_time"].string().isBlank() || Regex("(?:[01]\\d|2[0-3]):[0-5]\\d").matches(it["start_time"].string())) }) { Text("确认加入 ${list.size} 项") }
                }
            }
            message?.let { Text(it, style = MaterialTheme.typography.bodySmall) }
        }
    }
}
