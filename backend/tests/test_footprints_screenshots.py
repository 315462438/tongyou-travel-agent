import base64, io
from uuid import uuid4
import pytest
from PIL import Image
from sqlalchemy import select
from test_trip_collab import client
from app.api import footprint_api as fp, screenshot_api as shot, ledger_api, trip_quick_api
from app.agent.screenshot_import import ScreenshotReading, ScreenshotItem, trip_items, ledger_items
from app.db.models import TravelLedgerMember, TravelTripMember, TravelLedgerEntry, TravelUpload, TravelFootprint

@pytest.fixture
def setup(client, monkeypatch):
    c, current = client
    for router in (fp.router, shot.router, ledger_api.router, trip_quick_api.router): c.app.include_router(router)
    monkeypatch.setattr(shot, 'get_llm', lambda: object())
    monkeypatch.setattr(shot, 'extract_screenshot', lambda *a: (ScreenshotReading(items=[ScreenshotItem(name='酒店入住', date='2026-10-02', time='15:00', amount='98.50',currency='CNY')]), []))
    tid=c.post('/api/trips',json={'title':'武汉旅行','days':3,'start_date':'2026-10-01'}).json()['id']
    bid=c.post('/api/ledger',json={'title':'旅行花费'}).json()['id']
    b=io.BytesIO();Image.new('RGB',(400,200),'white').save(b,format='PNG')
    return c,current,tid,bid,{'image':base64.b64encode(b.getvalue()).decode()}

def visit(**kw): return dict(city='武汉',country_code='CN',country='中国',region='湖北',visited_on='2026-10-01',**kw)

def test_private_version_and_replay(setup):
    c,user,*_=setup;p='/api/footprints/'+uuid4().hex
    assert c.put(p,json=visit()).json()['version']==1
    assert c.put(p,json=visit()).json()['version']==1
    assert c.get('/api/footprints').json()['visit_count']==1
    assert c.put(p,json={**visit(),'note':'新记忆'}).status_code==409
    assert c.put(p,json={**visit(),'note':'新记忆','version':1}).json()['version']==2
    user['id']='ub'
    assert c.get('/api/footprints').json()['visits']==[]
    assert c.put(p,json=visit()).status_code==404
    assert c.delete(p+'?version=2').status_code==404
    user['id']='ua'
    assert c.delete(p+'?version=1').status_code==409
    assert c.delete(p+'?version=2').status_code==200
    assert c.get('/api/footprints').json()['city_count']==0

def test_city_identity_counts_and_duplicate(setup):
    c,*_=setup
    assert c.put('/api/footprints/'+uuid4().hex,json=visit()).status_code==200
    assert c.put('/api/footprints/'+uuid4().hex,json=visit()).status_code==409
    assert c.put('/api/footprints/'+uuid4().hex,json={**visit(),'visited_on':'2026-10-02'}).status_code==200
    assert c.put('/api/footprints/'+uuid4().hex,json={**visit(),'country_code':'US','country':'美国','region':'Texas'}).status_code==200
    r=c.get('/api/footprints').json();assert (r['city_count'],r['visit_count'],r['country_count'])==(2,3,2)
    assert all(v['latitude'] is None for v in r['visits'])

@pytest.mark.parametrize('patch',[{'visited_on':'2099-01-01'},{'region':' '},{'city':' '},{'latitude':91,'longitude':2},{'latitude':3},{'country_code':'XXYZ'}])
def test_visit_validation(setup,patch):
    c,*_=setup
    assert c.put('/api/footprints/'+uuid4().hex,json={**visit(),**patch}).status_code==422
    assert c.get('/api/footprints').json()['visits']==[]

def test_source_exit_and_delete_preserve_visits(setup):
    c,user,tid,*_=setup
    with c.app.state.test_maker() as db:
        db.add(TravelTripMember(trip_id=tid,user_id='ub',role='editor',status='accepted'));db.commit()
    user['id']='ub';p='/api/footprints/'+uuid4().hex
    assert c.put(p,json=visit(trip_id=tid)).status_code==200
    with c.app.state.test_maker() as db: db.delete(db.get(TravelTripMember,(tid,'ub')));db.commit()
    assert c.get('/api/footprints').json()['visits'][0]['trip_id'] is None
    assert c.put('/api/footprints/'+uuid4().hex,json={**visit(trip_id=tid),'visited_on':'2026-10-03'}).status_code==404
    user['id']='ua';assert c.delete('/api/trips/'+tid).status_code==200
    user['id']='ub';assert c.get('/api/footprints').json()['visit_count']==1
    with c.app.state.test_maker() as db: assert db.scalar(select(TravelFootprint)).trip_id is None

def test_city_search_and_fallback(setup,monkeypatch):
    c,*_=setup
    monkeypatch.setattr(fp,'_global_request',lambda *a:[{'id':123,'name':'Paris','country_code':'US','country':'美国','admin1':'Texas','latitude':33.66,'longitude':-95.55}])
    city=c.get('/api/footprints/cities?q=Paris').json()['cities'][0]
    assert city['geoname_id']==123 and city['region']=='Texas'
    monkeypatch.setattr(fp,'_global_request',lambda *a:[])
    assert c.get('/api/footprints/cities?q=未知').json()['cities']==[]

def test_private_screenshot_and_idempotent_apply(setup):
    c,user,tid,bid,image=setup
    r=c.post(f'/api/trips/{tid}/screenshot-draft',json=image);assert r.status_code==200,r.text
    d=r.json();assert d['items'][0]['day']==2
    assert c.get(f'/api/trips/{tid}').json()['stops']==[]
    p=f'/api/trips/{tid}/quick-plan/{d["id"]}/apply'
    assert c.post(p,json={'items':d['items']}).status_code==200
    assert c.post(p,json={'items':d['items']}).json()['replayed']
    r=c.post(f'/api/ledger/{bid}/screenshot-draft',json=image);assert r.status_code==200,r.text
    with c.app.state.test_maker() as db:
        assert not list(db.scalars(select(TravelLedgerEntry)))
        assert not list(db.scalars(select(TravelUpload)))
    entries=[{k:v for k,v in d.items() if k!='currency_guessed'} for d in r.json()['drafts']]
    for _ in range(2): assert c.post(f'/api/ledger/{bid}/entries/batch',json={'entries':entries}).status_code==200
    with c.app.state.test_maker() as db: assert len(list(db.scalars(select(TravelLedgerEntry))))==1

def test_permission_before_after_reading(setup,monkeypatch):
    c,user,tid,bid,image=setup;user['id']='ub'
    for p in (f'trips/{tid}',f'ledger/{bid}'): assert c.post(f'/api/{p}/screenshot-draft',json=image).status_code==404
    with c.app.state.test_maker() as db:
        db.add(TravelLedgerMember(ledger_id=bid,user_id='ub',role='viewer',status='accepted'))
        db.add(TravelTripMember(trip_id=tid,user_id='ub',role='editor',status='accepted'));db.commit()
    assert c.post(f'/api/ledger/{bid}/screenshot-draft',json=image).status_code==403
    def removed(*a):
        with c.app.state.test_maker() as db: db.delete(db.get(TravelTripMember,(tid,'ub')));db.commit()
        return ScreenshotReading(items=[ScreenshotItem(name='酒店')]),[]
    monkeypatch.setattr(shot,'extract_screenshot',removed)
    assert c.post(f'/api/trips/{tid}/screenshot-draft',json=image).status_code==404

@pytest.mark.parametrize('encoded',['not base64',base64.b64encode(b'not an image').decode()])
def test_invalid_image(setup,encoded):
    c,_,tid,*_=setup
    assert c.post(f'/api/trips/{tid}/screenshot-draft',json={'image':encoded}).status_code==400

def test_model_error_empty(setup,monkeypatch):
    c,_,tid,_,image=setup
    monkeypatch.setattr(shot,'extract_screenshot',lambda *a:(_ for _ in ()).throw(RuntimeError('private value')))
    r=c.post(f'/api/trips/{tid}/screenshot-draft',json=image);assert r.status_code==502 and 'private value' not in r.text
    monkeypatch.setattr(shot,'extract_screenshot',lambda *a:(ScreenshotReading(),[]))
    assert c.post(f'/api/trips/{tid}/screenshot-draft',json=image).status_code==422

def test_unclear_fields_cross_day_multicurrency():
    r=ScreenshotReading(items=[ScreenshotItem(name='出发',date='2026-10-01',time='23:20'),ScreenshotItem(name='到达',date='2026-10-02',time='06:00'),ScreenshotItem(name='酒店',date='10-02',time='下午',amount='1.234',currency='¥')])
    rows=trip_items(r,'2026-10-01',3);assert [i['day'] for i in rows]==[1,2,None]
    assert rows[2]['start_time']==''
    assert all(i['day'] is None for i in trip_items(r,'',3))
    assert trip_items(r,'2026-09-01',3)[0]['day'] is None
    d=ledger_items(r)[2];assert (d['amount'],d['currency'],d['spent_at'])==('','','')
    d=ledger_items(ScreenshotReading(items=[ScreenshotItem(name='餐饮',amount='1,234.50',currency='MYR',date='2026-10-02')]))[0]
    assert (d['amount'],d['currency'],d['spent_at'])==('1234.50','MYR','2026-10-02')


def test_too_many_trip_items_and_bill_atomic_validation(setup,monkeypatch):
    c,_,tid,bid,image=setup
    monkeypatch.setattr(shot,'extract_screenshot',lambda *a:(ScreenshotReading(items=[ScreenshotItem(name=f'安排{i}') for i in range(16)]),[]))
    assert c.post(f'/api/trips/{tid}/screenshot-draft',json=image).status_code==422
    good=dict(id=uuid4().hex,title='早餐',amount='25.00',currency='CNY',category='餐饮',spent_at='2026-10-02',note='')
    assert c.post(f'/api/ledger/{bid}/entries/batch',json={'entries':[good,{**good,'id':uuid4().hex,'currency':''}]}).status_code==422
    with c.app.state.test_maker() as db: assert not list(db.scalars(select(TravelLedgerEntry)))


def test_editor_loses_book_permission_while_model_running(setup,monkeypatch):
    c,user,_,bid,image=setup
    with c.app.state.test_maker() as db: db.add(TravelLedgerMember(ledger_id=bid,user_id='ub',role='editor',status='accepted'));db.commit()
    user['id']='ub'
    def demoted(*a):
        with c.app.state.test_maker() as db: db.get(TravelLedgerMember,(bid,'ub')).role='viewer';db.commit()
        return ScreenshotReading(items=[ScreenshotItem(name='早餐',amount='25.00')]),[]
    monkeypatch.setattr(shot,'extract_screenshot',demoted)
    assert c.post(f'/api/ledger/{bid}/screenshot-draft',json=image).status_code==403
