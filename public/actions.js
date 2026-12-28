// 按官方 SDK 的字段顺序构造参与签名的 action。价格和数量保留十进制字符串。
function decimal(input, digits, label) {
  if (!/^\d+(\.\d+)?$/.test(input) || input.length > 32) throw Error(label + '格式无效')
  const [integer, fraction = ''] = input.split('.')
  const tail = fraction.replace(/0+$/, '')
  const value = BigInt(integer).toString() + (tail ? '.' + tail : '')
  if (value === '0' || tail.length > digits) throw Error(label + '须大于零，最多 ' + digits + ' 位小数')
  return value
}

export function order(market, price, size, buy, reduce = false) {
  const {asset,szDecimals} = market
  const p = decimal(price,6-szDecimals,'价格')
  const s = decimal(size,szDecimals,'数量')
  if (p.includes('.') && p.replace('.','').replace(/^0+/,'').length > 5) throw Error('非整数价格最多 5 位有效数字')
  const units = x => BigInt(x.replace('.',''))
  const scale = x => (x.split('.')[1] || '').length
  if (!reduce && units(p)*units(s) < 10n**BigInt(1+scale(p)+scale(s))) throw Error('开仓名义价值至少 10 USD')
  const item = {a:asset,b:buy,p,s,r:reduce,t:{limit:{tif:reduce?'Ioc':'Gtc'}}}
  return {type:'order',orders:[item],grouping:'na'}
}

export function leverage(market, mode, value) {
  if (!/^\d+$/.test(value) || +value < 1 || +value > market.maxLeverage) throw Error('杠杆须为 1 至 '+market.maxLeverage+' 的整数')
  return {type:'updateLeverage',asset:market.asset,isCross:mode==='cross',leverage:+value}
}

export function cancel(market, oid) {
  if (!Number.isSafeInteger(oid) || oid <= 0) throw Error('订单编号无效')
  return {type:'cancel',cancels:[{a:market.asset,o:oid}]}
}

export function outcome(action, body) {
  if (body?.status === 'err' && typeof body.response === 'string') return '被拒绝 · '+body.response
  const reply = body?.response
  if (body?.status === 'ok') {
    if (action.type === 'updateLeverage' && reply?.type === 'default') return '杠杆设置已接受'
    const item = reply?.data?.statuses?.[0]
    if (item?.error) return '操作失败 · '+item.error
    if (action.type === 'cancel' && reply?.type === 'cancel' && item === 'success') return '已撤单'
    if (action.type === 'order' && reply?.type === 'order') {
      if (item?.resting?.oid) return '已有挂单 · '+item.resting.oid
      if (item?.filled?.totalSz && item.filled.avgPx) return '已成交 '+item.filled.totalSz+' / '+action.orders[0].s+'，均价 '+item.filled.avgPx
    }
  }
  throw Error('未知回执')
}
