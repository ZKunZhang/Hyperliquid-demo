import test from 'node:test'
import assert from 'node:assert/strict'
import {createL1ActionHash} from '@nktkas/hyperliquid/signing'
import {order,leverage,cancel,outcome} from './public/actions.js'

const eth = {asset:4,szDecimals:4,maxLeverage:25}
test('订单编码与官方 Python SDK 的 ETH 测试向量一致', () => {
  // https://github.com/hyperliquid-dex/hyperliquid-python-sdk/blob/master/tests/signing_test.py
  const action = order(eth,'1670.10','0.01470',true)
  action.orders[0].t.limit.tif = 'Ioc'
  assert.equal(createL1ActionHash({action,nonce:1677777606040}),
    '0x0fcbeda5ae3c4950a548021552a4fea2226858c4453571bf3f24ba017eac2908')
})

test('精度、名义价值、杠杆与订单编号', () => {
  for (const price of ['','-2','1e5','2.001','1234.56']) assert.throws(()=>order(eth,price,'10',true))
  for (const size of ['0','-1','0.00001','0.0099']) assert.throws(()=>order(eth,'1000',size,false))
  assert.equal(order(eth,'1000','0.01',false).orders[0].t.limit.tif,'Gtc')
  assert.equal(order(eth,'123456','0.0001',true).orders[0].p,'123456')
  for (const value of ['0','26','1.5']) assert.throws(()=>leverage(eth,'cross',value))
  assert.throws(()=>cancel(eth,Number.MAX_SAFE_INTEGER+1))
})

test('区分部分成交、拒绝和未知回执', () => {
  const action = order(eth,'1000','0.005',false,true)
  const reply = item=>({status:'ok',response:{type:'order',data:{statuses:[item]}}})
  assert.match(outcome(action,reply({filled:{totalSz:'0.001',avgPx:'1010'}})),/0.001 \/ 0.005/)
  assert.match(outcome(action,reply({error:'Rejected'})),/失败/)
  assert.match(outcome(action,{status:'err',response:'Denied'}),/拒绝/)
  assert.throws(()=>outcome(action,reply({})))
})
