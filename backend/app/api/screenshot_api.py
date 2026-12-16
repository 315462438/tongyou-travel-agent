"""Screenshot drafts go directly through authenticated requests, never public uploads."""
import json
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session
from app.api.deps import get_current_user
from app.api.trip_api import _member
from app.api.ledger_api import _book, _role
from app.agent.screenshot_import import decode_image, extract_screenshot, trip_items, ledger_items
from app.db.models import TravelTripSuggestion, TravelUser
from app.db.session import get_db
from app.llm.client import get_llm

router = APIRouter(prefix="/api", tags=["screenshot-import"])


class ScreenshotBody(BaseModel):
    image: str = Field(min_length=4, max_length=14_000_000)


def read(body, target):
    try:
        decode_image(body.image)
    except ValueError as e:
        raise HTTPException(400, str(e)) from None
    try:
        return extract_screenshot(get_llm(), body.image, target)
    except Exception:
        # No exception body/prompt logging: it may contain receipt or image data.
        raise HTTPException(502, "截图暂时没识别成功，请重试或换一张清晰图片") from None


@router.post("/trips/{trip_id}/screenshot-draft")
def trip_screenshot(trip_id: str, body: ScreenshotBody, db: Session = Depends(get_db), user: TravelUser = Depends(get_current_user)):
    _member(db, trip_id, user)
    uid = user.id
    db.rollback()
    reading, notices = read(body, "trip")
    trip = _member(db, trip_id, user)
    if len(reading.items) > 15:
        raise HTTPException(422, "这张截图超过 15 项安排，请分成几张截图后分别导入")
    items = trip_items(reading, trip.start_date, trip.days)
    if not items:
        raise HTTPException(422, "没读到车票、酒店或行程安排，请换一张截图")
    notice = "请核对日期与时间；未确定的日期需手动选择。" + " ".join(notices)
    result = dict(items=items, notice=notice)
    row = TravelTripSuggestion(trip_id=trip_id, user_id=uid, prompt="截图导入", reply=notice[:500],
        status="quick_draft", diff_json=json.dumps(result, ensure_ascii=False))
    db.add(row); db.commit()
    return {"id": row.id, **result}


@router.post("/ledger/{book_id}/screenshot-draft")
def ledger_screenshot(book_id: str, body: ScreenshotBody, db: Session = Depends(get_db), user: TravelUser = Depends(get_current_user)):
    def allowed():
        if _role(db, _book(db, book_id, user), user) not in ("owner", "editor"):
            raise HTTPException(403, "当前为只读权限，不能导入账单")
    allowed(); db.rollback()
    reading, notices = read(body, "ledger")
    allowed()
    drafts = ledger_items(reading)
    if not drafts:
        raise HTTPException(422, "没读到付款或小票信息，请换一张清晰截图")
    return dict(drafts=drafts, notice="请补齐并核对金额、币种和日期，确认后才记账。" + " ".join(notices), dropped=0)
