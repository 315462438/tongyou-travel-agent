package com.tongyou.travel.ui

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.ui.platform.LocalUriHandler
import com.tongyou.travel.data.*
import kotlinx.coroutines.*
import kotlinx.serialization.json.*
import java.time.LocalDate
import java.util.Locale
import java.util.UUID

fun validFootprint(city: String, region: String, date: String, today: LocalDate = LocalDate.now()): Boolean =
    city.isNotBlank() && region.isNotBlank() && runCatching { !LocalDate.parse(date).isAfter(today) }.getOrDefault(false)

@Composable fun FootprintsScreen(api: TravelService, back: () -> Unit, openTrip: (String) -> Unit) {
    var result by remember { mutableStateOf<JsonObject?>(null) }
    var edit by remember { mutableStateOf<JsonObject?>(null) }
    var removing by remember { mutableStateOf<JsonObject?>(null) }
    var query by remember { mutableStateOf("") }
    var candidates by remember { mutableStateOf<List<JsonObject>>(emptyList()) }
    var trips by remember { mutableStateOf<List<JsonObject>>(emptyList()) }
    var message by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    var manual by remember { mutableStateOf(false) }
    var reload by remember { mutableIntStateOf(0) }
    val scope = rememberCoroutineScope(); val uri = LocalUriHandler.current
    val countries = remember { Locale.getISOCountries().map { it to Locale("",it).getDisplayCountry(Locale.SIMPLIFIED_CHINESE) }.sortedBy { it.second } }
    LaunchedEffect(reload) {
        try { result = api.request("GET","footprints").obj(); message = null }
        catch (e: CancellationException) { throw e } catch (e: Exception) { message = e.message }
    }
    LaunchedEffect(Unit) { try { trips = api.request("GET","trips").array().map { it.obj() } } catch (e: CancellationException) { throw e } catch (_: Exception) {} }
    fun change(key: String, value: String, city: Boolean = false) {
        edit = edit?.let { JsonObject(it + (key to JsonPrimitive(value)) + if (city) mapOf("geoname_id" to JsonNull,"latitude" to JsonNull,"longitude" to JsonNull) else emptyMap()) }
    }
    fun act(block: suspend () -> Unit) { if (busy) return; busy = true; message = null; scope.launch { try { block() } catch (e: CancellationException) { throw e } catch (e: Exception) { message = e.message } finally { busy = false } } }
    SubPage("旅行足迹", { if (edit != null) edit = null else back() }) {
        message?.let { item { Text(it, color = MaterialTheme.colorScheme.error); TextButton({ reload++ }, enabled = !busy) { Text("刷新记录") } } }
        val current = edit
        if (current == null) {
            item { GlassCard(Modifier.fillMaxWidth()) {
                Text("${result?.get("city_count").int()} 座城市 · ${result?.get("country_count").int()} 个国家 / 地区", style = MaterialTheme.typography.titleLarge)
                Text("${result?.get("visit_count").int()} 次到访 · 默认仅自己可见", style = MaterialTheme.typography.bodyMedium)
                Text("只记录真正去过的地方，规划中的行程不会自动计入。", style = MaterialTheme.typography.bodySmall)
                Button({ edit = jsonBody("id" to UUID.randomUUID().toString(),"city" to "","country_code" to "CN","country" to "中国","region" to "","visited_on" to "","note" to ""); query=""; candidates=emptyList();manual=false }) { Text("记录一次到访") }
            } }
            val visits = result?.get("visits").array().map { it.obj() }
            if (result != null && visits.isEmpty()) item { Text("你的故事，从一座城市开始。第一条足迹可以是家乡，也可以是最近一次旅行。") }
            items(visits, key = { it["id"].string() }) { v -> GlassCard(Modifier.fillMaxWidth()) {
                Text(v["visited_on"].string(),style=MaterialTheme.typography.bodySmall)
                Text(v["city"].string(),style=MaterialTheme.typography.titleLarge)
                Text("${v["region"].string()} · ${v["country"].string()}",style=MaterialTheme.typography.bodyMedium)
                if (v["note"].string().isNotBlank()) Text(v["note"].string())
                val lat=(v["latitude"] as? JsonPrimitive)?.doubleOrNull; val lon=(v["longitude"] as? JsonPrimitive)?.doubleOrNull
                if(lat!=null&&lon!=null) TextButton({ uri.openUri("https://www.google.com/maps/search/?api=1&query=$lat,$lon") }) { Text("在地图中查看") }
                else Text("未定位，已计入足迹",style=MaterialTheme.typography.bodySmall)
                v["trip_id"].string().takeIf { it.isNotBlank() }?.let { id -> TextButton({ openTrip(id) }) { Text(v["trip_title"].string().ifBlank { "关联行程" }) } }
                Row(horizontalArrangement=Arrangement.spacedBy(12.dp)) { TextButton({ edit=v;query=v["city"].string();candidates=emptyList();manual=false }) { Text("编辑") }; TextButton({ removing=v },enabled=!busy) { Text("删除") } }
            } }
        } else {
            item {
                Text("确认实际去过的城市和日期",style=MaterialTheme.typography.titleMedium)
                var pickTrip by remember { mutableStateOf(false) }
                Box { OutlinedButton({ pickTrip=true },enabled=!busy) { Text("参考行程（选填）") }; DropdownMenu(pickTrip,{pickTrip=false}) {
                    DropdownMenuItem({Text("独立记录")},{edit=JsonObject(current+("trip_id" to JsonNull));pickTrip=false})
                    trips.forEach { trip -> DropdownMenuItem({Text(trip["title"].string())},{ change("trip_id",trip["id"].string());query=trip["destination"].string();pickTrip=false }) }
                } }
                OutlinedTextField(query,{query=it.take(80)},label={Text("搜索城市，例如武汉或 Paris")},modifier=Modifier.fillMaxWidth(),enabled=!busy)
                Button({act { val r=api.request("GET","footprints/cities",query=listOf("q" to query.trim())).obj();candidates=r["cities"].array().map {it.obj()};message=r["notice"].string() }},enabled=!busy&&query.trim().length>=2){Text("查找城市")}
            }
            items(candidates) { city -> OutlinedButton({edit=JsonObject(current+city);candidates=emptyList();manual=false},enabled=!busy) { Text("${city["city"].string()} · ${city["region"].string()} · ${city["country"].string()}") } }
            item {
                TextButton({manual=!manual},enabled=!busy){Text("找不到？手动填写城市")}
                if(manual) {
                    var chooseCountry by remember {mutableStateOf(false)}
                    Box { OutlinedButton({chooseCountry=true},enabled=!busy){Text(current["country"].string().ifBlank {"国家 / 地区"})};DropdownMenu(chooseCountry,{chooseCountry=false}) {countries.forEach {(code,name)->DropdownMenuItem({Text(name)},{change("country_code",code,true);change("country",name,true);chooseCountry=false})}} }
                    OutlinedTextField(current["region"].string(),{change("region",it.take(100),true)},label={Text("省 / 州 / 行政区")},enabled=!busy,modifier=Modifier.fillMaxWidth())
                    OutlinedTextField(current["city"].string(),{change("city",it.take(100),true)},label={Text("城市")},enabled=!busy,modifier=Modifier.fillMaxWidth())
                }
                if(current["city"].string().isNotBlank()) Text("已选：${current["city"].string()} · ${current["region"].string()} · ${current["country"].string()}")
                OutlinedTextField(current["visited_on"].string(),{change("visited_on",it.take(10))},label={Text("实际到访日期 YYYY-MM-DD")},enabled=!busy,modifier=Modifier.fillMaxWidth())
                OutlinedTextField(current["note"].string(),{change("note",it.take(500))},label={Text("留下一个小记忆（选填）")},enabled=!busy,modifier=Modifier.fillMaxWidth())
                Row(horizontalArrangement=Arrangement.spacedBy(12.dp)) {
                    OutlinedButton({edit=null},enabled=!busy){Text("取消")}
                    Button({act {api.request("PUT","footprints/${current["id"].string()}",current);edit=null;reload++}},enabled=!busy&&validFootprint(current["city"].string(),current["region"].string(),current["visited_on"].string())){Text("确认去过")}
                }
            }
        }
    }
    removing?.let {v -> AlertDialog(onDismissRequest={removing=null},title={Text("删除这次到访记录？")},text={Text("${v["visited_on"].string()} · ${v["city"].string()}")},confirmButton={TextButton({removing=null;act{api.request("DELETE","footprints/${v["id"].string()}",query=listOf("version" to v["version"].string()));reload++}}){Text("删除")}},dismissButton={TextButton({removing=null}){Text("取消")}}) }
}
