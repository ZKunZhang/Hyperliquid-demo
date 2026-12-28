import assert from 'node:assert/strict'
import {once} from 'node:events'
import {spawn} from 'node:child_process'
import {Wallet,verifyTypedData} from 'ethers'
import {chromium} from 'playwright'
import {createL1ActionHash} from '@nktkas/hyperliquid/signing'

const browser = await chromium.launch()
const server = spawn(process.execPath,['server.js'],{
  env:{...process.env,PORT:'0',DB_PATH:':memory:'},stdio:['ignore','pipe','inherit']
})
try {
  const [line] = await once(server.stdout,'data')
  const origin = line.toString().trim()
  const page = await browser.newPage({viewport:{width:375,height:820}})
  page.setDefaultTimeout(15000)
  const wallet = Wallet.createRandom()
  const writes = [], errors = []
  let typed, mode = 'normal', asset, fixtures = false, release
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error') console.log(m.text())})
  // 只向测试网转发只读查询，所有交易请求在浏览器内截获。
  await page.route('**/*',async route=>{
    const req = route.request()
    if (req.url().startsWith(origin+'/') && req.method()==='GET') return route.continue()
    if (req.url()==='https://api.hyperliquid-testnet.xyz/info') {
      const {type} = req.postDataJSON()
      if (fixtures && type==='openOrders') return route.fulfill({json:[{coin:'BTC',side:'A',sz:'0.01',limitPx:'52000',oid:78901234567}]})
      if (fixtures && type==='clearinghouseState') return route.fulfill({json:{
        marginSummary:{accountValue:'100'},assetPositions:[{position:{coin:'BTC',szi:'-0.02',entryPx:'50000'}}]
      }})
      if (type==='meta') {
        const response = await route.fetch()
        asset = (await response.json()).universe.findIndex(c=>c.name==='BTC')
        return route.fulfill({response})
      }
      return route.continue()
    }
    if (req.url()!=='https://api.hyperliquid-testnet.xyz/exchange') {
      errors.push(req.url())
      return route.abort()
    }
    const body = req.postDataJSON()
    writes.push({body,typed})
    if (mode==='unknown') return route.abort()
    const type = body.action.type
    const item = type==='cancel' ? 'success' : body.action.orders?.[0].r ?
      {filled:{totalSz:'0.01',avgPx:'49000',oid:42}} : {resting:{oid:42}}
    const response = type==='updateLeverage' ? {type:'default'} : {type,data:{statuses:[item]}}
    return route.fulfill({json:{status:'ok',response}})
  })
  await page.exposeFunction('rpc',async ({method,params})=>{
    if (['eth_accounts','eth_requestAccounts'].includes(method)) return [wallet.address]
    assert.equal(method,'eth_signTypedData_v4')
    assert.equal(params[0],wallet.address)
    typed = JSON.parse(params[1])
    if (mode==='waiting') await new Promise(resolve=>{release=resolve})
    if (mode==='reject') throw Error('Denied')
    return wallet.signTypedData(typed.domain,{Agent:typed.types.Agent},typed.message)
  })
  await page.addInitScript(()=>{
    const handlers = new Map()
    window.okxwallet = {request:window.rpc,on:(k,f)=>handlers.set(k,f),
      removeListener:k=>handlers.delete(k),emit:(k,v)=>handlers.get(k)?.(v)}
    window.ethereum = {...window.okxwallet,isMetaMask:true}
  })
  await page.goto(origin+'/trade')
  assert.equal(await page.locator('#providers button').count(),2)
  await page.click('text=连接 MetaMask')
  await page.waitForSelector('#buy:enabled')
  console.log('真实测试网市场、账户和挂单读取成功')
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=375))
  await page.fill('#price','50000')
  await page.fill('#size','0.001')
  await page.click('#buy')
  await page.click('#back')
  assert.equal(writes.length,0)
  async function submit(id,expected) {
    await page.click('#'+id)
    await page.click('#confirm')
    await page.waitForFunction(text=>document.querySelector('#result').textContent.includes(text),expected)
    await page.waitForSelector('#buy:enabled')
  }
  await submit('buy','已有挂单')
  await submit('sell','已有挂单')
  await page.fill('#leverage','2')
  await page.selectOption('#mode','isolated')
  fixtures=true
  await submit('apply','已接受')
  await page.fill('#exitPrice','51000')
  await submit('closePosition','0.01 / 0.02')
  await submit('orders button','已撤单')
  assert.equal(writes.length,5)
  for (const {body,typed} of writes) {
    assert.equal(typed.domain.name,'Exchange')
    assert.equal(Number(typed.domain.chainId),1337)
    assert.equal(typed.message.source,'b')
    assert.equal(typed.message.connectionId,createL1ActionHash(body))
    assert.equal(verifyTypedData(typed.domain,{Agent:typed.types.Agent},typed.message,body.signature),wallet.address)
  }
  const actions = writes.map(w=>w.body.action)
  for(const i of [0,1]) assert.deepEqual(actions[i].orders[0],{a:asset,b:i===0,p:'50000',s:'0.001',r:false,t:{limit:{tif:'Gtc'}}})
  assert.deepEqual(actions[2],{type:'updateLeverage',asset,isCross:false,leverage:2})
  assert.deepEqual(actions[3].orders[0],{a:asset,b:true,p:'51000',s:'0.02',r:true,t:{limit:{tif:'Ioc'}}})
  assert.deepEqual(actions[4],{type:'cancel',cancels:[{a:asset,o:78901234567}]})
  mode='reject'
  await submit('buy','未发送')
  assert.equal(writes.length,5)
  mode='unknown'
  await submit('buy','结果未知')
  assert.equal(writes.length,6)
  mode='waiting'
  await page.click('#buy')
  await page.click('#confirm')
  for(let i=0;!release && i<100;i++) await page.waitForTimeout(20)
  assert.ok(release)
  await page.evaluate(()=>window.okxwallet.emit('accountsChanged',[]))
  release()
  await page.waitForSelector('#providers button:enabled')
  // 断开连接会重新读取公共行情，等最后一次 meta 和 l2Book 完成再销毁浏览器。
  await page.waitForSelector('#status:has-text("连接钱包后可操作")')
  assert.equal(writes.length,6)
  assert.deepEqual(errors,[])
  console.log('交易参数、签名与中断保护通过，所有写请求均已拦截')
} finally {
  server.kill()
  await browser.close()
}
