"""轮询减负（2026-12-30）：消息接口不带来源摘要；行程没变只回在线状态。"""

import json

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.api import chat_api, trip_api
from app.api.deps import get_current_user
from app.db.models import Base, TravelConversation, TravelMessage, TravelTrip, TravelTripMember, TravelTripStop, TravelUser
from app.db.session import get_db


@pytest.fixture
def env():
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(engine)
    maker = sessionmaker(engine)
    with maker() as db:
        db.add(TravelUser(id="u1", username="alice", password_hash="x"))
        db.add(TravelTrip(id="t1", owner_id="u1", title="杭州", destination="杭州", days=2))
        db.add(TravelTripMember(trip_id="t1", user_id="u1", role="owner", status="accepted"))
        db.add(TravelTripStop(id="s1", trip_id="t1", day=1, order_no=1, name="西湖"))
        db.add(TravelConversation(id="c1", user_id="u1"))
        db.add(TravelMessage(id="m1", conversation_id="c1", role="assistant", content="攻略", meta_json=json.dumps({
            "sources": [{"title": "t", "url": "https://x", "summary": "很长的资料", "site": "amap"}], "preference": {"days": 2}})))
        db.commit()
    app = FastAPI()
    app.include_router(trip_api.router)
    app.include_router(chat_api.router)

    def db_dep():
        with maker() as db:
            yield db

    app.dependency_overrides[get_db] = db_dep
    app.dependency_overrides[get_current_user] = lambda: TravelUser(id="u1", username="alice", password_hash="x")
    return TestClient(app), maker


def test_messages_drop_source_summary_but_db_keeps_it(env):
    client, maker = env
    meta = client.get("/api/chat/c1/messages").json()["messages"][0]["meta"]
    assert meta["sources"] == [{"title": "t", "url": "https://x", "site": "amap"}]
    assert meta["preference"] == {"days": 2}
    with maker() as db:  # 多轮修改复用来源要读它，库里不能丢
        assert json.loads(db.get(TravelMessage, "m1").meta_json)["sources"][0]["summary"] == "很长的资料"


def test_trip_without_since_is_unchanged_for_old_apps(env):
    body = env[0].get("/api/trips/t1").json()
    assert "unchanged" not in body and [s["name"] for s in body["stops"]] == ["西湖"]


def test_trip_with_matching_since_returns_only_presence(env):
    client, _ = env
    full = client.get("/api/trips/t1").json()
    light = client.get("/api/trips/t1", params={"since": full["updated_at"], "editing_day": 2}).json()
    assert set(light) == {"id", "unchanged", "updated_at", "ai_status", "members"}
    assert light["unchanged"] is True and light["updated_at"] == full["updated_at"]
    assert light["members"] == [{"username": "alice", "role": "owner", "online": True, "editing_day": 2}]


def test_trip_change_after_since_returns_full_detail(env):
    client, _ = env
    since = client.get("/api/trips/t1").json()["updated_at"]
    assert client.post("/api/trips/t1/stops", json={"day": 1, "name": "灵隐寺"}).status_code == 200
    body = client.get("/api/trips/t1", params={"since": since}).json()
    assert "unchanged" not in body and [s["name"] for s in body["stops"]] == ["西湖", "灵隐寺"]


def test_since_survives_unescaped_plus():
    """有的客户端不转义 `+`，服务端收到的是空格。"""
    from datetime import datetime, timezone
    from unittest.mock import MagicMock, patch

    trip = MagicMock(id="t1", updated_at=datetime(2026, 12, 30, tzinfo=timezone.utc), ai_status=None)
    db = MagicMock()
    with patch.object(trip_api, "_member", return_value=trip), patch.object(trip_api, "_trip_members", return_value=[]):
        body = trip_api.get_trip("t1", since="2026-12-30T00:00:00 00:00", db=db, user=MagicMock(id="u1"))
    assert body["unchanged"] is True


def test_since_still_requires_membership(env):
    client, maker = env
    with maker() as db:
        db.add(TravelTrip(id="t2", owner_id="u2", title="别人的", destination="", days=1))
        db.commit()
    assert client.get("/api/trips/t2", params={"since": "x"}).status_code == 404
