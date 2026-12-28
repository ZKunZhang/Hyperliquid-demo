import {start,apply,floating} from './simulator.js'

const $ = id=>document.getElementById(id)
const key = 'paper-copy-v1'
const format = value=>value.toLocaleString('en-US',{maximumFractionDigits:10})
let run, timer

function row(id, values) {
  const tr = $(id).insertRow()
  for (const value of values) tr.insertCell().textContent = value
}
function show(state) {
  const {user,ratio,limit,mode} = state.config
  $('report').hidden = false
  $('title').textContent = mode==='live' ? '监听记录' : '历史回放'
  $('description').textContent = user+' · '+ratio+'% · 每币上限 $'+limit+' · 数据时间 '+new Date(state.time).toLocaleString()
  $('count').textContent = state.count
  $('realized').textContent = format(state.realized)
  $('rows').replaceChildren()
  let total = 0
  for (const [coin,pos] of Object.entries(state.positions)) {
    const pnl = floating(state,coin)
    total += pnl
    row('rows',[coin,pos.qty>0?'多':'空',format(Math.abs(pos.qty)),format(pos.avg),format(state.prices[coin]),format(pnl)])
  }
  $('floating').textContent = format(total)
  $('holdings').hidden = !$('rows').rows.length
  $('empty').hidden = !$('holdings').hidden
  $('logs').replaceChildren()
  for (const f of state.logs) {
    row('logs',[new Date(f.time).toLocaleString(),f.coin,format(f.price),format(f.qty),format(f.change),format(f.pnl),f.note])
  }
}
function lock(running) {
  for (const id of ['user','ratio','limit','example','live','replay','clear']) $(id).disabled = running
  $('stop').disabled = !running
}
function stop(message) {
  clearTimeout(timer)
  run?.abort()
  run = null
  lock(false)
  $('status').textContent = message
}

async function begin(mode) {
  if (run) return
  const config = {mode,user:$('user').value.trim(),ratio:$('ratio').valueAsNumber,limit:$('limit').valueAsNumber}
  const controller = run = new AbortController()
  lock(true)
  $('status').textContent = '正在读取来源成交…'
  async function tick(state) {
    try {
      const params = new URLSearchParams({user:config.user})
      if (state.cursor) params.set('after',state.cursor)
      const response = await fetch('/api/copy?'+params,{signal:controller.signal})
      const batch = await response.json()
      if (run!==controller) return
      if (!response.ok) throw Error(batch.error)
      // 首包只设置进度，绝不把启动前的历史成交计入实时策略。
      if (mode==='live' && !state.cursor) batch.fills = []
      apply(state,batch)
      show(state)
      sessionStorage.setItem(key,JSON.stringify(state))
      if (mode==='replay') return stop(state.count?'回放完成':'最近成交中没有匹配的合约')
      $('status').textContent = '监听中 · 已处理 '+state.count+' 笔 · '+new Date(state.time).toLocaleTimeString()
      timer = setTimeout(()=>tick(state),10000)
    } catch (error) {
      if (run===controller) stop('已停止 · '+error.message)
    }
  }
  try { await tick(start(config)) }
  catch (error) { stop(error.message) }
}

$('example').onclick = ()=>{ $('user').value = '0x010461c14e146ac35fe42271bdc1134ee31c703a' }
$('live').onclick = ()=>begin('live')
$('replay').onclick = ()=>begin('replay')
$('stop').onclick = ()=>stop('已停止，显示最后一次成功读取的数据')
$('clear').onclick = ()=>{
  sessionStorage.removeItem(key)
  $('report').hidden = true
  $('status').textContent = '本页模拟记录已清除'
}
const saved = sessionStorage.getItem(key)
if (saved) {
  const state = JSON.parse(saved)
  for (const id of ['user','ratio','limit']) $(id).value = state.config[id]
  show(state)
  $('status').textContent = '上次模拟已结束，当前显示保存的快照'
}
