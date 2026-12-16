import Foundation
@main struct FootprintTests {
    static func main() throws {
        var count = 0
        func check(_ value: @autoclosure () -> Bool) { precondition(value()); count += 1 }
        check(TravelImportRules.fullDate("2024-02-29"))
        for invalid in ["", "10-02", "2026-02-29", "2026-13-01", "2026-1-01"] { check(!TravelImportRules.fullDate(invalid)) }
        check(!TravelImportRules.visitDate("2026-10-03", today: "2026-10-02"))
        check(TravelImportRules.visitDate("2026-10-02", today: "2026-10-02"))
        let decoder = JSONDecoder(); decoder.keyDecodingStrategy = .convertFromSnakeCase
        let city = try decoder.decode(FootprintCity.self, from: Data(#"{"city":"Paris","country_code":"US","country":"美国","region":"Texas","geoname_id":123,"latitude":33.66,"longitude":-95.55}"#.utf8))
        var visit = FootprintVisit(); visit.choose(city); visit.visitedOn = "2026-10-02"
        check(visit.countryCode == "US" && visit.region == "Texas" && visit.geonameId == 123)
        check(visit.body["trip_id"] is NSNull)
        check(visit.body["geoname_id"] as? Int == 123)
        check(visit.body["visited_on"] as? String == "2026-10-02")
        let id = visit.id; visit.note = "到访记忆"; check(visit.id == id)
        visit.manual(); check(visit.latitude == nil && visit.longitude == nil && visit.geonameId == nil)
        check(visit.body["latitude"] is NSNull)
        visit.version = 2; check(visit.body["version"] as? Int == 2)
        print("Footprints: \(count) checks passed")
    }
}
