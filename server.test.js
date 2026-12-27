import {validAccount} from './account.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {once} from 'node:events'

async function start(t) {
  const child = spawn(process.execPath, ['server.js'], {
    env: {...process.env, PORT:'0', DB_PATH:':memory:'},
    stdio:['ignore','pipe','inherit']
  })
  t.after(() => child.kill())
  const [line] = await once(child.stdout, 'data')
  const url = line.toString().trim()
  return url
}

test('账户查询校验地址，区分真实响应和缺失数据', async t => {
  const url = await start(t)
  const get = user => fetch(url + '/api/account?user=' + user)
  for (const user of ['', '0x123', '0x'+'g'.repeat(40), '0x'+'1'.repeat(64)]) {
    assert.equal((await get(user)).status,400)
  }
  assert.equal((await fetch(url+'/api/account',{method:'POST'})).status,405)
  const r = await get('0x010461c14e146ac35fe42271bdc1134ee31c703a')
  assert.equal(r.status,200)
  assert.equal(r.headers.get('cache-control'),'no-store')
  const data = await r.json()
  assert.ok(Array.isArray(data.assetPositions))
  assert.ok(!validAccount({...data,assetPositions:null}))
  assert.ok(!validAccount({...data,marginSummary:{}}))
  assert.ok(!validAccount({...data,assetPositions:[{position:{coin:'BTC'}}]}))
  for (const {position} of data.assetPositions) {
    assert.ok(Number.isFinite(parseFloat(position.unrealizedPnl)))
    assert.ok(position.liquidationPx === null || Number.isFinite(parseFloat(position.liquidationPx)))
  }
})

test('本地路由、真实 BTC 盘口、ETH 实时行情及 SQLite 记录', async t => {
  const url = await start(t)
  const get = path => fetch(url + path)
  assert.equal((await get('/api/book?coin=XYZ')).status, 400)
  assert.equal((await get('/api/stream?coin=BTC&interval=bad')).status,400)
  assert.equal((await get('/lab.sqlite')).status, 404)
  assert.equal((await fetch(url+'/api/book?coin=BTC',{method:'POST'})).status, 405)
  const history = async coin => (await get('/api/history?coin='+coin)).json()
  assert.deepEqual(await history('BTC'), [])
  const response = await get('/api/book?coin=BTC')
  assert.equal(response.status, 200)
  const {data,mid,spread} = await response.json()
  assert.equal(data.coin, 'BTC')
  const [bid,ask] = data.levels.map(side=>Number(side[0].px))
  assert.ok(ask >= bid && bid > 0)
  assert.equal(mid,(Math.round(bid*1e7)+Math.round(ask*1e7))/2e7)
  assert.equal(spread,(Math.round(ask*1e7)-Math.round(bid*1e7))/1e7)
  assert.deepEqual(await history('BTC'), [{coin:'BTC',time:data.time,bid,ask,mid,spread}])
  assert.deepEqual(await history('ETH'), [])
  const controller = new AbortController()
  t.after(() => controller.abort())
  const stream = await fetch(url+'/api/stream?coin=ETH&interval=5m', {
    signal:AbortSignal.any([controller.signal,AbortSignal.timeout(60000)])
  })
  assert.match(stream.headers.get('content-type'),/text\/event-stream/)
  let buffer = ''
  const received = new Set()
  for await (const chunk of stream.body.pipeThrough(new TextDecoderStream())) {
    buffer += chunk
    const messages = buffer.split('\n\n')
    buffer = messages.pop()
    for (const message of messages) {
      if (!message.startsWith('event: ')) continue
      const [name,raw] = message.split('\ndata: ')
      const payload = JSON.parse(raw)
      received.add(name.slice(7))
      if (name === 'event: book') assert.equal(payload.data.coin,'ETH')
      if (name === 'event: snapshot') assert.ok(payload.length > 1 && payload.every(c=>c.s==='ETH' && c.i==='5m'))
      if (name === 'event: candle') assert.equal(payload.i,'5m')
    }
    if (['book','snapshot','candle','saved'].every(key=>received.has(key))) break
  }
  for (const type of ['book','snapshot','candle','saved']) assert.ok(received.has(type), '缺少事件 ' + type)
  assert.equal((await history('ETH'))[0].coin,'ETH')
})

import {merge} from './public/chart.js'
import {validCandle} from './stream.js'

test('历史和实时 K 线按时间去重、排序，旧快照不能覆盖更多成交', () => {
  const bar = {s:'BTC',i:'1m',t:60000,n:3,o:'100',h:'102',l:'99',c:'101'}
  assert.ok(validCandle(bar,'BTC','1m'))
  assert.ok(!validCandle({...bar,h:'98'},'BTC','1m'))
  assert.ok(!validCandle(bar,'ETH','1m'))
  const before = {...bar,t:0}
  const newer = {...bar,n:4,c:'102'}
  assert.deepEqual(merge([newer],[bar,before]),[before,newer])
  assert.deepEqual(merge([bar],[newer]),[newer])
  const bars = Array.from({length:81},(_,i)=>({...bar,t:i*60000}))
  assert.deepEqual(merge([],bars),bars.slice(1))
})
