import {TypedDataEncoder,verifyTypedData} from './ethers.js'
import {signL1Action, createL1ActionHash} from '@nktkas/hyperliquid/signing'
import {discover} from './providers.js'
import {order, leverage, cancel, outcome} from './actions.js'

const $ = id => document.getElementById(id)
const endpoint = 'https://api.hyperliquid-testnet.xyz/'
let session, snapshot, reading, pending, sending = false
const buttons = new Map()

async function post(path, body, signal) {
  const response = await fetch(endpoint+path,{
    method:'POST', redirect:'error', credentials:'omit',
    headers:{'Content-Type':'application/json'}, body:JSON.stringify(body),
    signal:AbortSignal.any([signal,AbortSignal.timeout(12000)])
  })
  if (!response.ok) throw Error('HTTP '+response.status)
  return response.json()
}

function controls() {
  const locked = sending || !!pending
  const ready = !locked && !!snapshot?.user
  for (const id of ['apply','buy','sell']) $(id).disabled = !ready
  $('closePosition').disabled = !ready || !snapshot?.position
  for (const button of $('orders').querySelectorAll('button')) button.disabled = !ready
  $('coin').disabled = $('refresh').disabled = locked
  for (const button of buttons.values()) button.disabled = !!session || locked
}

function receipt(message, body) {
  $('result').textContent = message
  $('receipt').hidden = !body
  $('receipt').textContent = body ? JSON.stringify(body,null,2) : ''
}

function clearInputs() {
  for (const id of ['price','size','exitPrice','leverage']) $(id).value = ''
  receipt('尚未提交')
}

async function refresh() {
  reading?.abort()
  const controller = reading = new AbortController()
  const info = data => post('info',data,controller.signal)
  const coin = $('coin').value
  const user = session?.user
  snapshot = null
  for (const id of ['orders','balance','current','quote','rules','position']) $(id).textContent = '—'
  $('status').textContent = '正在查询测试网…'
  controls()
  try {
    const [meta,book,state,orders,active] = await Promise.all([
      info({type:'meta'}),info({type:'l2Book',coin}),
      ...(user ? [info({type:'clearinghouseState',user}),info({type:'openOrders',user}),
        info({type:'activeAssetData',user,coin})] : [])
    ])
    if (controller !== reading) return
    const asset = meta.universe.findIndex(m=>m.name===coin)
    const market = {...meta.universe[asset],asset}
    if (asset < 0 || market.isDelisted || !Number.isInteger(market.szDecimals) ||
        !Number.isInteger(market.maxLeverage) || book.coin !== coin) throw Error('合约信息无效')
    $('quote').textContent = '买一 '+(book.levels[0][0]?.px ?? '—')+' · 卖一 '+(book.levels[1][0]?.px ?? '—')
    $('rules').textContent = '资产编号 '+asset+' · 数量最多 '+market.szDecimals+' 位小数 · 最高 '+market.maxLeverage+'×'
    if (user) {
      if (active.coin!==coin || active.user.toLowerCase()!==user.toLowerCase() ||
          !['cross','isolated'].includes(active.leverage.type) || !Number.isInteger(active.leverage.value) ||
          !Array.isArray(orders) || !Array.isArray(state.assetPositions) ||
          !Number.isFinite(parseFloat(state.marginSummary.accountValue))) throw Error('账户数据无效')
      const position = state.assetPositions.find(r=>r.position.coin===coin && +r.position.szi!==0)?.position
      if (position && !/^-?\d+(\.\d+)?$/.test(position.szi)) throw Error('持仓数据无效')
      $('position').textContent = position ? coin+' · '+(+position.szi>0?'多':'空')+' '+position.szi.replace('-','')+' · 开仓均价 '+position.entryPx : coin+' 暂无持仓'
      $('balance').textContent = '合约账户价值 '+state.marginSummary.accountValue+' USD'
      $('mode').value = active.leverage.type
      $('leverage').value = active.leverage.value
      $('current').textContent = '当前 '+(active.leverage.type==='cross'?'全仓':'逐仓')+' '+active.leverage.value+'×'
      $('orders').replaceChildren()
      for (const o of orders.filter(o=>o.coin===coin)) {
        if (!['B','A'].includes(o.side) || !Number.isSafeInteger(o.oid)) throw Error('挂单数据无效')
        const row = document.createElement('div')
        row.className = 'line'
        row.textContent = '#' + o.oid + (o.side==='B'?' 买入 ':' 卖出 ')+o.sz+' @ '+o.limitPx
        const button = document.createElement('button')
        button.textContent = '撤单'
        button.onclick = () => review(()=>cancel(market,o.oid),'撤销订单 #'+o.oid)
        row.append(button)
        $('orders').append(row)
      }
      if (!$('orders').childElementCount) $('orders').textContent = '暂无挂单'
      snapshot = {market,user,position}
    }
    $('status').textContent = coin+' · 测试网快照 '+new Date(book.time).toLocaleString()+(user?'':' · 连接钱包后可操作')
  } catch (error) {
    if (reading===controller) $('status').textContent = '查询失败，请刷新 · '+error.message
  } finally {
    if (reading===controller) controls()
  }
}

function invalidate() {
  pending = null
  $('review').close()
  clearInputs()
  refresh()
}

function disconnect() {
  const old = session
  session = null
  old.provider.removeListener('accountsChanged',old.change)
  old.provider.removeListener('disconnect',old.lost)
  $('disconnect').hidden = true
  $('connection').textContent = '本页已断开。已发送的指令不会被撤回。'
  invalidate()
}

async function connect(provider,name) {
  if (session || sending) return
  const current = session = {provider}
  current.lost = () => { if (session===current) disconnect() }
  current.change = accounts => {
    if (session!==current) return
    if (!current.approved) { current.latest = accounts; return }
    if (!Array.isArray(accounts) || !/^0x[0-9a-f]{40}$/i.test(accounts[0])) return disconnect()
    current.user = accounts[0]
    $('connection').textContent = name+' · '+current.user
    invalidate()
  }
  $('disconnect').hidden = false
  $('connection').textContent = '等待连接…'
  controls()
  try {
    provider.on('accountsChanged',current.change)
    provider.on('disconnect',current.lost)
    const accounts = await provider.request({method:'eth_requestAccounts'})
    current.approved = true
    current.change(current.latest ?? accounts)
  } catch {
    if (session===current) {
      disconnect()
      $('connection').textContent = '连接已取消或失败'
    }
  }
}

discover((provider,name)=>{
  if (!provider || buttons.has(provider) || !['request','on','removeListener'].every(k=>typeof provider[k]==='function')) return
  const button = document.createElement('button')
  button.textContent = '连接 '+name
  button.onclick = ()=>connect(provider,name)
  if (!buttons.size) $('connection').textContent = '连接后查询该地址的测试网持仓和挂单。'
  buttons.set(provider,button)
  $('providers').append(button)
  controls()
})

function review(build, description) {
  if (!snapshot || pending || sending) return
  try {
    const action = build()
    const nonce = Date.now()
    const payload = {action,nonce,expiresAfter:nonce+120000}
    const connectionId = createL1ActionHash(payload)
    pending = {payload,provider:session.provider,user:snapshot.user,description}
    $('summary').textContent = snapshot.market.name+' · '+description+' · '+snapshot.user
    $('payload').textContent = JSON.stringify({...payload,connectionId},null,2)
    $('review').showModal()
    controls()
  } catch (error) { receipt(error.message) }
}

async function submit() {
  const task = pending
  if (!task || sending) return
  const {payload,provider,user,description} = task
  sending = true
  $('review').close()
  controls()
  let sent = false
  const check = () => {
    if (pending!==task || Date.now() >= payload.expiresAfter) throw Error('请求已失效')
  }
  try {
    check()
    receipt('等待签名 · '+description)
    const wallet = {
      getAddress:async()=>user,
      async signTypedData(domain, types, message) {
        check()
        if (message.source!=='b' || message.connectionId!==createL1ActionHash(payload)) throw Error('签名参数无效')
        const typed = TypedDataEncoder.getPayload(domain,types,message)
        const signature = await provider.request({method:'eth_signTypedData_v4',params:[user,JSON.stringify(typed)]})
        if (verifyTypedData(domain,types,message,signature).toLowerCase()!==user.toLowerCase()) throw Error('签名地址不一致')
        return signature
      }
    }
    const signature = await signL1Action({...payload,wallet,isTestnet:true})
    check()
    const accounts = await provider.request({method:'eth_accounts'})
    if (accounts[0]?.toLowerCase()!==user.toLowerCase()) throw Error('钱包账户已变更')
    check()
    sent = true
    receipt('已发出，等待测试网回执…')
    const body = await post('exchange',{...payload,signature},new AbortController().signal)
    if (pending===task) receipt(description+' · '+outcome(payload.action,body),body)
  } catch {
    if (pending===task) receipt(sent ? '结果未知，请核对挂单和持仓，勿直接重复提交。' : '未发送。签名被取消、钱包不兼容、账户变化或确认已超时。')
  } finally {
    sending = false
    if (pending===task) {
      pending = null
      if (sent) await refresh()
    }
    controls()
  }
}

$('disconnect').onclick = disconnect
$('refresh').onclick = refresh
$('coin').onchange = invalidate
$('back').onclick = () => { pending=null; $('review').close(); controls() }
$('review').oncancel = () => { pending=null; controls() }
$('confirm').onclick = submit
$('apply').onclick = ()=>review(()=>leverage(snapshot.market,$('mode').value,$('leverage').value),
  '设置'+$('mode').selectedOptions[0].textContent+' '+$('leverage').value+'×')
for (const id of ['buy','sell']) {
  $(id).onclick = ()=>review(()=>order(snapshot.market,$('price').value,$('size').value,id==='buy'),
    (id==='buy'?'买入':'卖出')+' '+$('size').value+' @ '+$('price').value+' · GTC · '+$('current').textContent)
}
$('closePosition').onclick = ()=>{
  const size = snapshot.position.szi
  review(()=>order(snapshot.market,$('exitPrice').value,size.replace('-',''),+size<0,true),
    '只减仓 '+(+size<0?'买入':'卖出')+size.replace('-','')+' @ '+$('exitPrice').value+' · IOC')
}
refresh()
