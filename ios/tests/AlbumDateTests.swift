import Foundation

@main struct AlbumDateTests {
    static func main() {
        let zone = TimeZone(secondsFromGMT: 8 * 3600)!
        let day = ISO8601DateFormatter().date(from: "2026-12-30T16:10:00Z")!
        func at(_ offset: Int) -> (status: String, dates: String) {
            AlbumDate.caption("2026-12-31", days: 3, now: day.addingTimeInterval(Double(offset * 86400)), zone: zone)
        }
        precondition(AlbumDate.day(day, zone: zone) == "2026-12-31")
        precondition(at(-1).status == "还有 1 天出发")
        precondition(at(0).dates == "12.31 – 2027.01.02")
        precondition(at(2).status == "旅行中 · 第 3 天")
        precondition(at(3).status == "已结束")
        precondition(AlbumDate.caption(nil, days: 1).dates == "日期待定")
        precondition(AlbumDate.caption("2026-02-31", days: 1).status == "规划中")
        print("7 album checks passed")
    }
}
