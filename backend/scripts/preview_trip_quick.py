"""协同行程本地交互预览：临时 SQLite、示例账号，退出后销毁。

cd backend && .venv/bin/python scripts/preview_trip_quick.py
另开 frontend Vite 后，访问其 /travel/api/preview/start（自动进入示例行程）。
只监听 127.0.0.1:8000；一句话草稿使用本机配置的真实模型。
"""
import json
import os
from pathlib import Path
import re
import secrets
import sys
import tempfile

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))


def main():
    # 必须在导入配置与数据库模块之前指定独立数据库。
    with tempfile.TemporaryDirectory(prefix="tongyou-trip-preview-") as folder:
        os.environ["DATABASE_URL"] = f"sqlite:///{folder}/preview.sqlite"
        from fastapi import Depends, FastAPI, Request
        from fastapi.responses import HTMLResponse, JSONResponse
        import uvicorn
        from app.api import trip_api, trip_quick_api, footprint_api, screenshot_api, ledger_api
        from app.api.deps import get_current_user
        from app.db.session import engine, get_session
        from app.db.models import Base, TravelSession, TravelTrip, TravelTripMember, TravelTripStop, TravelUser, TravelLedger, TravelFootprint

        assert engine.url.drivername == "sqlite"
        Base.metadata.create_all(engine)
        token = secrets.token_hex(32)
        with get_session() as db:
            db.add(TravelUser(id="preview", username="preview", display_name="本地预览", password_hash="disabled"))
            db.add(TravelSession(token=token, user_id="preview"))
            db.add(TravelTrip(id="preview-trip", owner_id="preview", title="武汉周末 · 本地示例", destination="武汉",
                             days=3, start_date="2026-11-14", day_titles_json=json.dumps({"1":"江城的慢周末"})))
            db.add(TravelTripMember(trip_id="preview-trip", user_id="preview", role="owner", status="accepted"))
            for index, (name, day, time, note, location) in enumerate([
                ("黄鹤楼", 1, "09:00", "慢慢逛，留点时间拍照", "114.302,30.544"),
                ("户部巷", 1, "12:00", "尝尝热干面", "114.295,30.545"),
                ("汉口江滩", 1, "15:00", "沿江散步，看日落", "114.310,30.593"),
                ("东湖", 2, "", "时间待商量", "114.405,30.557"),
            ]):
                db.add(TravelTripStop(id=f"preview-{index}", trip_id="preview-trip", name=name, day=day,
                                     start_time=time, order_no=index, note=note, location=location))
            db.add(TravelLedger(id="preview-book", user_id="preview", title="本地示例账本"))
            db.add(TravelFootprint(id="11111111111141118111111111111111", user_id="preview", city_key="geonames:1791247",
                city="武汉", country_code="CN", country="中国", region="湖北", latitude=30.58, longitude=114.27,
                visited_on="2026-10-02", note="本地示例足迹，不属于真实账号"))
            db.commit()

        app = FastAPI(title="17同游本地交互预览")

        @app.middleware("http")
        async def preview_scope(request: Request, call_next):
            if request.method not in ("GET", "HEAD") and not (
                request.method == "PATCH" and re.fullmatch(r"/api/trips/preview-trip/stops/[^/]+", request.url.path)
                or request.method == "POST" and re.fullmatch(r"/api/trips/preview-trip/quick-plan(?:/[^/]+/apply)?", request.url.path)
                or request.method == "POST" and request.url.path in ("/api/trips/preview-trip/screenshot-draft", "/api/ledger/preview-book/screenshot-draft", "/api/ledger/preview-book/entries/batch", "/api/ledger/preview-book/ai-draft")
                or request.method in ("PUT", "DELETE") and re.fullmatch(r"/api/footprints/[a-fA-F0-9-]+", request.url.path)
            ):
                return JSONResponse({"detail":"本地预览只开放快速编辑、截图导入和个人足迹"}, status_code=403)
            return await call_next(request)

        @app.get("/api/preview/start", response_class=HTMLResponse)
        def start():
            return '<!doctype html><meta charset="utf-8"><title>本地预览</title><script>' + \
                f'localStorage.setItem("travel_token",{json.dumps(token)});location.replace("/travel/#trips=preview-trip");</script>'

        @app.get("/api/auth/me")
        def me(user=Depends(get_current_user)):
            return {"username":user.username, "display_name":user.display_name, "is_admin":False}

        app.include_router(trip_api.router)
        app.include_router(trip_quick_api.router)
        app.include_router(footprint_api.router)
        app.include_router(screenshot_api.router)
        app.include_router(ledger_api.router)
        # 地图与图片使用原有公开接口；不初始化生产应用的后台任务。
        from app.api import img_api, staticmap_api
        app.include_router(img_api.router)
        app.include_router(staticmap_api.router)

        @app.get("/api/{path:path}")
        def empty_preview_panel(path: str):
            if "unread" in path:
                return {"count":0, "unread":0}
            if path == "onboarding":
                return {"trending":[], "questions":[]}
            if path == "onboarding/covers":
                return {"covers":{}}
            return []

        print("本地示例已准备好；从 Vite 的 /travel/api/preview/start 进入。", flush=True)
        uvicorn.run(app, host="127.0.0.1", port=8000, log_level="warning")


if __name__ == "__main__":
    main()
