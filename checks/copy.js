import assert from 'node:assert/strict'
import {once} from 'node:events'
import {spawn} from 'node:child_process'
import {chromium} from 'playwright'

const browser=await chromium.launch()
const server=spawn(process.execPath,['server.js'],{env:{...process.env,PORT:'0',DB_PATH:':memory:'},stdio:['ignore','pipe','inherit']})
try {
  const [line]=await once(server.stdout,'data')
  const origin=line.toString().trim()
  const page=await browser.newPage({viewport:{width:375,height:800}})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('request',r=>{if(!r.url().startsWith(origin+'/')||r.method()!=='GET') errors.push(r.url())})
  assert.equal((await fetch(origin+'/api/copy?user=xyz')).status,400)
  await page.goto(origin+'/copy')
  await page.click('#example')
  await page.click('#replay')
  await page.waitForSelector('#report')
  const count=await page.textContent('#count')
  console.log('主网回放记录',count)
  assert.equal(await page.locator('#logs tr').count(),Math.min(100,+count))
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=375))
  await page.reload()
  assert.equal(await page.textContent('#count'),count)
  assert(await page.isDisabled('#stop'))
  await page.click('#clear')
  assert(await page.isHidden('#report'))
  // 固定事件序列验证首包隔离、地址锁定、下一次轮询、停止和清除。
  const fill={id:'test',price:100,qty:10,before:0,coin:'BTC',time:1000}
  const requests=[]
  await page.route('**/api/copy?*',async route=>{
    requests.push(route.request().url())
    const n=requests.length
    await route.fulfill({json:{time:Date.now(),cursor:'c'+n,prices:{BTC:105},fills:[{...fill,id:'f'+n}]}})
  })
  await page.clock.install()
  await page.click('#live')
  await page.waitForSelector('#status:has-text("监听中")')
  assert.equal(await page.textContent('#count'),'0')
  assert(await page.isDisabled('#user'))
  await page.clock.fastForward(11000)
  await page.waitForSelector('#logs tr')
  assert.match(requests[1],/after=c1/)
  assert.equal(await page.textContent('#count'),'1')
  assert.equal(await page.textContent('#floating'),'5')
  await page.click('#stop')
  await page.clock.fastForward(20000)
  assert.equal(requests.length,2)
  await page.reload()
  assert.equal(await page.textContent('#count'),'1')
  await page.click('#clear')
  await page.reload()
  assert(await page.isHidden('#report'))
  assert.deepEqual(errors,[])
  console.log('模拟跟单浏览器检查通过')
} finally {
  server.kill()
  await browser.close()
}
