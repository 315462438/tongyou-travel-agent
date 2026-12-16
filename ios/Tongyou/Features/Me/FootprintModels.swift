import Foundation

struct FootprintCity: Decodable, Identifiable {
    var city: String; var countryCode: String; var country: String; var region: String
    var geonameId: Int?; var latitude: Double?; var longitude: Double?
    var id: String { geonameId.map(String.init) ?? "\(countryCode):\(region):\(city)" }
}
struct FootprintVisit: Decodable, Identifiable {
    var id = UUID().uuidString
    var cityKey: String?
    var city = ""; var countryCode = "CN"; var country = "中国"; var region = ""
    var geonameId: Int?; var latitude: Double?; var longitude: Double?
    var visitedOn = ""; var note = ""; var tripId: String?; var tripTitle: String?; var version: Int?
    var body: [String:Any] {
        var data: [String:Any] = ["city":city,"country_code":countryCode,"country":country,"region":region,"visited_on":visitedOn,"note":note]
        data["geoname_id"] = geonameId ?? (NSNull() as Any)
        data["latitude"] = latitude ?? (NSNull() as Any); data["longitude"] = longitude ?? (NSNull() as Any)
        data["trip_id"] = tripId ?? (NSNull() as Any); data["version"] = version ?? (NSNull() as Any)
        return data
    }
    mutating func choose(_ city: FootprintCity) {
        cityKey = nil
        self.city = city.city; countryCode = city.countryCode; country = city.country; region = city.region
        geonameId = city.geonameId; latitude = city.latitude; longitude = city.longitude
    }
    mutating func manual() { cityKey = nil; geonameId = nil; latitude = nil; longitude = nil }
    var valid: Bool { !city.trimmingCharacters(in: .whitespaces).isEmpty && !region.trimmingCharacters(in: .whitespaces).isEmpty && TravelImportRules.visitDate(visitedOn) }
}
struct FootprintList: Decodable { var visits: [FootprintVisit]; var cityCount: Int; var countryCount: Int; var visitCount: Int }
