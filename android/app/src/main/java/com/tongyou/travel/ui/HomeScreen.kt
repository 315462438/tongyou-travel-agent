package com.tongyou.travel.ui

import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import coil.compose.AsyncImage
import com.tongyou.travel.data.*
import kotlinx.coroutines.*
import kotlinx.serialization.json.*
import java.time.LocalDate

private val albumPhotos = listOf("1476514525535-07fb3b4ae5f1", "1507525428034-b723cf961d3e",
    "1469474968028-56623f02e42e", "1436491865332-7a61a109cc05")
private fun albumCity(trip: JsonObject) = trip["destination"].string().trim().split('、', ',', '，', '→', '/', ';', '；').first().trim().take(12)

@Composable private fun BoxScope.AlbumPhoto(index: Int, remote: String = "") {
    AsyncImage("file:///android_asset/travel-${albumPhotos[index % 4]}.webp", null, Modifier.matchParentSize(), contentScale = ContentScale.Crop)
    TravelApi.media(remote)?.let { AsyncImage(it, null, Modifier.matchParentSize(), contentScale = ContentScale.Crop) }
    Box(Modifier.matchParentSize().background(Brush.verticalGradient(listOf(Color.Transparent, Color.Black.copy(alpha = .76f)))))
}

@OptIn(ExperimentalLayoutApi::class)
@Composable fun HomeScreen(api: TravelService, account: JsonObject?, ask: (String) -> Unit,
                           go: (String, String?) -> Unit, external: (String) -> Unit) {
    var trips by remember { mutableStateOf<List<JsonObject>>(emptyList()) }
    var today by remember { mutableStateOf<JsonObject?>(null) }
    var cities by remember { mutableStateOf(listOf("杭州", "平潭岛", "武功山", "武汉")) }
    var covers by remember { mutableStateOf<JsonObject>(JsonObject(emptyMap())) }
    var recent by remember { mutableStateOf<JsonObject?>(null) }
    var album by remember { mutableStateOf<JsonObject>(JsonObject(emptyMap())) }
    var unread by remember { mutableIntStateOf(0) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }
    var refresh by remember { mutableIntStateOf(0) }
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    LaunchedEffect(refresh, lifecycle) {
        lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) {
            launch {
                try { trips = withContext(Dispatchers.IO) { api.request("GET", "trips").array().map { it.obj() } }; error = null }
                catch (e: CancellationException) { throw e } catch (e: Exception) { error = e.message }
                finally { loading = false }
            }
            launch { try { today = withContext(Dispatchers.IO) { api.request("GET", "trips/today", query = listOf("date" to LocalDate.now().toString())).obj()["trip"] as? JsonObject } } catch (e: CancellationException) { throw e } catch (_: Exception) {} }
            launch {
                try {
                    val names = withContext(Dispatchers.IO) { api.request("GET", "onboarding").obj()["trending"].array().map { it.string() }.filter(String::isNotBlank).take(4) }
                    if (names.isNotEmpty()) cities = names
                    covers = withContext(Dispatchers.IO) { api.request("GET", "onboarding/covers", query = cities.map { "destinations" to it }).obj()["covers"]?.obj() ?: covers }
                } catch (e: CancellationException) { throw e } catch (_: Exception) { }
            }
            launch {
                try {
                    recent = withContext(Dispatchers.IO) { api.request("GET", "chat/conversations").array().firstOrNull()?.obj() }
                } catch (e: CancellationException) { throw e } catch (_: Exception) { recent = null }
            }
            while (isActive) {
                try { unread = withContext(Dispatchers.IO) {
                    api.request("GET", "notifications/unread-count").obj()["unread"].int() + api.request("GET", "announcements/unread").obj()["unread"].int()
                } } catch (e: CancellationException) { throw e } catch (_: Exception) { }
                delay(30000)
            }
        }
    }
    val destinations = trips.take(4).map(::albumCity).filter(String::isNotBlank).distinct()
    LaunchedEffect(destinations) {
        if (destinations.isNotEmpty()) try {
            album = withContext(Dispatchers.IO) {
                api.request("GET", "onboarding/covers", query = destinations.map { "destinations" to it }).obj()["covers"]?.obj() ?: JsonObject(emptyMap())
            }
        } catch (e: CancellationException) { throw e } catch (_: Exception) { }
    }
    val inset = LocalBottomInset.current
    LazyColumn(contentPadding = PaddingValues(start = 20.dp, top = 20.dp, end = 20.dp, bottom = 24.dp + inset), verticalArrangement = Arrangement.spacedBy(26.dp)) {
        item {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Text("17同游", style = MaterialTheme.typography.titleLarge)
                Text(account?.get("display_name").string().ifBlank { "朋友" } + "，你好",
                    Modifier.weight(1f).padding(start = 12.dp), style = MaterialTheme.typography.bodyMedium,
                    maxLines = 1, overflow = TextOverflow.Ellipsis, color = MaterialTheme.colorScheme.onSurfaceVariant)
                IconButton(onClick = { go("notifications", null) }, modifier = Modifier.clip(RoundedCornerShape(22.dp)).background(MaterialTheme.colorScheme.surface.copy(alpha = .8f))) {
                    BadgedBox(badge = { if (unread > 0) Badge { Text(unread.coerceAtMost(99).toString()) } }) { Icon(Icons.Outlined.Notifications, "通知") }
                }
            }
        }
        today?.let { trip -> item {
            GlassCard(Modifier.fillMaxWidth()) {
                Text(when {
                    trip["day"].int() > 0 -> "今天 · 第 ${trip["day"].int()} / ${trip["days"].int().coerceAtLeast(trip["day"].int())} 天"
                    trip["starts_in"].int() == 1 -> "明天出发"
                    else -> "还有 ${trip["starts_in"].int()} 天出发"
                }, color = MaterialTheme.colorScheme.primary)
                if (trip["day"].int() > 0 && trip["stops"].array().isEmpty()) Text("今天还没有安排，打开行程加几个地点。", style = MaterialTheme.typography.bodySmall)
                Text(trip["day_title"].string().ifBlank { trip["title"].string() }, style = MaterialTheme.typography.titleLarge)
                trip["stops"].array().take(5).forEach { item ->
                    val stop = item.obj()
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(listOf(stop["start_time"].string(), stop["name"].string()).filter(String::isNotBlank).joinToString("  "), Modifier.weight(1f), maxLines = 1)
                        val nav = stop["nav"]?.obj()
                        val url = if (nav?.get("domestic").bool()) nav?.get("amap").string() else nav?.get("google").string().ifBlank { nav?.get("apple").string() }
                        if (url.isNotBlank()) TextButton(onClick = { external(url) }) { Text("导航") }
                    }
                }
                TextButton({ go("trips", trip["id"].string()) }) { Text("打开今天的行程 ↗") }
            }
        } }
        item {
            FlowRow(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Button({ go("createTrip", null) }, Modifier.heightIn(min = 48.dp)) { Text("新建旅行") }
                TextButton({ ask("帮我把这篇攻略整理成行程：") }, Modifier.heightIn(min = 48.dp)) { Text("导入攻略") }
            }
        }
        item {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Text("我的旅行", style = MaterialTheme.typography.titleLarge, modifier = Modifier.weight(1f))
                TextButton({ go("trips", null) }) { Text("全部行程 ↗", style = MaterialTheme.typography.bodyMedium) }
            }
            Spacer(Modifier.height(6.dp))
            if (loading) LinearProgressIndicator(Modifier.fillMaxWidth())
            error?.let { ErrorNotice(it) { refresh++ } }
            if (!loading && error == null && trips.isEmpty()) {
                Box(Modifier.fillMaxWidth().heightIn(min = 190.dp).clip(RoundedCornerShape(20.dp))
                    .clickable { ask("帮我规划一次轻松的周末旅行") }, contentAlignment = Alignment.BottomStart) {
                    AlbumPhoto(0)
                    Column(Modifier.padding(20.dp)) {
                        Text("第一本旅行册，等你翻开", color = Color.White, style = MaterialTheme.typography.titleMedium)
                        Text("一起想想去哪儿 ↗", color = Color.White, modifier = Modifier.padding(top = 8.dp))
                    }
                }
            }
            LazyRow(horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                itemsIndexed(trips.take(4), key = { _, it -> it["id"].string() }) { index, trip ->
                    val city = albumCity(trip)
                    val days = trip["days"].int().coerceAtLeast(1)
                    val info = albumDate(trip["start_date"].string(), days)
                    Box(Modifier.fillParentMaxWidth(if (trips.size == 1) 1f else .86f).clip(RoundedCornerShape(20.dp))
                        .background(Color.DarkGray).clickable { go("trips", trip["id"].string()) }) {
                        AlbumPhoto(index, album[city].string().ifBlank { covers[city].string() })
                        Column(Modifier.fillMaxWidth().heightIn(min = 216.dp).padding(16.dp), verticalArrangement = Arrangement.SpaceBetween) {
                            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                val status = if (trip["role"].string() == "owner") info.status else info.status + " · 一起规划"
                                Text(status, Modifier.background(Color.Black.copy(alpha = .58f), RoundedCornerShape(18.dp)).padding(horizontal = 10.dp, vertical = 5.dp),
                                    color = Color.White, style = MaterialTheme.typography.labelMedium)
                            }
                            Column(Modifier.padding(top = 26.dp), verticalArrangement = Arrangement.spacedBy(5.dp)) {
                                Text(trip["destination"].string().ifBlank { "目的地待定" }, color = Color.White, style = MaterialTheme.typography.bodySmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                Text(trip["title"].string(), color = Color.White, style = MaterialTheme.typography.titleLarge, maxLines = 2, overflow = TextOverflow.Ellipsis)
                                Text("${info.dates}  ·  $days 天", color = Color.White, style = MaterialTheme.typography.bodySmall)
                            }
                        }
                    }
                }
            }
            recent?.takeIf { it["id"].string().isNotBlank() }?.let { row ->
                Row(Modifier.fillMaxWidth().clickable { go("resumeChat", row["id"].string()) }.heightIn(min = 50.dp),
                    verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Icon(Icons.Outlined.ChatBubbleOutline, null, tint = MaterialTheme.colorScheme.primary)
                    Text("继续规划", style = MaterialTheme.typography.titleSmall)
                    Text(row["title"].string(), Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Icon(Icons.Outlined.ChevronRight, null)
                }
            }
        }
        item {
            Text("下一站灵感", style = MaterialTheme.typography.titleLarge)
            Spacer(Modifier.height(14.dp))
            LazyRow(horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                itemsIndexed(cities.distinct()) { index, city ->
                    Box(Modifier.size(200.dp, 140.dp).clip(RoundedCornerShape(22.dp)).background(BrandBlue.copy(alpha = .7f))
                        .clickable { ask("我想去$city，帮我规划一次旅行") }, contentAlignment = Alignment.BottomStart) {
                        AlbumPhoto(index + 2, covers[city].string())
                        Text(city, Modifier.padding(18.dp), color = Color.White, style = MaterialTheme.typography.titleLarge)
                    }
                }
            }
        }
    }
}
