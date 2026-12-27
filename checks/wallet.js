// 独立 Chromium 上下文，模拟扩展事件，用一次性钱包签名。不会访问用户浏览器。
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {spawn} from 'node:child_process'
import {Wallet,getBytes,toUtf8String} from 'ethers'
import {chromium} from 'playwright'

const browser = await chromium.launch()
const server = spawn(process.execPath,['server.js'],{
  env:{...process.env,PORT:'0',DB_PATH:':memory:'},stdio:['ignore','pipe','inherit']
})
try {
  const [line] = await once(server.stdout,'data')
  const url = line.toString().trim() + '/account'
  const p = await browser.newPage({viewport:{width:375,height:800}})
  p.setDefaultTimeout(12000)
  const errors = []
  p.on('pageerror',e => errors.push(e.message))
  await p.goto(url)
  assert.equal(await p.locator('#providers button').count(),0)
  const first = Wallet.createRandom(), second = Wallet.createRandom()
  const calls = []
  let mode = 'reject', release
  await p.exposeFunction('rpc', async ({method,params}) => {
    calls.push(method)
    if (mode === 'reject') return null
    if (method === 'eth_requestAccounts') {
      if (mode === 'delayed') await new Promise(resolve => { release = resolve })
      return [first.address]
    }
    assert.equal(method,'personal_sign')
    assert.equal(params[1],first.address.toLowerCase())
    assert.equal(toUtf8String(params[0]),await p.textContent('#message'))
    if (mode === 'pending') await new Promise(resolve => { release = resolve })
    return (mode === 'wrong' ? second : first).signMessage(getBytes(params[0]))
  })
  await p.addInitScript(() => {
    function provider() {
      const handlers = new Map()
      return {
        on:(event,fn)=>handlers.set(event,fn),
        removeListener:(event,fn)=>{if(handlers.get(event)===fn) handlers.delete(event)},
        emit:(event,value)=>handlers.get(event)?.(value),
        async request(payload) {
          const result = await window.rpc(payload)
          if (!result) throw Object.assign(new Error('Cancelled'),{code:4001})
          return result
        }
      }
    }
    window.okxwallet = provider()
    window.ethereum = Object.assign(provider(),{isMetaMask:true})
    window.addEventListener('eip6963:requestProvider',()=>{
      window.dispatchEvent(new CustomEvent('eip6963:announceProvider',{
        detail:{info:{name:'MetaMask'},provider:window.ethereum}
      }))
    })
  })
  await p.reload()
  assert.deepEqual(calls,[])
  assert.equal(await p.locator('#providers button').count(),2)
  await p.click('text=连接 OKX Wallet')
  await p.waitForSelector('#connection:has-text("已取消")')
  mode = 'ok'
  await p.click('text=连接 OKX Wallet')
  await p.waitForSelector('#results')
  assert.equal(await p.inputValue('#address'),first.address)
  assert.deepEqual(calls,['eth_requestAccounts','eth_requestAccounts'])
  for (const [scenario,text] of [['ok','验签通过'],['wrong','验签失败'],['reject','已取消签名']]) {
    mode = scenario
    await p.click('#sign')
    await p.waitForSelector('#verification:has-text("' + text + '")')
  }
  await p.evaluate(() => {
    const sign = document.getElementById('sign')
    const run = sign.onclick
    sign.onclick = () => { window.signDone = run() }
  })
  mode = 'pending'
  await p.click('#sign')
  for (let i=0; !release && i<100; i++) await p.waitForTimeout(20)
  assert.ok(release)
  await p.evaluate(a=>window.okxwallet.emit('accountsChanged',[a]),second.address)
  release()
  await p.evaluate(()=>window.signDone)
  await p.waitForSelector('#results')
  assert.equal(await p.inputValue('#address'),second.address)
  assert.equal(await p.textContent('#verification'),'')
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=375))
  await p.click('#disconnect')
  assert.ok(await p.isHidden('#proof'))
  assert.equal(await p.inputValue('#address'),'')
  mode = 'ok'
  await p.click('text=连接 MetaMask')
  await p.waitForSelector('#proof')
  await p.evaluate(()=>window.ethereum.emit('accountsChanged',[]))
  assert.ok(await p.isHidden('#proof'))
  mode = 'delayed'
  release = undefined
  await p.evaluate(() => {
    const button = document.querySelector('#providers button')
    const connect = button.onclick
    button.onclick = () => { window.connectDone = connect() }
  })
  await p.click('#providers button:first-child')
  for (let i=0; !release && i<100; i++) await p.waitForTimeout(20)
  assert.ok(release)
  await p.click('#disconnect')
  release()
  await p.evaluate(()=>window.connectDone)
  assert.ok(await p.isHidden('#proof'))
  assert.equal(await p.inputValue('#address'),'')
  assert.deepEqual(errors,[])
  console.log('钱包模拟连接、真实消息签名与验签、拒绝、账户切换和断开测试通过')
} finally {
  server.kill()
  await browser.close()
}
