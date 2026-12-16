"""Explicit live vision smoke test using synthetic images, never real receipts."""
import base64, io, sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from PIL import Image, ImageDraw, ImageFont
from app.agent.screenshot_import import extract_screenshot, trip_items, ledger_items
from app.llm.client import get_llm

FONT=__import__('os').environ.get('SCREENSHOT_TEST_FONT','/System/Library/Fonts/Hiragino Sans GB.ttc')
def picture(lines, height=None):
    im=Image.new('RGB',(1000,height or max(360,100+len(lines)*65)), 'white')
    d=ImageDraw.Draw(im);f=ImageFont.truetype(FONT,32)
    for i,line in enumerate(lines):d.text((45,40+i*65),line,font=f,fill='black')
    b=io.BytesIO();im.save(b,format='PNG');return base64.b64encode(b.getvalue()).decode()

cases=[
 ('cross-day','trip',['测试车票（合成样本）','出发：武汉站 2026-10-01 23:20','到达：上海虹桥站 2026-10-02 06:00']),
 ('receipt','ledger',['测试小票（合成样本）','店铺：海边餐厅','付款日期：2026-10-02','实付金额：98.50 马来西亚林吉特 MYR','原价：118.50 MYR；优惠：20.00 MYR']),
 ('unclear','ledger',['测试付款截图（合成样本）','商户：早餐店','日期：10月2日（年份未显示）','实付：¥ 25.00']),
 ('empty','trip',[]),
]
llm=get_llm()
for name,target,lines in cases:
    reading,_=extract_screenshot(llm,picture(lines),target)
    if name=='cross-day':
        items=trip_items(reading,'2026-10-01',3)
        assert any(x['day']==1 and x['start_time']=='23:20' for x in items),items
        assert any(x['day']==2 and x['start_time']=='06:00' for x in items),items
    elif name=='receipt':
        items=ledger_items(reading)
        assert len(items)==1 and items[0]['amount']=='98.50' and items[0]['currency']=='MYR',items
    elif name=='unclear':
        items=ledger_items(reading)
        assert len(items)==1 and items[0]['spent_at']=='' and items[0]['currency']=='',items
    else: assert reading.items==[],reading
    print(name+': passed',flush=True)
# Long image covers the tail rather than silently reading only the first screen.
lines=['合成酒店订单，以下空行为版面留白']+['']*125+['酒店：湖畔旅馆','入住：2026-10-02 15:00','退房：2026-10-03 12:00']
reading,notices=extract_screenshot(llm,picture(lines),'trip')
items=trip_items(reading,'2026-10-01',3)
assert any(x['day']==2 and '湖畔' in x['name'] for x in items),items
assert notices, 'long image must disclose tiling'
print('long screenshot tail: passed',flush=True)
