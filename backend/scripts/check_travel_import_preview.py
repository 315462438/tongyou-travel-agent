"""End-to-end smoke test against the loopback-only disposable preview server."""
import base64,io,json,re
import httpx
from PIL import Image,ImageDraw,ImageFont
from uuid import uuid4
client=httpx.Client(base_url='http://127.0.0.1:8000',timeout=100)
html=client.get('/api/preview/start').text
match=re.search(r'localStorage.setItem\("travel_token",("[^"]+")\)',html)
assert match,'Start the isolated preview server first'
client.headers['Authorization']='Bearer '+json.loads(match.group(1))
def call(method,path,body=None):
 r=client.request(method,path,json=body);assert r.is_success,(path,r.status_code,r.text);return r.json()
def image(lines):
 im=Image.new('RGB',(1000,500),'white');draw=ImageDraw.Draw(im);font=ImageFont.truetype('/System/Library/Fonts/Hiragino Sans GB.ttc',32)
 for i,line in enumerate(lines):draw.text((40,40+65*i),line,font=font,fill='black')
 buf=io.BytesIO();im.save(buf,format='PNG');return {'image':base64.b64encode(buf.getvalue()).decode()}
original=call('GET','/api/footprints')['visit_count']
p='/api/footprints/'+uuid4().hex
v=call('PUT',p,dict(city='杭州',region='浙江',country='中国',country_code='CN',visited_on='2026-10-03',note='临时自动化检查'))
assert call('GET','/api/footprints')['visit_count']==original+1
call('DELETE',p+'?version='+str(v['version']))
assert call('GET','/api/footprints')['visit_count']==original
print('Real temporary database footprint save/delete: passed',flush=True)
draft=call('POST','/api/trips/preview-trip/screenshot-draft',image(['合成酒店订单','酒店：湖畔旅馆','入住日期：2026-11-15 15:00']))
assert draft['items'] and draft['items'][0]['day']==2,draft
apply=f'/api/trips/preview-trip/quick-plan/{draft["id"]}/apply'
first=call('POST',apply,{'items':draft['items']});again=call('POST',apply,{'items':draft['items']})
assert again['replayed'] and first['stops']==again['stops']
print('Real vision trip draft + idempotent apply: passed',flush=True)
draft=call('POST','/api/ledger/preview-book/screenshot-draft',image(['合成小票','店铺：早餐店','付款日期：2026-10-02','实付：25.00 人民币 CNY']))
entries=[{k:v for k,v in d.items() if k!='currency_guessed'} for d in draft['drafts']]
assert entries[0]['amount']=='25.00'
path='/api/ledger/preview-book/entries/batch'
a=call('POST',path,{'entries':entries});b=call('POST',path,{'entries':entries});assert a==b
print('Real vision bill draft + idempotent batch: passed',flush=True)
