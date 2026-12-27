import test from 'node:test'
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {once} from 'node:events'

test('本地路由、真实 BTC 盘口及 SQLite 记录', async t => {
  const child = spawn(process.execPath, ['server.js'], {
    env: {...process.env, PORT:'0', DB_PATH:':memory:'},
    stdio:['ignore','pipe','inherit']
  })
  t.after(() => child.kill())
  const [line] = await once(child.stdout, 'data')
  const url = line.toString().trim()
  const get = path => fetch(url + path)
  assert.equal((await get('/api/book?coin=XYZ')).status, 400)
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
})
