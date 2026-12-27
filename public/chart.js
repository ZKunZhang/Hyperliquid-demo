// 同一根 K 线会反复推送。历史请求可能晚于实时消息返回。
export function merge(previous, updates) {
  const bars = new Map(previous.map(c => [c.t,c]))
  for (const c of updates) {
    const old = bars.get(c.t)
    if (!old || c.n >= old.n) bars.set(c.t,c)
  }
  return [...bars.values()].sort((a,b) => a.t-b.t).slice(-80)
}

export function chart(canvas, label) {
  const ctx = canvas.getContext('2d')
  let bars = [], cursor = null
  function draw() {
    const width = canvas.clientWidth, height = canvas.clientHeight
    const ratio = window.devicePixelRatio
    canvas.width = width * ratio
    canvas.height = height * ratio
    ctx.scale(ratio,ratio)
    const right = width - 76
    const rows = bars.slice(-Math.max(1,Math.floor(right/6)))
    if (!rows.length) {
      label.textContent = '等待 K 线数据…'
      return
    }
    const low = Math.min(...rows.map(c => +c.l))
    const high = Math.max(...rows.map(c => +c.h))
    const pad = (high-low)*0.06 || high*0.001
    const span = high-low+2*pad
    const y = v => 12 + (high+pad-v)/span*(height-42)
    const step = right/rows.length
    ctx.font = '12px monospace'
    for (let i=0; i<=4; i++) {
      const v = high+pad-i*span/4
      ctx.fillStyle = '#263941'
      ctx.fillRect(0,y(v),right,1)
      ctx.fillStyle = '#9bafb8'
      ctx.fillText(String(+v.toFixed(4)),right+7,y(v)+4)
    }
    const selected = cursor === null ? rows.length-1 : Math.max(0,Math.min(rows.length-1,Math.floor(cursor/step)))
    rows.forEach((c,i) => {
      const x = (i+0.5)*step
      if (i === selected) {
        ctx.fillStyle = '#ffffff12'
        ctx.fillRect(i*step,0,step,height-24)
        label.textContent = new Date(c.t).toLocaleString() + '  开 ' + c.o + '  高 ' + c.h + '  低 ' + c.l + '  收 ' + c.c
      }
      ctx.fillStyle = +c.c >= +c.o ? '#6de5cb' : '#ff929a'
      ctx.fillRect(x,y(c.h),1,Math.max(1,y(c.l)-y(c.h)))
      ctx.fillRect(x-step*.32,Math.min(y(c.o),y(c.c)),step*.64,Math.max(1,Math.abs(y(c.o)-y(c.c))))
      if (i % Math.ceil(65/step) === 0) {
        const d = new Date(c.t)
        ctx.fillStyle = '#9bafb8'
        ctx.fillText(c.i === '1h' ? (d.getMonth()+1)+'/'+d.getDate()+' '+d.getHours()+'h' : d.toTimeString().slice(0,5), i*step,height-5)
      }
    })
  }
  canvas.onpointermove = e => { cursor = e.offsetX; draw() }
  canvas.onpointerleave = () => { cursor = null; draw() }
  new ResizeObserver(draw).observe(canvas)
  return updates => {
    bars = updates ? merge(bars,updates) : []
    draw()
  }
}
