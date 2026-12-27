const $ = id => document.getElementById(id)
const json = value => JSON.stringify(value, null, 2)
const price = value => value.toLocaleString('en-US', {maximumFractionDigits: 8})
let timer, active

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
  $('request').textContent = json(request)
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

function schedule() {
  clearTimeout(timer)
  if ($('auto').checked && !active) timer = setTimeout(load, 3000)
}

async function load() {
  clearTimeout(timer)
  active?.abort()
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
      schedule()
    }
  }
}

function switchMarket() {
  $('mid').textContent = '—'
  $('book').replaceChildren()
  $('history').replaceChildren()
  $('historyStatus').textContent = $('request').textContent = $('raw').textContent = ''
  $('sample').textContent = $('status').textContent = '正在获取快照…'
  $('status').className = ''
  load()
}
$('coin').onchange = switchMarket
$('auto').onchange = schedule
$('refresh').onclick = load
switchMarket()
