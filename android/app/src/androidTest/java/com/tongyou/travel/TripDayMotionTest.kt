package com.tongyou.travel

import androidx.compose.runtime.*
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createComposeRule
import com.tongyou.travel.ui.TripDayTabs
import org.junit.Rule
import org.junit.Test

class TripDayMotionTest {
    @get:Rule val compose = createComposeRule()

    @Test fun daySelectionFollowsLatestTarget() {
        var day by mutableIntStateOf(1)
        compose.setContent { TripDayTabs(day, 12, "2026-12-31", setOf(2)) { day = it } }
        val second = compose.onNodeWithText("第 2 天 · 1/1")
        second.performClick().assertIsSelected()
        compose.runOnIdle { day = 12 }
        compose.onNodeWithText("第 12 天 · 1/11").assertIsSelected().assertIsDisplayed()
        compose.runOnIdle { day = 1 }
        compose.onNodeWithText("第 1 天 · 12/31").assertIsSelected().assertIsDisplayed()
    }
}
