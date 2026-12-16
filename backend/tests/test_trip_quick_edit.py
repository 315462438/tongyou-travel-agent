"""直接编辑/草稿确认的 API 回归，不访问生产库或模型。"""
import pytest
from tests.test_trip_collab import client  # noqa: F401
from app.api import trip_quick_api as quick
from app.agent.trip_quick import QuickExtraction, QuickItem, explicit_times, extract_quick_plan
from app.db.models import TravelTripMember


@pytest.fixture()
def setup(client, monkeypatch):
    c, current = client
    c.app.include_router(quick.router)
    tid = c.post('/api/trips', json={'title': '武汉周末', 'destination': '武汉', 'days': 3}).json()['id']
    stop = c.post(f'/api/trips/{tid}/stops', json={'name': '黄鹤楼', 'day': 1, 'location': '114.3,30.5', 'start_time': '09:00', 'note': '旧备注'}).json()
    with c.app.state.test_maker() as db:
        db.add(TravelTripMember(trip_id=tid, user_id='ub', role='editor', status='accepted'))
        db.commit()
    monkeypatch.setattr(quick, 'get_llm', lambda: object())
    monkeypatch.setattr(quick, 'extract_quick_plan', lambda *a, **kw: QuickExtraction(items=[QuickItem(name='东湖', day=1, note='下午')]))
    return c, current, tid, stop


def test_stale_same_field_conflicts_but_different_fields_merge(setup):
    c, current, tid, stop = setup
    path = f'/api/trips/{tid}/stops/{stop["id"]}'
    assert c.patch(path, json={'start_time': '10:00', 'expected': {'start_time': '09:00'}}).status_code == 200
    current['id'] = 'ub'
    conflict = c.patch(path, json={'start_time': '11:00', 'expected': {'start_time': '09:00'}})
    assert conflict.status_code == 409
    assert conflict.json()['detail']['current']['start_time'] == '10:00'
    merged = c.patch(path, json={'note': '同伴备注', 'expected': {'note': '旧备注'}}).json()
    assert merged['note'] == '同伴备注' and merged['start_time'] == '10:00'


def test_undo_only_changes_own_fields_and_rejects_subsequent_edit(setup):
    c, _, tid, stop = setup
    path = f'/api/trips/{tid}/stops/{stop["id"]}'
    c.patch(path, json={'note': '新备注', 'expected': {'note': '旧备注'}})
    c.patch(path, json={'start_time': '12:00'})  # 已发布旧客户端仍兼容
    undone = c.patch(path, json={'note': '旧备注', 'expected': {'note': '新备注'}})
    assert undone.status_code == 200 and undone.json()['start_time'] == '12:00'
    c.patch(path, json={'note': '另一个人的备注'})
    assert c.patch(path, json={'note': '新备注', 'expected': {'note': '旧备注'}}).status_code == 409


def test_rename_undo_restores_original_coordinates_without_overwriting_new_location(setup):
    c, _, tid, stop = setup
    path = f'/api/trips/{tid}/stops/{stop["id"]}'
    c.patch(path, json={'name': '黄鹤楼公园', 'expected': {'name': '黄鹤楼', 'location': '114.3,30.5'}})
    restored = c.patch(path, json={'name': '黄鹤楼', 'location': '114.3,30.5', 'expected': {'name': '黄鹤楼公园', 'location': ''}})
    assert restored.status_code == 200 and restored.json()['location'] == '114.3,30.5'
    assert c.patch(path, json={'name': '原名', 'location': '', 'expected': {'name': '黄鹤楼', 'location': ''}}).status_code == 409


@pytest.mark.parametrize('body', [
    {'name': ' ', 'expected': {'name': '黄鹤楼'}},
    {'start_time': '25:00', 'expected': {'start_time': '09:00'}},
    {'day': 4, 'expected': {'day': 1}},
    {'note': 'x', 'expected': {'trip_id': 'bad'}},
    {'note': 'x', 'expected': {}},
])
def test_inline_validation_leaves_trip_intact(setup, body):
    c, _, tid, stop = setup
    assert c.patch(f'/api/trips/{tid}/stops/{stop["id"]}', json=body).status_code == 400
    assert c.get(f'/api/trips/{tid}').json()['stops'][0]['name'] == '黄鹤楼'


def _draft(c, tid):
    response = c.post(f'/api/trips/{tid}/quick-plan', json={'text': '下午去东湖', 'day': 1})
    assert response.status_code == 200, response.text
    return response.json()


def test_draft_is_private_and_does_not_write_stops_or_enter_old_proposals(setup):
    c, current, tid, _ = setup
    draft = _draft(c, tid)
    assert len(c.get(f'/api/trips/{tid}').json()['stops']) == 1
    assert c.get(f'/api/trips/{tid}/suggestions').json() == []
    assert c.post(f'/api/trips/{tid}/suggestions/{draft["id"]}/apply').status_code == 404
    current['id'] = 'ub'
    assert c.post(f'/api/trips/{tid}/quick-plan/{draft["id"]}/apply', json={'items': draft['items']}).status_code == 404
    current['id'] = 'uc'
    assert c.post(f'/api/trips/{tid}/quick-plan', json={'text': '东湖', 'day': 1}).status_code == 404
    assert c.post(f'/api/trips/{tid}/quick-plan/{draft["id"]}/apply', json={'items': draft['items']}).status_code == 404


def test_batch_confirmation_is_atomic_and_idempotent(setup):
    c, _, tid, _ = setup
    draft = _draft(c, tid)
    path = f'/api/trips/{tid}/quick-plan/{draft["id"]}/apply'
    items = [{'name': '东湖', 'day': 2, 'start_time': '14:00', 'note': '慢慢走'}, {'name': '江滩', 'day': 3}]
    result = c.post(path, json={'items': items})
    assert result.status_code == 200, result.text
    assert result.json()['replayed'] is False
    again = c.post(path, json={'items': items})
    assert again.json()['replayed'] is True and again.json()['stops'] == result.json()['stops']
    assert len(c.get(f'/api/trips/{tid}').json()['stops']) == 3
    items[0]['name'] = '重试时改了名字'
    assert c.post(path, json={'items': items}).status_code == 409
    assert c.get(f'/api/trips/{tid}/suggestions').json() == []


@pytest.mark.parametrize('items', [[], [{'name': ' ', 'day': 1}], [{'name': '东湖', 'day': None}], [{'name': '东湖', 'day': 1, 'start_time': '下午'}], [{'name': '东湖', 'day': 1}, {'name': '江滩', 'day': 4}]])
def test_invalid_confirmation_never_partially_writes(setup, items):
    c, _, tid, _ = setup
    draft = _draft(c, tid)
    assert c.post(f'/api/trips/{tid}/quick-plan/{draft["id"]}/apply', json={'items': items}).status_code in (400, 422)
    assert len(c.get(f'/api/trips/{tid}').json()['stops']) == 1


def test_draft_cannot_be_applied_to_another_trip(setup):
    c, _, tid, _ = setup
    draft = _draft(c, tid)
    other = c.post('/api/trips', json={'title': '其他行程'}).json()['id']
    assert c.post(f'/api/trips/{other}/quick-plan/{draft["id"]}/apply', json={'items': draft['items']}).status_code == 404


def test_membership_is_rechecked_after_model_returns(setup, monkeypatch):
    c, current, tid, _ = setup
    current['id'] = 'ub'
    def remove_then_return(*args, **kwargs):
        with c.app.state.test_maker() as db:
            db.delete(db.get(TravelTripMember, (tid, 'ub')))
            db.commit()
        return QuickExtraction(items=[QuickItem(name='东湖', day=1)])
    monkeypatch.setattr(quick, 'extract_quick_plan', remove_then_return)
    assert c.post(f'/api/trips/{tid}/quick-plan', json={'text': '东湖', 'day': 1}).status_code == 404


def test_model_failure_and_empty_extraction_have_actionable_errors(setup, monkeypatch):
    c, _, tid, _ = setup
    def fail(*args, **kwargs):
        raise RuntimeError('secret backend details')
    monkeypatch.setattr(quick, 'extract_quick_plan', fail)
    failed = c.post(f'/api/trips/{tid}/quick-plan', json={'text': '东湖', 'day': 1})
    assert failed.status_code == 502 and 'secret' not in failed.text
    monkeypatch.setattr(quick, 'extract_quick_plan', lambda *a, **kw: QuickExtraction())
    assert c.post(f'/api/trips/{tid}/quick-plan', json={'text': '把时间改一下', 'day': 1}).status_code == 422


def test_vague_periods_do_not_create_precise_times():
    class LLM:
        def parse(self, *args, **kwargs):
            return QuickExtraction(items=[QuickItem(name='东湖', day=99, start_time='14:00', note='下午')])
    result = extract_quick_plan(LLM(), '下午去东湖', days=3, selected_day=1, start_date='', destination='武汉')
    assert result.items[0].day is None and result.items[0].start_time == ''
    assert explicit_times('上午9点半，下午2点，18:40，25:99') == {'09:30', '14:00', '18:40'}
