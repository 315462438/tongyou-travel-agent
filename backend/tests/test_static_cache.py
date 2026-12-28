"""静态资源缓存头：带哈希的文件永久缓存，入口页每次校验，接口不受影响。"""
import pytest
from fastapi.testclient import TestClient

from app.main import _static_dir, app


def test_hashed_assets_are_cached_and_entry_page_is_not():
    import os

    assets = os.path.join(_static_dir, "assets")
    if not os.path.isdir(assets):
        pytest.skip("没有前端构建产物")
    client = TestClient(app)
    name = next(f for f in os.listdir(assets) if f.endswith(".js"))
    r = client.get(f"/assets/{name}")
    assert "immutable" in r.headers["Cache-Control"]
    r = client.get(f"/assets/{name}", headers={"If-None-Match": r.headers["etag"]})
    assert r.status_code == 304 and "immutable" in r.headers["Cache-Control"]
    assert client.get("/").headers["Cache-Control"] == "no-cache"


def test_missing_assets_and_api_are_not_cached():
    client = TestClient(app)
    assert "Cache-Control" not in client.get("/api/health").headers
    assert "immutable" not in client.get("/assets/gone-12345678.js").headers.get("Cache-Control", "")
