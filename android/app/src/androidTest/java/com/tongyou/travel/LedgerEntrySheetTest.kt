package com.tongyou.travel

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.By
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.Until
import com.tongyou.travel.data.*
import com.tongyou.travel.ui.LedgerDetailScreen
import com.tongyou.travel.ui.TongyouTheme
import kotlinx.serialization.json.*
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import java.io.File
import java.time.LocalDate

class LedgerEntrySheetTest {
    @get:Rule val compose = createComposeRule()
    private val api = BookFixture()

    private fun openBook() {
        compose.setContent {
            TongyouTheme { Box(Modifier.safeDrawingPadding()) { LedgerDetailScreen(api, "book") {} } }
        }
        compose.waitUntil(5000) { compose.onAllNodesWithText("记一笔").fetchSemanticsNodes().isNotEmpty() }
    }

    @Test fun quickAddWithLastCategoryAndDecimalKeyboard() {
        openBook()
        compose.onNodeWithText("记一笔").performClick()
        compose.onNodeWithText("保存").assertIsNotEnabled()
        compose.onNodeWithText("备注").assertDoesNotExist()
        compose.onNodeWithText("分类").assertIsDisplayed()
        compose.onNodeWithText("日期").assertIsDisplayed()
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        UiDevice.getInstance(instrumentation).takeScreenshot(File(instrumentation.targetContext.getExternalFilesDir(null), "ledger-entry.png"))
        compose.onNodeWithText("分类").performClick()
        compose.onNodeWithText("其他").performScrollTo().performClick()
        compose.onNodeWithText("金额").performClick().performTextInput("18.50")
        compose.onNodeWithText("保存").assertIsDisplayed().performClick()
        compose.waitUntil(5000) { api.submitted != null }
        val body = api.submitted!!
        assertEquals("18.50", body["amount"].string())
        assertEquals("MYR", body["currency"].string())
        assertEquals("其他", body["category"].string())
        assertEquals(LocalDate.now().toString(), body["spent_at"].string())
        assertEquals("", body["title"].string())
        assertEquals("", body["note"].string())
        assertTrue(body["id"].string().isNotEmpty())
    }

    @Test fun editDateAndKeepDetailsWhenCollapsed() {
        openBook()
        compose.onNode(hasScrollToIndexAction()).performScrollToNode(hasText("晚餐"))
        compose.onNodeWithText("晚餐").performClick()
        compose.onNodeWithText("花在什么上").assertTextContains("晚餐")
        compose.onNodeWithText("备注").performScrollTo().assertTextContains("两人")
        compose.onNodeWithText("收起说明和备注").performScrollTo().performClick()
        compose.onNodeWithText("日期").performScrollTo().performClick()
        compose.waitForIdle()
        val device = UiDevice.getInstance(InstrumentationRegistry.getInstrumentation())
        val chooseDay = device.wait(Until.findObject(By.text("12")), 5000)
        requireNotNull(chooseDay) { "系统日历中应能选择 12 日" }.click()
        device.findObject(By.res("android", "button1")).click()
        compose.onNodeWithText("2026-12-12").assertIsDisplayed()
        compose.onNodeWithText("保存").performClick()
        compose.waitUntil(5000) { api.submitted != null }
        val body = api.submitted!!
        assertEquals("2026-12-12", body["spent_at"].string())
        assertEquals("晚餐", body["title"].string())
        assertEquals("两人", body["note"].string())
        assertEquals(4, body["version"].int())
    }

    @Test fun expenseListPrecedesEntryToolsUntilExpanded() {
        openBook()
        val tools = compose.onNodeWithText("一句话或截图记账")
        tools.assertIsDisplayed()
        compose.onNodeWithText("支出明细").assertIsDisplayed()
        val add = compose.onNodeWithText("记一笔").getUnclippedBoundsInRoot()
        val list = compose.onNode(hasScrollToIndexAction()).getUnclippedBoundsInRoot()
        assertTrue(list.bottom <= add.top)
        compose.onNodeWithText("选择截图导入").assertDoesNotExist()
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        UiDevice.getInstance(instrumentation).takeScreenshot(File(instrumentation.targetContext.getExternalFilesDir(null), "ledger-overview.png"))
        tools.performClick()
        compose.onNodeWithText("选择截图导入").performScrollTo().assertIsDisplayed()
        compose.onNode(hasSetTextAction()).performScrollTo().performTextInput("早餐 15 元")
        tools.performScrollTo().performClick()
        compose.onNode(hasSetTextAction()).assertDoesNotExist()
        tools.performClick()
        compose.onNode(hasSetTextAction()).assertTextContains("早餐 15 元")
        compose.onNodeWithContentDescription("识别").performScrollTo().performClick()
        compose.waitUntil(5000) { compose.onAllNodesWithText("名称").fetchSemanticsNodes().isNotEmpty() }
        compose.onNodeWithText("名称").performTextReplacement("两人早餐")
        tools.performScrollTo().performClick()
        tools.performClick()
        compose.onNodeWithText("名称").assertTextContains("两人早餐")
    }
}

private class BookFixture : TravelService {
    @Volatile var submitted: JsonObject? = null
    override suspend fun upload(bytes: ByteArray, mime: String): String = error("Unexpected upload")
    override suspend fun request(method: String, path: String, body: JsonObject?, query: List<Pair<String, String>>,
                                 authenticated: Boolean): JsonElement = when ("$method $path") {
        "GET ledger/book" -> jsonBody("title" to "马来西亚", "role" to "owner", "target_currency" to "MYR", "count" to 1,
            "entries" to JsonArray(listOf(jsonBody("id" to "entry", "title" to "晚餐", "note" to "两人",
                "amount_minor" to 1250, "category" to "餐饮", "currency" to "MYR", "spent_at" to "2026-12-10", "version" to 4))))
        "GET ledger/book/conversion" -> jsonBody("total_minor" to 1250)
        "POST ledger/book/ai-draft" -> jsonBody("drafts" to JsonArray(listOf(jsonBody(
            "id" to "draft", "title" to "早餐", "category" to "餐饮", "currency" to "MYR",
            "amount" to "15", "spent_at" to "2026-12-03"))))
        "POST ledger/book/entries", "PATCH ledger/book/entries/entry" -> jsonBody().also { submitted = body }
        else -> error("Unexpected request $method $path")
    }
}
