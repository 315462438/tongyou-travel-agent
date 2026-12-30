import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { pollWhileVisible } from '../src/visiblePoll.ts'

function fakeDoc() {
  const handlers = new Set()
  return { hidden: false, addEventListener: (_, f) => handlers.add(f), removeEventListener: (_, f) => handlers.delete(f),
    show(visible) { this.hidden = !visible; handlers.forEach(f => f()) }, handlers }
}

test('polling pauses while hidden, catches up at once when shown, and stops cleanly', t => {
  t.mock.timers.enable({ apis: ['setInterval'] })
  const doc = fakeDoc(); let runs = 0
  const stop = pollWhileVisible(() => { runs++ }, 1000, doc)
  t.mock.timers.tick(2000); assert.equal(runs, 2)
  doc.show(false); t.mock.timers.tick(5000); assert.equal(runs, 2)
  doc.show(true); assert.equal(runs, 3)
  t.mock.timers.tick(1000); assert.equal(runs, 4)
  stop(); t.mock.timers.tick(5000); doc.show(true)
  assert.equal(runs, 4); assert.equal(doc.handlers.size, 0)
})

test('trip board: only the timer asks for "changed since", and its polls all pause in the background', () => {
  const trips = readFileSync(new URL('../src/pages/Trips.tsx', import.meta.url), 'utf8')
  assert.match(trips, /pollWhileVisible\(\(\) => \{ void load\(true\) \}, 2500\)/)
  assert.equal(trips.match(/load\(true\)/g).length, 1)
  assert.match(trips, /if \(data\.unchanged && data\.updated_at !== updatedRef\.current\) return/)
  assert.doesNotMatch(trips, /setInterval\((loadChat|check|load),/)
})

test('sending a chat message never advances the incremental cursor locally', () => {
  // 本地追加会让自己这条成为 after 游标，同伴比它早、还没拉到的消息就永远漏掉
  const trips = readFileSync(new URL('../src/pages/Trips.tsx', import.meta.url), 'utf8')
  const chat = trips.slice(trips.indexOf('function TripChat('), trips.indexOf('function TripBoard('))
  assert.equal(chat.match(/messagesRef\.current = next/g).length, chat.match(/setMessages\(next\)/g).length)
  const send = chat.slice(chat.indexOf("body: JSON.stringify({ content })"))
  assert.match(send.slice(0, 700), /await loadChat\(\)/)
})

test('unread notifications keep polling in the background: the tab title badge exists for people who switched away', () => {
  const hook = readFileSync(new URL('../src/hooks/useNotificationUnread.ts', import.meta.url), 'utf8')
  assert.doesNotMatch(hook, /pollWhileVisible|document\.hidden/)
})
