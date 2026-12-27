const periods = new Map([['1m',60000], ['5m',300000], ['1h',3600000]])

export function validCandle(c, coin, interval) {
  return c?.s === coin && c.i === interval && Number.isSafeInteger(c.t) && Number.isSafeInteger(c.n) &&
    [c.o,c.c,c.h,c.l].every(v => Number.isFinite(+v) && +v > 0) &&
    +c.h >= Math.max(+c.o,+c.c) && +c.l <= Math.min(+c.o,+c.c)
}

// 每个本地页面对应一条上游连接。EventSource 断线重连时重新补齐历史。
export function stream(res, coin, interval, parseBook, persist) {
  if (!periods.has(interval)) {
    res.writeHead(400)
    return res.end('Invalid interval')
  }
  res.writeHead(200, {'Content-Type':'text/event-stream','Cache-Control':'no-cache'})
  res.write('retry: 4000\n\n')
  const ws = new WebSocket('wss://api.hyperliquid.xyz/ws')
  const abort = new AbortController()
  let timeout, heartbeat, saved = 0
  function stop() {
    if (abort.signal.aborted) return
    abort.abort()
    clearTimeout(timeout)
    clearInterval(heartbeat)
    ws.close()
    res.end()
  }
  function watch() {
    clearTimeout(timeout)
    timeout = setTimeout(stop, 35000)
  }
  function send(event, data) {
    if (!abort.signal.aborted && !res.write('event: ' + event + '\ndata: ' + JSON.stringify(data) + '\n\n')) stop()
  }
  res.on('close', stop)
  ws.onclose = ws.onerror = stop
  watch()
  ws.onopen = async () => {
    heartbeat = setInterval(() => {
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({method:'ping'}))
    }, 15000)
    for (const subscription of [{type:'l2Book',coin}, {type:'candle',coin,interval}]) {
      ws.send(JSON.stringify({method:'subscribe', subscription}))
    }
    const endTime = Date.now()
    const req = {coin, interval, startTime:endTime - periods.get(interval)*80, endTime}
    try {
      const response = await fetch('https://api.hyperliquid.xyz/info', {
        method:'POST', headers:{'Content-Type':'application/json'},
        body:JSON.stringify({type:'candleSnapshot',req}),
        signal:AbortSignal.any([abort.signal, AbortSignal.timeout(8000)])
      })
      if (!response.ok) throw new Error('HTTP ' + response.status)
      const rows = await response.json()
      if (!Array.isArray(rows) || !rows.length || !rows.every(c => validCandle(c,coin,interval))) throw new Error('Invalid candles')
      send('snapshot', rows)
    } catch {
      send('warning', '历史 K 线加载失败，可关闭再开启实时行情重试')
    }
  }
  ws.onmessage = ({data: message}) => {
    try {
      const {channel,data} = JSON.parse(message)
      watch() // 包括 pong 和 K 线，盘口没有变化时连接仍然有效。
      if (channel === 'l2Book') {
        const book = parseBook(data,coin)
        if (data.time - saved >= 3000) {
          persist(book)
          saved = data.time
          send('saved', saved)
        }
        send('book',book)
      } else if (channel === 'candle' && validCandle(data,coin,interval)) {
        send('candle',data)
      } else if (channel === 'error') stop()
    } catch (error) {
      console.error(error)
      stop()
    }
  }
}
