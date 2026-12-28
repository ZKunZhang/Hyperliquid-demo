import test from 'node:test'
import assert from 'node:assert/strict'
import {start,apply,floating} from './public/simulator.js'
import {selectFills} from './copy-feed.js'

const user='0x'+'1'.repeat(40)
const config={user,ratio:10,limit:500}
const prices={BTC:120,ETH:3,SOL:5}
const fill=(id,qty,price,before=0)=>({id,qty,price,before,coin:'BTC'})
const batch=(...fills)=>({fills,prices})
test('模拟仓位按数量加权，平仓按源仓比例，反手只跟随超出部分',()=>{
  const s=start(config)
  apply(s,batch(fill(1,10,100),fill(2,10,120,10)))
  assert.deepEqual(s.positions.BTC,{qty:2,avg:110})
  assert.equal(floating(s,'BTC'),20)
  apply(s,batch(fill(3,-10,130,20)))
  assert.equal(s.realized,20)
  assert.deepEqual(s.positions.BTC,{qty:1,avg:110})
  apply(s,batch(fill(4,-20,100,10)))
  assert.equal(s.realized,10)
  assert.deepEqual(s.positions.BTC,{qty:-1,avg:100})
  assert.equal(floating(s,'BTC'),-20)
  apply(s,batch(fill(5,10,80,-10)))
  assert.equal(s.realized,30)
  assert.deepEqual(s.positions,{})
})
test('限额约束新增仓位，允许超限持仓减仓，不复制空仓前的平仓',()=>{
  const s=start(config)
  apply(s,batch(fill(1,-3,100,3)))
  assert.deepEqual(s.positions,{})
  apply(s,batch(fill(2,100,100),fill(3,50,120,100)))
  assert.equal(s.positions.BTC.qty,5)
  assert.equal(s.logs[0].change,0)
  apply(s,batch(fill(4,-75,120,150)))
  assert.equal(s.positions.BTC.qty,2.5)
  assert.equal(s.realized,50)
  for(const ratio of [0,-1,101,NaN]) assert.throws(()=>start({...config,ratio}))
  assert.throws(()=>start({...config,limit:Infinity}))
})
test('倒序成交转正序，保留同毫秒的不同成交，重叠批次去重，缺失进度时停止',()=>{
  const mids={BTC:"120",ETH:"3",SOL:"5"}
  const row={coin:'BTC',sz:'10',px:'100',time:1000,tid:1,startPosition:'0',side:'B'}
  const first=selectFills([row],mids)
  const next=selectFills([{...row,tid:2,startPosition:'10',side:'A'},row],mids,first.cursor)
  assert.equal(next.fills.length,1)
  assert.equal(next.fills[0].qty,-10)
  const s=start(config)
  apply(s,first)
  apply(s,next)
  apply(s,next)
  assert.equal(s.count,2)
  assert.deepEqual(s.positions,{})
  assert.throws(()=>apply(s,selectFills([row],mids,next.cursor)))
  assert.throws(()=>selectFills([{...row,side:'?'}],mids))
  assert.deepEqual(selectFills([],mids,'empty').fills,[])
})
