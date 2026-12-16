package com.tongyou.travel

import com.tongyou.travel.ui.albumDate
import java.time.LocalDate
import org.junit.Assert.assertEquals
import org.junit.Test

class AlbumDateTest {
    @Test fun handlesMissingAndCrossYear() {
        val day = LocalDate.of(2026, 12, 31)
        fun at(offset: Long) = albumDate("2026-12-31", 3, day.plusDays(offset))
        assertEquals("日期待定", albumDate("", 1).dates)
        assertEquals("规划中", albumDate("2026-02-31", 1).status)
        assertEquals("还有 1 天出发", at(-1).status)
        assertEquals("12.31 – 2027.01.02", at(0).dates)
        assertEquals("旅行中 · 第 3 天", at(2).status)
        assertEquals("已结束", at(3).status)
    }
}
