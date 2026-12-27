const $ = id => document.getElementById(id)
const format = value => Number(value).toLocaleString('en-US',{maximumFractionDigits:10})
const address = $('address')
let active

function status(message, error = false) {
  $('status').textContent = message
  $('status').className = error ? 'error' : ''
}

function reset() {
  active?.abort()
  active = null
  $('submit').disabled = false
  $('results').hidden = true
  status('')
}

function showPnl(element, value) {
  element.textContent = (value > 0 ? '+' : '') + format(value)
  element.className = value > 0 ? 'gain' : value < 0 ? 'loss' : ''
}

function display(user, data) {
  const positions = data.assetPositions.map(row => row.position).filter(p => +p.szi !== 0)
  $('value').textContent = format(data.marginSummary.accountValue)
  $('used').textContent = format(data.marginSummary.totalMarginUsed)
  showPnl($('pnl'), positions.reduce((sum,p) => sum + Number(p.unrealizedPnl),0))
  $('count').textContent = positions.length ? '当前持仓 · ' + positions.length : '默认永续市场暂无持仓'
  $('positions').hidden = !positions.length
  $('rows').replaceChildren()
  for (const p of positions) {
    const row = $('rows').insertRow()
    row.insertCell().textContent = p.coin
    const side = row.insertCell()
    side.textContent = +p.szi > 0 ? '多' : '空'
    side.className = +p.szi > 0 ? 'gain' : 'loss'
    row.insertCell().textContent = format(Math.abs(+p.szi))
    row.insertCell().textContent = (p.leverage.type === 'cross' ? '全仓 ' : '逐仓 ') + p.leverage.value + '×'
    row.insertCell().textContent = format(p.entryPx)
    showPnl(row.insertCell(), Number(p.unrealizedPnl))
    row.insertCell().textContent = p.liquidationPx === null ? '—' : format(p.liquidationPx)
  }
  $('request').textContent = JSON.stringify({type:'clearinghouseState',user},null,2)
  $('raw').textContent = JSON.stringify(data,null,2)
  status(user + ' · ' + new Date(data.time).toLocaleString())
  $('results').hidden = false
}

address.oninput = reset
$('example').onclick = () => {
  address.value = '0x010461c14e146ac35fe42271bdc1134ee31c703a'
  $('lookup').requestSubmit()
}
$('lookup').onsubmit = async event => {
  event.preventDefault()
  reset()
  const user = address.value.trim()
  if (!/^0x[0-9a-fA-F]{40}$/.test(user)) return status('请输入 0x 加 40 个十六进制字符的公开地址',true)
  const controller = active = new AbortController()
  $('submit').disabled = true
  status('正在查询主网…')
  try {
    const response = await fetch('/api/account?user=' + user, {signal:controller.signal})
    const data = await response.json()
    if (controller !== active) return
    if (!response.ok) return status(data.error,true)
    display(user,data)
  } catch {
    if (controller === active) status('暂时无法读取账户数据，请重试',true)
  } finally {
    if (controller === active) {
      $('submit').disabled = false
      active = null
    }
  }
}
