"""一句话追加安排。只起草，不修改原行程；不把模糊时段编造成钟点。"""
from datetime import date, timedelta
import re

from pydantic import BaseModel, Field
from app.config import settings


class QuickItem(BaseModel):
    name: str = Field(max_length=128)
    day: int | None = None
    start_time: str = ""
    note: str = Field(default="", max_length=4000)


class QuickExtraction(BaseModel):
    items: list[QuickItem] = Field(default_factory=list, max_length=15)
    notice: str = ""


def explicit_times(text: str) -> set[str]:
    times = {f"{int(h):02}:{m}" for h, m in re.findall(r"(?<!\d)([01]?\d|2[0-3])[:：]([0-5]\d)(?!\d)", text)}
    for period, hour, minute in re.findall(r"(上午|早上|下午|晚上|中午)?\s*(\d{1,2})[点时](半|\d{1,2}分?)?", text):
        h, m = int(hour), 30 if minute == "半" else int((minute or "0").rstrip("分"))
        if period in ("下午", "晚上", "中午") and h < 12:
            h += 12
        if h < 24 and m < 60:
            times.add(f"{h:02}:{m:02}")
    return times


def extract_quick_plan(llm, text: str, *, days: int, selected_day: int, start_date: str, destination: str) -> QuickExtraction:
    calendar = "未设置出发日期，不能把星期几或绝对日期擅自对应到第几天。"
    try:
        start = date.fromisoformat(start_date)
        calendar = "；".join(f"第{i + 1}天={(start + timedelta(days=i)).isoformat()} 周{'一二三四五六日'[(start + timedelta(days=i)).weekday()]}" for i in range(days))
    except ValueError:
        pass
    result = llm.parse(
        f"目的地：{destination}\n当前第{selected_day}天，共{days}天。{calendar}\n用户输入：{text}",
        QuickExtraction, model=settings.model_classifier, effort="low", timeout=45, retries=0, max_tokens=2500,
        system="你把用户的一句话整理为待确认的新增行程。只提取用户明确想添加的事项，不补推荐，不执行修改/删除现有行程。"
        "每项给 name、day、start_time、note。没有指定日期时使用当前天；指定的星期/日期无法对应行程或超出范围时 day=null，notice 提醒选择。"
        "start_time 只填明确钟点（HH:MM），上午/午饭/下午等模糊时段写在 note，时间留空。"
        "没有地点或活动、只有改动/删除指令时 items=[]，notice 提示在原卡片修改或使用已有 AI 调整。最多15项。",
    )
    exact = explicit_times(text)
    for item in result.items:
        item.name = item.name.strip()
        item.note = item.note.strip()
        if item.day is not None and not 1 <= item.day <= days:
            item.day = None
        if item.start_time not in exact:
            item.start_time = ""
    result.items = [item for item in result.items if item.name]
    return result
