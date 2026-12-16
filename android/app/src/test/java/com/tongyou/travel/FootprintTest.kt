package com.tongyou.travel
import com.tongyou.travel.ui.validFootprint
import org.junit.Assert.*
import org.junit.Test
import java.time.LocalDate
class FootprintTest {
    @Test fun confirmedVisitRequiresCityRegionAndPastDate() {
        val today=LocalDate.of(2026,10,2)
        assertTrue(validFootprint("武汉","湖北","2026-10-02",today))
        assertFalse(validFootprint("武汉","湖北","2026-10-03",today))
        assertFalse(validFootprint("武汉"," ","2026-10-02",today))
        assertFalse(validFootprint(" ","湖北","2026-10-02",today))
    }
    @Test fun incompleteAndInvalidCalendarDateRemainUnconfirmed() {
        val today=LocalDate.of(2026,10,2)
        for(date in listOf("","10-02","2026-02-29","2026-13-01","2026-1-01")) assertFalse(validFootprint("武汉","湖北",date,today))
        assertTrue(validFootprint("武汉","湖北","2024-02-29",today))
    }
}
