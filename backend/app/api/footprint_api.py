"""Private confirmed city visits, independent from planned trips."""
import unicodedata
import hashlib
from datetime import date
from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field, field_validator, model_validator
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from app.api.deps import get_current_user
from app.api.ledger_api import _accessible_trips, _validate_trip
from app.db.models import TravelFootprint, TravelUser
from app.db.session import get_db
from app.tools.geocode import _global_request

router = APIRouter(prefix="/api/footprints", tags=["footprints"])


class City(BaseModel):
    city: str = Field(min_length=1, max_length=100)
    country_code: str = Field(pattern=r"^[A-Z]{2}$")
    country: str = Field(min_length=1, max_length=100)
    region: str = Field(min_length=1, max_length=100)
    geoname_id: int | None = Field(default=None, gt=0)
    latitude: float | None = Field(default=None, ge=-90, le=90, allow_inf_nan=False)
    longitude: float | None = Field(default=None, ge=-180, le=180, allow_inf_nan=False)

    @field_validator("city", "country", "region")
    @classmethod
    def clean(cls, value):
        value = unicodedata.normalize("NFKC", value).strip()
        if not value:
            raise ValueError("请填写城市、国家和省州/行政区")
        return value

    @model_validator(mode="after")
    def coordinates(self):
        if (self.latitude is None) != (self.longitude is None):
            raise ValueError("经纬度必须同时存在")
        return self

    def key(self):
        if self.geoname_id:
            return f"geonames:{self.geoname_id}"
        return "manual:" + hashlib.sha256(f"{self.country_code}:{self.region.casefold()}:{self.city.casefold()}".encode()).hexdigest()


class Visit(City):
    visited_on: date
    note: str = Field(default="", max_length=500)
    trip_id: str | None = Field(default=None, max_length=32)
    version: int | None = Field(default=None, ge=1)

    @field_validator("visited_on")
    @classmethod
    def past(cls, value):
        if value > date.today():
            raise ValueError("足迹只记录已到访日期")
        return value


def values(body):
    return dict(city_key=body.key(), city=body.city, country_code=body.country_code, country=body.country,
        region=body.region, latitude=body.latitude, longitude=body.longitude, visited_on=body.visited_on.isoformat(),
        note=body.note.strip(), trip_id=body.trip_id)


def present(row, trips):
    result = {key: getattr(row, key) for key in ("id", "city_key", "city", "country_code", "country", "region", "latitude", "longitude", "visited_on", "note", "version")}
    result["geoname_id"] = int(row.city_key.split(":")[1]) if row.city_key.startswith("geonames:") else None
    result["trip_id"] = row.trip_id if row.trip_id in trips else None
    result["trip_title"] = trips.get(row.trip_id, {}).get("title")
    result["coordinate_system"] = "WGS84"
    return result


@router.get("/cities")
def cities(q: str = Query(min_length=2, max_length=80), user: TravelUser = Depends(get_current_user)):
    rows = _global_request("city", {"name": q.strip(), "count": 10, "language": "zh"})
    output = []
    for r in rows:
        try:
            city = City(city=r["name"], country_code=r["country_code"], country=r.get("country") or r["country_code"],
                region=r.get("admin1") or r.get("admin2") or r["name"], geoname_id=r["id"], latitude=r["latitude"], longitude=r["longitude"])
            output.append(city.model_dump())
        except (KeyError, ValueError):
            continue
    return {"cities": output, "source": "GeoNames / Open-Meteo", "notice": "没找到时可手动填写国家、省州和城市；暂不显示地图位置。" if not output else "请选择正确的国家和行政区"}


@router.get("")
def list_visits(db: Session = Depends(get_db), user: TravelUser = Depends(get_current_user)):
    trips = _accessible_trips(db, user)
    rows = db.scalars(select(TravelFootprint).where(TravelFootprint.user_id == user.id).order_by(TravelFootprint.visited_on.desc(), TravelFootprint.id)).all()
    return {"visits": [present(r, trips) for r in rows], "city_count": len({r.city_key for r in rows}),
        "country_count": len({r.country_code for r in rows}), "visit_count": len(rows)}


@router.put("/{visit_id}")
def save_visit(visit_id: UUID, body: Visit, db: Session = Depends(get_db), user: TravelUser = Depends(get_current_user)):
    row = db.scalar(select(TravelFootprint).where(TravelFootprint.id == visit_id.hex).with_for_update())
    incoming = values(body)
    if row:
        if row.user_id != user.id:
            raise HTTPException(404, "足迹不存在")
        if all(getattr(row, k) == v for k, v in incoming.items()):
            return present(row, _accessible_trips(db, user))
        if body.version != row.version:
            raise HTTPException(409, "足迹已被修改，请重新打开后编辑，当前输入尚未保存")
    elif body.version is not None:
        raise HTTPException(404, "足迹已删除，请刷新")
    _validate_trip(db, body.trip_id, user)
    duplicate = db.scalar(select(TravelFootprint).where(TravelFootprint.user_id == user.id,
        TravelFootprint.city_key == body.key(), TravelFootprint.visited_on == body.visited_on.isoformat()))
    if duplicate and duplicate.id != visit_id.hex:
        raise HTTPException(409, "这座城市在这一天已有足迹，请编辑原记录")
    if row:
        for k, v in incoming.items():
            setattr(row, k, v)
        row.version += 1
    else:
        row = TravelFootprint(id=visit_id.hex, user_id=user.id, **incoming)
        db.add(row)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "这条足迹已存在或行程已变化，请刷新查看") from None
    return present(row, _accessible_trips(db, user))


@router.delete("/{visit_id}")
def delete_visit(visit_id: UUID, version: int = Query(ge=1), db: Session = Depends(get_db), user: TravelUser = Depends(get_current_user)):
    row = db.scalar(select(TravelFootprint).where(TravelFootprint.id == visit_id.hex, TravelFootprint.user_id == user.id).with_for_update())
    if not row:
        raise HTTPException(404, "足迹不存在")
    if row.version != version:
        raise HTTPException(409, "足迹已被修改，请刷新后再删除")
    db.delete(row); db.commit()
    return {"ok": True}
