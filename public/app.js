import {chart} from './chart.js'
const plot = chart(document.getElementById('chart'),document.getElementById('ohlc'))
const $ = id => document.getElementById(id)
const json = value => JSON.stringify(value, null, 2)
const price = value => value.toLocaleString('en-US', {maximumFractionDigits: 8})
let source, active

async function history(coin, controller) {
  const url = '/api/history?coin=' + coin
  try {
    const response = await fetch(url, {signal: controller.signal})
    if (!response.ok) throw new Error()
    const rows = await response.json()
    if (active !== controller) return
    $('historyStatus').textContent = 'GET ' + url + (rows.length ? '' : ' · 暂无记录')
    $('history').replaceChildren()
    for (const row of rows) {
      const tr = $('history').insertRow()
      tr.insertCell().textContent = new Date(row.time).toLocaleTimeString()
      for (const key of ['bid','ask','mid','spread']) tr.insertCell().textContent = price(row[key])
    }
  } catch {
    if (active === controller) $('historyStatus').textContent = '历史记录读取失败'
  }
}

function render({request, data, mid, spread: gap}, coin) {
  $('request').textContent = json(source ? [
    {method:'subscribe',subscription:request},
    {method:'subscribe',subscription:{type:'candle',coin,interval:$('interval').value}}
  ] : request)
  const [bids, asks] = data.levels
  $('mid').textContent = '$' + price(mid)
  $('sample').textContent = json({ '买一 levels[0][0]': bids[0], '卖一 levels[1][0]': asks[0] })
  $('raw').textContent = json(data)
  const book = $('book')
  book.replaceChildren()
  function add(side, levels) {
    for (const {px, sz, n} of levels) {
      const row = book.insertRow()
      row.className = side
      row.insertCell().textContent = (side === 'ask' ? '卖 ' : '买 ') + price(Number(px))
      row.insertCell().textContent = sz
      row.insertCell().textContent = n
    }
  }
  // 卖一放在价差上方，买一放在价差下方。
  add('ask', asks.slice(0, 5).reverse())
  const spread = book.insertRow().insertCell()
  spread.colSpan = 3
  spread.id = 'spread'
  spread.textContent = '买卖价差  $' + price(gap)
  add('bid', bids.slice(0, 5))
  $('status').className = ''
  $('status').textContent = coin + ' 快照时间 · ' + new Date(data.time).toLocaleString()
}

function stop() {
  source?.close()
  source = null
  active?.abort()
  active = null
  $('refresh').disabled = false
}

function live() {
  stop()
  const coin = $('coin').value
  const interval = $('interval').value
  const url = '/api/stream?coin=' + coin + '&interval=' + interval
  const stream = source = new EventSource(url)
  const controller = active = new AbortController()
  $('local').textContent = 'GET ' + url + ' · SSE'
  $('upstream').textContent = 'WebSocket  wss://api.hyperliquid.xyz/ws'
  $('status').textContent = '正在连接 ' + coin + '…'
  $('note').textContent = '正在加载历史 K 线…'
  function on(type, handler) {
    stream.addEventListener(type, event => {
      if (source === stream) handler(JSON.parse(event.data))
    })
  }
  on('book', book => render(book,coin))
  on('saved', () => history(coin, controller))
  on('candle', c => plot([c]))
  on('snapshot', rows => {
    plot(rows)
    $('note').textContent = '绿涨红跌 · 移动指针查看开高低收 · 最新一根可能尚未收盘'
  })
  on('warning', message => { $('note').textContent = message })
  stream.onerror = () => {
    if (source !== stream) return
    $('status').className = 'error'
    $('status').textContent = stream.readyState === EventSource.CLOSED ?
      '连接已关闭，请重新开启实时行情' : '实时行情中断，正在重连…'
    $('note').textContent = '数据暂停更新'
  }
}

async function load() {
  stop()
  $('auto').checked = false
  $('request').textContent = json({type:'l2Book',coin:$('coin').value})
  $('note').textContent = 'K 线已暂停 · 开启实时行情可恢复'
  $('upstream').textContent = 'POST https://api.hyperliquid.xyz/info'
  const controller = active = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 10000)
  const coin = $('coin').value
  const url = '/api/book?coin=' + coin
  $('local').textContent = 'GET ' + url
  $('size').textContent = '数量（' + coin + '）'
  $('refresh').disabled = true
  try {
    const response = await fetch(url, {signal: controller.signal})
    if (!response.ok) throw new Error('HTTP ' + response.status)
    const data = await response.json()
    if (active === controller) render(data, coin)
  } catch (error) {
    if (active !== controller) return
    $('auto').checked = false
    $('status').className = 'error'
    $('status').textContent = '获取失败（' + (controller.signal.aborted ? '超时' : error.message) +
      '），已暂停。' + ($('book').rows.length ? '当前显示上一次快照。' : '') + '请手动重试。'
  } finally {
    if (active === controller) await history(coin, controller)
    clearTimeout(timeout)
    if (active === controller) {
      active = null
      $('refresh').disabled = false
    }
  }
}

function switchMarket() {
  plot(null)
  $('chartTitle').textContent = $('coin').value + ' · 成交价 K 线'
  $('size').textContent = '数量（' + $('coin').value + '）'
  $('mid').textContent = '—'
  $('book').replaceChildren()
  $('history').replaceChildren()
  $('historyStatus').textContent = $('request').textContent = $('raw').textContent = ''
  $('sample').textContent = $('status').textContent = '正在获取快照…'
  $('status').className = ''
  if ($('auto').checked) live()
  else load()
}
$('coin').onchange = switchMarket
$('auto').onchange = () => {
  if ($('auto').checked) live()
  else {
    stop()
    $('status').textContent = '已暂停 · 保留上次数据'
    $('note').textContent = 'K 线已暂停'
  }
}
$('interval').onchange = () => {
  plot(null)
  if ($('auto').checked) live()
  else $('ohlc').textContent = '开启实时行情加载新周期'
}
$('refresh').onclick = load
switchMarket()
