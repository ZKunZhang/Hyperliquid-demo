import {feed} from './copy-feed.js'
import {buildSync} from 'esbuild'
import {getAccount} from './account.js'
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

const trade = buildSync({
  entryPoints:['public/trade.js'], bundle:true, format:'esm', write:false,
  external:['./ethers.js']
}).outputFiles[0].contents
const files = new Map([
  ['/copy', ['text/html',readFileSync('public/copy.html')]],
  ['/copy.js', ['text/javascript',readFileSync('public/copy.js')]],
  ['/simulator.js', ['text/javascript',readFileSync('public/simulator.js')]],
  ['/trade', ['text/html', readFileSync('public/trade.html')]],
  ['/trade.js', ['text/javascript', trade]],
  ['/providers.js', ['text/javascript', readFileSync('public/providers.js')]],
  ['/account', ['text/html', readFileSync('public/account.html')]],
  ['/ethers.js', ['text/javascript', readFileSync('node_modules/ethers/dist/ethers.min.js')]],
  ['/wallet.js', ['text/javascript', readFileSync('public/wallet.js')]],
  ['/account.js', ['text/javascript', readFileSync('public/account.js')]],
  ['/style.css', ['text/css', readFileSync('public/style.css')]],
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
      if (pathname === '/copy') {
        res.setHeader('Content-Security-Policy', "default-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
      }
      if (pathname === '/trade') {
        res.setHeader('Content-Security-Policy', "default-src 'self'; connect-src https://api.hyperliquid-testnet.xyz; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
      }
      const [type, content] = files.get(pathname)
      res.writeHead(200, {'Content-Type': type + '; charset=utf-8'})
      return res.end(content)
    }
    if (pathname === '/api/copy') {
      const user = searchParams.get('user')
      const after = searchParams.get('after')
      if (!/^0x[0-9a-fA-F]{40}$/.test(user)) return json(400,{error:'钱包地址格式无效'})
      try {
        return json(200,await feed(user,after))
      } catch (error) {
        if (error.status===429) return json(429,{error:'请求过于频繁，请稍后重试'})
        return json(error.name==='TimeoutError'?504:502,{error:'行情或成交读取失败'})
      }
    }
    if (pathname === '/api/account') {
      const user = searchParams.get('user')
      if (!/^0x[0-9a-fA-F]{40}$/.test(user)) return json(400, {error:'请输入 0x 开头的 42 位钱包地址'})
      try {
        const data = await getAccount(user)
        return json(200, data)
      } catch (error) {
        if (error.name === 'TimeoutError') return json(504, {error:'账户查询超时，请重试'})
        if (error.status === 429) return json(429, {error:'请求过于频繁，请稍后重试'})
        return json(502, {error:'未能取得有效的账户数据，请稍后重试'})
      }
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
