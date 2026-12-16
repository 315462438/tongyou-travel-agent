import Foundation

enum AlbumDate {
    static func day(_ date: Date, zone: TimeZone = .current) -> String {
        let components = calendar(zone).dateComponents([.year, .month, .day], from: date)
        return String(format: "%04d-%02d-%02d", components.year!, components.month!, components.day!)
    }

    private static func calendar(_ zone: TimeZone) -> Calendar {
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = zone
        return cal
    }

    static func caption(_ start: String?, days: Int, now: Date = Date(), zone: TimeZone = .current) -> (status: String, dates: String) {
        let cal = calendar(zone)
        let parts = start?.split(separator: "-").compactMap { Int($0) } ?? []
        guard parts.count == 3, let first = cal.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2])),
              day(first, zone: zone) == start,
              let end = cal.date(byAdding: .day, value: max(1, days) - 1, to: first) else {
            return ("规划中", "日期待定")
        }
        let delta = cal.dateComponents([.day], from: first, to: cal.startOfDay(for: now)).day ?? 0
        let status = delta < 0 ? "还有 \(-delta) 天出发" : delta < days ? "旅行中 · 第 \(delta + 1) 天" : "已结束"
        func label(_ date: Date) -> String {
            let skip = cal.isDate(date, equalTo: now, toGranularity: .year) ? 5 : 0
            return day(date, zone: zone).dropFirst(skip).replacingOccurrences(of: "-", with: ".")
        }
        return (status, days <= 1 ? label(first) : label(first) + " – " + label(end))
    }
}
