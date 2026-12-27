const decimal = value => typeof value === 'string' && /^-?\d+(\.\d+)?$/.test(value) && Number.isFinite(+value)

export function validAccount(data) {
  const summary = data?.marginSummary
  return Number.isSafeInteger(data?.time) &&
    decimal(summary?.accountValue) && decimal(summary.totalMarginUsed) &&
    Array.isArray(data.assetPositions) && data.assetPositions.every(row => {
      const p = row?.position
      return typeof p?.coin === 'string' && p.coin.length > 0 &&
        decimal(p.szi) && decimal(p.entryPx) && decimal(p.unrealizedPnl) &&
        (p.liquidationPx === null || decimal(p.liquidationPx)) &&
        ['cross','isolated'].includes(p.leverage?.type) && Number.isInteger(p.leverage.value)
    })
}

export async function getAccount(user) {
  const response = await fetch('https://api.hyperliquid.xyz/info', {
    method: 'POST', headers: {'Content-Type':'application/json'},
    body: JSON.stringify({type:'clearinghouseState',user}),
    signal: AbortSignal.timeout(8000)
  })
  if (!response.ok) throw Object.assign(new Error('Account query failed'), {status:response.status})
  const data = await response.json()
  if (!validAccount(data)) throw new Error('Invalid account response')
  return data
}
