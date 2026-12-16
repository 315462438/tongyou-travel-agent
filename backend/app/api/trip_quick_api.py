"""快速添加的私有草稿及幂等确认；复用提案表，但与原 AI 提案状态隔离。"""
import json

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.agent.trip_quick import extract_quick_plan
from app.api.deps import get_current_user
from app.api.trip_api import _member, _touch, _log_event, _stop_dict
from app.db.models import TravelTrip, TravelTripStop, TravelTripSuggestion, TravelUser, _uuid
from app.db.session import get_db
from app.llm.client import get_llm

router = APIRouter(prefix="/api/trips", tags=["trips"])


class QuickRequest(BaseModel):
    text: str = Field(min_length=1, max_length=2000)
    day: int = Field(ge=1, le=30)


class ConfirmItem(BaseModel):
    name: str = Field(min_length=1, max_length=128)
    day: int = Field(ge=1, le=30)
    start_time: str = Field(default="", pattern=r"^(?:[0-1]\d|2[0-3]):[0-5]\d$|^$")
    note: str = Field(default="", max_length=4000)

    @field_validator("name")
    @classmethod
    def clean_name(cls, value):
        if not value.strip():
            raise ValueError("地点不能为空")
        return value.strip()


class QuickConfirm(BaseModel):
    items: list[ConfirmItem] = Field(min_length=1, max_length=15)


@router.post("/{trip_id}/quick-plan")
def create_draft(trip_id: str, body: QuickRequest, db: Session = Depends(get_db), user: TravelUser = Depends(get_current_user)):
    trip = _member(db, trip_id, user)
    if body.day > trip.days or not body.text.strip():
        raise HTTPException(400, "请填写想添加的安排，并选择有效日期")
    uid = user.id
    context = dict(days=trip.days, selected_day=body.day, start_date=trip.start_date or "", destination=trip.destination)
    db.rollback()  # 不让模型等待期间持有数据库事务
    try:
        result = extract_quick_plan(get_llm(), body.text.strip(), **context)
    except Exception:
        raise HTTPException(502, "暂时没整理成功，原话已保留，可以重试") from None
    _member(db, trip_id, user)  # 模型返回时重新确认成员仍有权限
    if not result.items:
        raise HTTPException(422, result.notice or "没找到要新增的安排，请写一下地点或活动")
    row = TravelTripSuggestion(trip_id=trip_id, user_id=uid, prompt=body.text.strip(),
        reply=result.notice[:500], status="quick_draft", diff_json=result.model_dump_json())
    db.add(row)
    db.commit()
    return {"id": row.id, **result.model_dump()}


@router.post("/{trip_id}/quick-plan/{draft_id}/apply")
def apply_draft(trip_id: str, draft_id: str, body: QuickConfirm, db: Session = Depends(get_db), user: TravelUser = Depends(get_current_user)):
    trip = _member(db, trip_id, user)
    # 同一草稿并发提交串行；响应丢失后的重试也使用已持久化的结果。
    draft = db.execute(select(TravelTripSuggestion).where(TravelTripSuggestion.id == draft_id)
        .with_for_update().execution_options(populate_existing=True)).scalar_one_or_none()
    if draft is None or draft.trip_id != trip_id or draft.user_id != user.id or draft.status not in ("quick_draft", "quick_applied"):
        raise HTTPException(404, "草稿不存在")
    if draft.status == "quick_applied":
        if json.loads(draft.diff_json or "{}").get("confirmed") != body.model_dump()["items"]:
            raise HTTPException(409, "这份草稿已经加入行程，本次改动未写入，请刷新查看已加入的安排")
        return {"ok": True, "stops": json.loads(draft.snapshot_json or "[]"), "replayed": True}
    # 与另一份快速添加串行分配序号；不在持锁期间做模型/网络请求。
    trip = db.execute(select(TravelTrip).where(TravelTrip.id == trip_id).with_for_update()
        .execution_options(populate_existing=True)).scalar_one()
    if any(item.day > trip.days for item in body.items):
        raise HTTPException(400, "行程天数已变化，请重新选择日期")
    existing = db.execute(select(TravelTripStop).where(TravelTripStop.trip_id == trip_id)).scalars().all()
    order = max((s.order_no for s in existing), default=-1) + 1
    rows = [TravelTripStop(id=_uuid(), trip_id=trip_id, order_no=order + i, day=item.day,
        name=item.name, note=item.note.strip() or None, start_time=item.start_time or None) for i, item in enumerate(body.items)]
    db.add_all(rows)
    db.flush()
    output = [_stop_dict(row) for row in rows]
    draft.status = "quick_applied"
    draft.diff_json = json.dumps({"confirmed": body.model_dump()["items"]}, ensure_ascii=False)
    draft.snapshot_json = json.dumps(output, ensure_ascii=False)
    _log_event(db, trip_id, user, f"一次添加了 {len(rows)} 项安排")
    _touch(db, trip)
    db.commit()
    return {"ok": True, "stops": output, "replayed": False}
