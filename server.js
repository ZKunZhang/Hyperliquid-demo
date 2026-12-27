import {stream} from './stream.js'
import {createServer} from 'node:http'
import {readFileSync} from 'node:fs'
import {DatabaseSync} from 'node:sqlite'

const db = new DatabaseSync(process.env.DB_PATH || 'lab.sqlite')
db.exec(`CREATE TABLE IF NOT EXISTS snapshots(
  coin TEXT, time INTEGER, bid REAL, ask REAL, mid REAL, spread REAL,
  PRIMARY KEY(coin, time)
)`)
const save = db.prepare('INSERT OR IGNORE INTO snapshots VALUES (?, ?, ?, ?, ?, ?)')
const recent = db.prepare('SELECT * FROM snapshots WHERE coin=? ORDER BY time DESC LIMIT 10')
const prune = db.prepare(`DELETE FROM snapshots WHERE coin=? AND time <
  (SELECT time FROM snapshots WHERE coin=? ORDER BY time DESC LIMIT 1 OFFSET 999)`)

async function getBook(coin) {
  const request = {type: 'l2Book', coin}
  const response = await fetch('https://api.hyperliquid.xyz/info', {
    method: 'POST', headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(request), signal: AbortSignal.timeout(8000)
  })
  if (!response.ok) throw new Error('Hyperliquid HTTP ' + response.status)
  return parseBook(await response.json(), coin)
}

function parseBook(data, coin) {
  const request = {type: 'l2Book', coin}
  const valid = n => Number.isFinite(Number(n)) && Number(n) > 0
  if (data?.coin !== coin || !Number.isSafeInteger(data.time) ||
      !Array.isArray(data.levels) || data.levels.length !== 2 ||
      !data.levels.every(side => Array.isArray(side) && side.length &&
        side.every(l => valid(l.px) && valid(l.sz) && Number.isInteger(l.n)))) {
    throw new Error('Invalid order book')
  }
  const bid = Number(data.levels[0][0].px)
  const ask = Number(data.levels[1][0].px)
  const mid = Number(((bid + ask) / 2).toFixed(8))
  const spread = Number((ask - bid).toFixed(8))
  return {request, data, bid, ask, mid, spread}
}

function persist(book) {
  const {coin,time} = book.data
  save.run(coin,time,book.bid,book.ask,book.mid,book.spread)
  prune.run(coin,coin)
}

const files = new Map([
  ['/', ['text/html', readFileSync('public/index.html')]],
  ['/chart.js', ['text/javascript', readFileSync('public/chart.js')]],
  ['/app.js', ['text/javascript', readFileSync('public/app.js')]]
])
createServer(async (req, res) => {
  function json(status, value) {
    res.writeHead(status, {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'})
    res.end(JSON.stringify(value))
  }
  try {
    const {pathname, searchParams} = new URL(req.url, 'http://localhost')
    if (req.method !== 'GET') return json(405, {error:'仅支持 GET'})
    if (files.has(pathname)) {
      const [type, content] = files.get(pathname)
      res.writeHead(200, {'Content-Type': type + '; charset=utf-8'})
      return res.end(content)
    }
    if (!['/api/book','/api/history','/api/stream'].includes(pathname)) return json(404, {error:'未知路径'})
    const coin = searchParams.get('coin')
    if (!['BTC','ETH','SOL'].includes(coin)) return json(400, {error:'仅支持 BTC、ETH、SOL'})
    if (pathname === '/api/history') return json(200, recent.all(coin))
    if (pathname === '/api/stream') return stream(res,coin,searchParams.get('interval'),parseBook,persist)
    let book
    try {
      book = await getBook(coin)
    } catch (error) {
      console.error(error)
      return json(error.name === 'TimeoutError' ? 504 : 502, {error:'无法取得有效盘口'})
    }
    persist(book)
    json(200, book)
  } catch (error) {
    console.error(error)
    json(500, {error:'本地服务异常'})
  }
}).listen(Number(process.env.PORT || 5173), '127.0.0.1', function () {
  console.log('http://127.0.0.1:' + this.address().port)
})
