export const coins = ['BTC','ETH','SOL']

async function info(body) {
  const response = await fetch('https://api.hyperliquid.xyz/info',{
    method:'POST', headers:{'Content-Type':'application/json'},
    signal:AbortSignal.timeout(10000), body:JSON.stringify(body)
  })
  if (!response.ok) throw Object.assign(Error('行情服务错误'),{status:response.status})
  return response.json()
}

export function selectFills(rows, mids, after) {
  const positive = n => typeof n==='string' && Number.isFinite(+n) && +n>0
  if (!Array.isArray(rows) || !coins.every(c=>positive(mids?.[c]))) throw Error('数据无效')
  const recent = [...rows].sort((a,b)=>b.time-a.time)
  const key = f => [f.time,f.coin,f.tid].join(':')
  const cursor = recent.length ? key(recent[0]) : 'empty'
  let end = recent.length
  if (after && after!=='empty') {
    end = recent.findIndex(f=>key(f)===after)
    if (end<0) return {gap:true}
  } else if (after==='empty' && end>=2000) return {gap:true}
  const fills = recent.slice(0,end).reverse().filter(f=>coins.includes(f.coin)).map(f=>{
    if (!positive(f.px) || !positive(f.sz) || !['B','A'].includes(f.side) ||
        !Number.isSafeInteger(f.time) || !Number.isSafeInteger(f.tid) ||
        typeof f.startPosition!=='string' || !/^-?\d+(\.\d+)?$/.test(f.startPosition)) throw Error('成交格式不正确')
    return {id:key(f),time:f.time,coin:f.coin,price:+f.px,qty:(f.side==='B'?1:-1)*f.sz,before:+f.startPosition}
  })
  return {cursor,fills,prices:Object.fromEntries(coins.map(c=>[c,+mids[c]])),time:Date.now()}
}

export async function feed(user,after) {
  const [rows,mids] = await Promise.all([info({type:'userFills',user}),info({type:'allMids'})])
  return selectFills(rows,mids,after)
}
