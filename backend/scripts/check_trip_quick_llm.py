"""手动触发的真实模型冒烟检查，使用合成文本，不写行程。"""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import json
from app.agent.trip_quick import extract_quick_plan
from app.llm.client import get_llm
llm = get_llm()
cases = [
 ('vague', '上午去黄鹤楼，中午户部巷吃饭，下午逛江滩', '2026-11-14'),
 ('weekday', '周日下午2点去湖北省博物馆，第三天09:30去东湖', '2026-11-14'),
 ('unclear', '周日去东湖', ''),
 ('edit_only', '把黄鹤楼改到下午，删除江滩', '2026-11-14'),
]
for label, text, start in cases:
 result = extract_quick_plan(llm, text, days=3, selected_day=1, start_date=start, destination='武汉')
 print(json.dumps({'case':label,**result.model_dump()},ensure_ascii=False),flush=True)
 if label=='vague': assert len(result.items)==3 and all(s.start_time=='' and s.day==1 for s in result.items)
 if label=='weekday': assert [(s.day,s.start_time) for s in result.items]==[(2,'14:00'),(3,'09:30')]
 if label=='unclear': assert len(result.items)==1 and result.items[0].day is None
 if label=='edit_only': assert not result.items
