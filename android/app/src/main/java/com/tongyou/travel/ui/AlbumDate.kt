package com.tongyou.travel.ui

import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.time.temporal.ChronoUnit

internal data class AlbumDate(val status: String, val dates: String)

internal fun albumDate(start: String, days: Int, today: LocalDate = LocalDate.now()): AlbumDate {
    val first = runCatching { LocalDate.parse(start) }.getOrNull() ?: return AlbumDate("规划中", "日期待定")
    val offset = ChronoUnit.DAYS.between(first, today)
    val status = when {
        offset < 0 -> "还有 ${-offset} 天出发"
        offset < days -> "旅行中 · 第 ${offset + 1} 天"
        else -> "已结束"
    }
    fun label(date: LocalDate) = date.format(DateTimeFormatter.ofPattern(if (today.year == date.year) "MM.dd" else "yyyy.MM.dd"))
    val range = if (days <= 1) label(first) else label(first) + " – " + label(first.plusDays(days - 1L))
    return AlbumDate(status, range)
}
