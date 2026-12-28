export function start(config) {
  const {ratio,limit,user} = config
  if (!/^0x[0-9a-f]{40}$/i.test(user) || !(ratio>0 && ratio<=100) || !Number.isFinite(limit) || limit<=0) {
    throw Error('请填写有效地址、0 到 100 之间的正百分比和正数限额')
  }
  return {config,positions:{},realized:0,count:0,logs:[],seen:[]}
}

export function apply(state, batch) {
  if (batch.gap) throw Error('上次成交已不在最近记录中，无法连续跟单。请重新开始。')
  const seen = new Set(state.seen)
  for (const fill of batch.fills) {
    if (seen.has(fill.id)) continue
    seen.add(fill.id)
    follow(state,fill)
  }
  state.seen = [...seen].slice(-2000)
  state.prices = batch.prices
  state.time = batch.time
  state.cursor = batch.cursor
}

function follow(state,fill) {
  const {coin,price,qty,before} = fill
  const {ratio,limit} = state.config
  const pos = state.positions[coin] ?? {qty:0,avg:0}
  const side = Math.sign(qty)
  const opposite = before*qty<0
  // 先按来源仓位减少的比例平掉模拟仓，只有超出原仓的部分才是反手开仓。
  const closed = opposite ? Math.min(Math.abs(before),Math.abs(qty)) : 0
  let change = 0, pnl = 0
  if (closed && pos.qty*before>0) {
    const fraction = closed/Math.abs(before)
    const reduction = pos.qty * fraction
    pnl = reduction*(price-pos.avg)
    pos.qty -= reduction
    change -= reduction
    state.realized += pnl
  }
  const opening = (Math.abs(qty)-closed)*ratio/100
  let note = change ? '减仓' : '无对应仓位'
  if (opening>0) {
    if (pos.qty*side<0) note = '方向不一致，跳过开仓'
    else {
      const room = Math.max(0,limit/price-Math.abs(pos.qty))
      const add = Math.min(room,opening)
      if (add>0) {
        pos.avg = (pos.avg*Math.abs(pos.qty)+price*add)/(Math.abs(pos.qty)+add)
        pos.qty += side*add
        change += side*add
      }
      note = !add ? '触及限额，跳过开仓' : add<opening ? '按限额缩量' : closed ? '反手开仓' : '跟随开仓'
    }
  }
  if (pos.qty) state.positions[coin] = pos
  else delete state.positions[coin]
  state.count++
  state.logs.unshift({...fill,change,pnl,note})
  state.logs.length = Math.min(state.logs.length,100)
}

export function floating(state,coin) {
  const p = state.positions[coin]
  return p.qty*(state.prices[coin]-p.avg)
}
