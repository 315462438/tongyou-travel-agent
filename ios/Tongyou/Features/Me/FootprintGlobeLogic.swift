import Foundation

struct FootprintPlace: Identifiable {
    let id: String
    let visits: [FootprintVisit]
    var latest: FootprintVisit { visits[0] }
    var coordinate: (latitude: Double, longitude: Double)? {
        for visit in visits {
            if let lat = visit.latitude, let lon = visit.longitude,
               lat.isFinite, lon.isFinite, (-90...90).contains(lat), (-180...180).contains(lon) { return (lat, lon) }
        }
        return nil
    }
}

/// Explicitly labelled local preview. No dates, versions, trip links or persistence.
enum FootprintPreview {
    static var visits: [FootprintVisit] {
        // GeoNames / Open-Meteo city results, checked 2026-11-14; WGS84.
        let cities: [(String, String, Double, Double)] = [
            ("合肥", "安徽", 31.86389, 117.28083),
            ("武汉", "湖北", 30.58333, 114.26667),
            ("长沙", "湖南", 28.19874, 112.97087),
            ("北京", "北京市", 39.9075, 116.39723)
        ]
        return cities.enumerated().map { index, city in
            var visit = FootprintVisit()
            visit.id = "preview-\(index)"; visit.cityKey = visit.id
            visit.city = city.0; visit.region = city.1
            visit.latitude = city.2; visit.longitude = city.3
            return visit
        }
    }
}

/// Geography, grouping and navigation remain independent of the renderer.
enum FootprintGlobeLogic {
    struct Point { let x: Double; let y: Double; let z: Double }
    struct Pose: Equatable {
        var latitude: Double = 22
        var longitude: Double = 108
        var distance: Double = 3.5
    }
    static func point(latitude: Double, longitude: Double, radius: Double = 1) -> Point {
        let lat = latitude * .pi / 180, lon = longitude * .pi / 180
        return Point(x: radius * cos(lat) * sin(lon), y: radius * sin(lat), z: radius * cos(lat) * cos(lon))
    }
    static func longitude(_ value: Double) -> Double {
        guard value.isFinite else { return 108 }
        let wrapped = (value + 180).truncatingRemainder(dividingBy: 360)
        return (wrapped < 0 ? wrapped + 360 : wrapped) - 180
    }
    static func bounded(_ pose: Pose) -> Pose {
        Pose(latitude: pose.latitude.isFinite ? min(85, max(-85, pose.latitude)) : 22,
             longitude: longitude(pose.longitude),
             distance: pose.distance.isFinite ? min(5.2, max(2.15, pose.distance)) : 3.5)
    }
    static func key(_ visit: FootprintVisit) -> String {
        // Server city keys distinguish same-named cities in different regions/countries.
        if let key = visit.cityKey, !key.isEmpty { return key }
        if let id = visit.geonameId { return "geonames:\(id)" }
        return [visit.countryCode, visit.region, visit.city].map { $0.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() }.joined(separator: "|")
    }
    static func places(_ visits: [FootprintVisit]) -> [FootprintPlace] {
        Dictionary(grouping: visits, by: key).map { id, visits in
            FootprintPlace(id: id, visits: visits.sorted { $0.visitedOn == $1.visitedOn ? $0.id < $1.id : $0.visitedOn > $1.visitedOn })
        }.sorted { $0.latest.visitedOn == $1.latest.visitedOn ? $0.id < $1.id : $0.latest.visitedOn > $1.latest.visitedOn }
    }
    static func selection(_ id: String?, in places: [FootprintPlace]) -> String? {
        id.flatMap { id in places.first(where: { $0.id == id })?.id }
    }
}
