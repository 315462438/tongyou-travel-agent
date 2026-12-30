"""酒店改走接口（2026-12-30）：带酒店需求的一轮永远不开浏览器，资料来自高德 + 联网搜索。全部离线。"""

import asyncio

import pytest

from app.agent import orchestrator as orch
from app.config import settings
from app.schemas.chat_schema import Preference
from app.tools import amap, web_search_api

BODY = "杭州 西湖 " + "湖滨商圈步行可到景区，适合第一次来的人。" * 10


class NoBrowser:
    def __init__(self, *a, **k):
        raise AssertionError("不应该打开浏览器")


@pytest.fixture
def net(monkeypatch):
    """打桩所有外部来源；返回记录搜索词的列表和可改的开关。"""
    state = {"queries": [], "batches": [], "search_ok": True, "progress": []}

    async def search(query, top_k=None):
        state["queries"].append(query)
        if not state["search_ok"]:
            return []
        n = len(state["queries"])
        return [{"title": f"{query} 第{i}篇", "url": f"https://x.com/{n}/{i}", "content": BODY} for i in range(4)]

    async def hotel_source(city):
        return {"title": f"高德地图：{city}酒店列表", "url": "https://lbs.amap.com/", "summary": "1. 湖滨酒店",
                "site": "amap_hotel", "images": [{"name": "湖滨酒店", "url": "https://store.is.autonavi.com/a"}]}

    async def none(*a, **k):
        return []

    monkeypatch.setattr(web_search_api, "enabled", lambda: True)
    monkeypatch.setattr(web_search_api, "search", search)
    monkeypatch.setattr(amap, "enabled", lambda: True)
    monkeypatch.setattr(amap, "build_hotel_source", hotel_source)
    monkeypatch.setattr("app.agent.source_pages.save_page", lambda *a: "")
    monkeypatch.setattr(orch, "ChromeMCP", NoBrowser)
    monkeypatch.setattr(orch, "_collect_amap", none)
    monkeypatch.setattr(orch, "_collect_xhs", none)
    monkeypatch.setattr(orch, "_last_sources_and_dest", lambda cid: ([], ""))
    monkeypatch.setattr(orch, "reuse_recent_xhs_sources", lambda *a: ([], ""))
    monkeypatch.setattr(orch, "_progress", lambda cid, text, meta=None: state["progress"].append(text))
    return state


def _collect(intent, dest="杭州", hotel=True, text="查酒店"):
    return asyncio.run(orch.collect_sources("c", Preference(destination=dest), intent, hotel, "u", text))[0]


def test_hotel_question_uses_amap_and_search_without_browser(net):
    sources = _collect("hotel")
    assert [s["site"] for s in sources if s.get("site")] == ["amap_hotel"]
    web = [s for s in sources if s.get("hotel")]
    assert len(web) >= 6 and len(net["queries"]) == 3
    assert any("价格" in q for q in net["queries"])


def test_hotel_turn_never_falls_back_to_browser_when_search_is_down(net):
    net["search_ok"] = False
    assert [s["site"] for s in _collect("hotel")] == ["amap_hotel"]
    assert [s["site"] for s in _collect("route")] == ["amap_hotel"]


def test_browser_fallback_still_exists_for_non_hotel_turns(net, monkeypatch):
    """护栏的另一半：没有酒店需求时，搜索整体不可用仍会去开浏览器兜底。"""
    opened = []

    class Chrome:
        def __init__(self, *a, **k):
            opened.append(1)

        async def __aenter__(self):
            raise RuntimeError("stub")

        async def __aexit__(self, *a):
            return False

    monkeypatch.setattr(orch, "ChromeMCP", Chrome)
    net["search_ok"] = False
    assert _collect("route", hotel=False) == [] and opened == [1]


def test_route_plus_hotel_searches_both_in_one_batch(net):
    sources = _collect("route", text="杭州三天行程，顺便推荐酒店")
    assert len(net["queries"]) == 3 and sum("酒店" in q for q in net["queries"]) == 1
    assert any(s.get("hotel") for s in sources) and any(not s.get("hotel") and not s.get("site") for s in sources)


def test_hotel_search_runs_even_when_xhs_is_enough(net, monkeypatch):
    """小红书够用时跳过攻略搜索，但酒店资料不能跟着一起跳过。"""
    async def xhs(cid, pref):
        return [{"title": f"笔记{i}", "url": f"https://xhs/{i}", "summary": "s", "site": "xhs"} for i in range(6)]

    monkeypatch.setattr(orch, "_collect_xhs", xhs)
    _collect("route")
    assert net["queries"] and all("酒店" in q for q in net["queries"])


def test_multi_city_prefers_city_user_wants_to_stay_in(net):
    _collect("hotel", dest="吉隆坡、亚庇、兰卡威、仙本那", text="主要想在仙本那住度假酒店")
    assert net["queries"][0].startswith("仙本那") and len(net["queries"]) == settings.hotel_max_cities


def test_search_batches_respect_rate_limit(net, monkeypatch):
    """接口限 3 QPS：任何时刻在途的查询不超过 3 个。"""
    running, peak = 0, 0

    async def search(query, top_k=None):
        nonlocal running, peak
        running += 1
        peak = max(peak, running)
        await asyncio.sleep(0)
        running -= 1
        return [{"title": query, "url": f"https://x.com/{query}", "content": BODY}]

    monkeypatch.setattr(web_search_api, "search", search)
    _collect("route", dest="杭州、苏州、南京")
    assert peak == 3


def test_research_more_for_hotel_turn_stays_off_browser(net):
    net["search_ok"] = False
    out = asyncio.run(orch.research_more("c", Preference(destination="杭州"), ["杭州 民宿"], "u", allow_browser=False))
    assert out == []


def test_search_results_mark_hotel_material_for_next_turn(net):
    """先问酒店、再要行程：酒店资料不能被当成攻略资料复用。"""
    web = [s for s in _collect("hotel") if s.get("hotel")]
    web = [{**s, "title": "湖滨住哪方便"} for s in web]  # 标题里没有「酒店」也要认得出
    assert not orch.decide_revision(web, "杭州", "杭州", "route", wants_hotel=False)
    assert orch.decide_revision(web, "杭州", "杭州", "hotel")


def test_amap_hotel_source_format(monkeypatch):
    async def hotels(city, limit=12):
        base = {"rating": "4.6", "address": "延安路 1 号", "location": "120,30", "level": "三星级宾馆", "area": "上城区 湖滨"}
        return [{**base, "name": "甲", "price": "158", "photo": "https://store.is.autonavi.com/a"},
                {**base, "name": "乙", "price": "", "photo": ""}, {**base, "name": "丙", "price": "", "photo": ""}]

    monkeypatch.setattr(amap, "search_hotels", hotels)
    src = asyncio.run(amap.build_hotel_source("杭州"))
    lines = src["summary"].splitlines()
    assert "不是实时房价" in lines[0]
    assert lines[1] == "1. 甲｜三星级宾馆｜评分4.6｜商圈：上城区 湖滨｜延安路 1 号｜参考价¥158起"
    assert "参考价" not in lines[2]  # 没有价格就不写，不能让模型以为是 0
    assert src["images"] == [{"name": "甲", "url": "https://store.is.autonavi.com/a"}]
    assert orch._is_hotel_source(src)


def test_amap_hotel_source_needs_enough_hotels(monkeypatch):
    async def few(city, limit=12):
        return [{"name": "甲"}]

    monkeypatch.setattr(amap, "search_hotels", few)
    assert asyncio.run(amap.build_hotel_source("某镇")) is None
