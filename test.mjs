import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {prepare,settle,value,change,count} from './core.mjs'
import {parse,parseJSON,analyse,report,restore,csv} from './formats.mjs'
import stall from './examples/stall.json' with {type:'json'}

const read=name=>readFileSync(new URL(name,import.meta.url),'utf8')
const data=analyse(stall)
test('stall stock and reserve amounts',()=>{
  const r=report(data)
  assert.deepEqual([r.separate,r.minimum,r.front.length],[19,16,20])
  assert.deepEqual(r.selected.add,[0,1,0,0])
  assert.deepEqual(data.plans[1].add,[2,0,0,0])
  assert.deepEqual(r.next[0],{pay:[0,3,0,0],immediate:[1,0,1,0],risk:[{t:1,pay:null}]})
})
test('all 120 orders on each of 20 plans, conserved cash and inventory',()=>{
  let solved=0
  function walk(plan,path){
    const r=report(data,plan,path)
    if(!count(r.left)){
      assert.equal(value(stall.denoms,r.drawer),value(stall.denoms,r.selected.open)+24)
      solved++
    }
    for(const [t,opt] of r.next.entries())if(opt){
      assert.ok(opt.pay.every((n,i)=>n>=0&&n<=r.drawer[i]))
      assert.equal(value(stall.denoms,opt.pay),change(stall.sales[t]))
      const after=settle(stall,r.drawer,t,opt.pay)
      assert.equal(value(stall.denoms,after),value(stall.denoms,r.drawer)+stall.sales[t][0])
      assert.deepEqual(walk(plan,[...path,t]),after)
    }
    return r.drawer
  }
  data.plans.forEach((_,i)=>walk(i,[]))
  assert.equal(solved,2400)
})
test('safe tie and exact failure sequence after a different three-piece choice',()=>{
  const d=analyse({denoms:[1,3,4,10],stock:[2,0,3,3],sales:[[7,10,1],[2,[1,10],1],[8,[3,10],1]]})
  const b=report(d,d.plans.findIndex(p=>p.open.join()==="2,3,3,3")).next[1]
  assert.deepEqual(b.immediate,[0,3,0,0])
  assert.deepEqual(b.pay,[1,0,2,0])
  assert.deepEqual(b.risk.map(s=>s.t),[0,2])
  assert.equal(b.risk.at(-1).pay,null)
})
test('stock top-up matches brute force over all additions worth at most 6',()=>{
  const {denoms,sales}=stall
  for(let n=0;n<=6;n++){
    const stock=[n,4,1,0],d=analyse({denoms,sales,stock})
    const options=[]
    for(let a=0;a<=6;a++)for(let b=0;b<=3;b++)for(let c=0;c<=1;c++){
      const add=[a,b,c,0],cash=value(denoms,add)
      if(cash<=6&&d.engine.front.some(v=>v.every((x,i)=>x<=stock[i]+add[i])))options.push([cash,count(add)])
    }
    assert.deepEqual([d.plans[0].cost,d.plans[0].pieces],options.sort(([a,b],[x,y])=>a-x||b-y)[0])
  }
})
test('exact payment and repeated sale',()=>{
  const d=analyse({denoms:[3,4],sales:[[7,[3,4],12]]})
  assert.deepEqual(d.engine.front,[[0,0]])
  assert.deepEqual(report(d,0,Array(12).fill(0)).drawer,[12,12])
})
test('current tender cannot fund its own change',()=>{
  assert.deepEqual(prepare({denoms:[1,5],sales:[[5,[1,5],3]]}).front,[[1,0]])
})
test('invalid schema and out of range inventory',()=>{
  for(const patch of [{stock:null},{stock:[0,-1,0,1]},{stock:[10001,0,0,0]},{note:''},
    {denoms:[1,1,2,5]},{denoms:[0,1]},{sales:[[2,[5,1],1]]},{sales:[[1,5,1],[1,[5],1]]},
    {sales:[[1,2,12],[2,5,1]]},{sales:[[1,3,2]]},{sales:[[0,2,1]]},{sales:[[3,2,1]]},
    {sales:[[1,Array(7).fill(2),1]]},{sales:[[1,5,1.1]]}])assert.throws(()=>analyse({...stall,...patch}))
})
test('strict text and JSON input',()=>{
  assert.deepEqual(parse('1,2,5,10','1,4,1,0','4,10,1\n7,10+2,1\n6,1+10,1\n3,5,1\n4,5,1'),stall)
  const raw='{"denoms":[1,2],"sales":[[1,2,1]]}'
  assert.deepEqual(parseJSON(raw).stock,[0,0])
  for(const prefix of ['"stock":[0,0],"stock":[0,0],','"denoms":[1,2],','"stock":[1.0,0],'])
    assert.throws(()=>parseJSON('{'+prefix+raw.slice(1)))
  assert.throws(()=>parse('1,2','','1,2,1e0'))
  assert.throws(()=>parseJSON(' '.repeat(1048577)),/size/)
})
test('invalid path, plan and internal state',()=>{
  for(const path of [[0,0],[-1],[5],['1'],null])assert.throws(()=>report(data,0,path),/path/)
  assert.throws(()=>report(data,20),/plan/)
  assert.throws(()=>data.engine.choose([1,1,1,1],[0,0,0,0,0],0),/state/)
})
test('impossibility and resource limit differ',()=>{
  assert.throws(()=>analyse({denoms:[2,5],sales:[[4,5,1]]}),/impossible/)
  assert.throws(()=>analyse({denoms:[1,2,10000],sales:[[1,10000,1]]}),/budget/)
})
test('mutable output and input cannot alter subsequent reports',()=>{
  const job=structuredClone(stall),d=analyse(job),path=[0]
  const r=report(d,0,path)
  path.push(1)
  assert.deepEqual(r.path,[0])
  job.sales[0][0]++
  r.job.sales[0][0]++
  r.drawer.fill(0)
  r.selected.open.fill(0)
  r.front[1].fill(0)
  report(d).drawer.fill(0)
  assert.deepEqual(report(d,0,[0]),report(data,0,[0]))
})
test('restore replays every step and rejects a value-preserving bad payout',()=>{
  const r=report(data,1,[0,1])
  assert.deepEqual(restore(JSON.stringify(r)).snapshot,r)
  assert.throws(()=>restore(read('evidence/damaged.json')),/mismatch/)
})
test('CLI reports, CSV and refusals',()=>{
  const cli=(cmd,...args)=>spawnSync(process.execPath,['cli.mjs',cmd,'examples/stall.json',...args],
    {encoding:'utf8',cwd:new URL('.',import.meta.url)})
  assert.equal(cli('verify','evidence/plan.json').status,0)
  assert.equal(cli('verify','evidence/damaged.json').status,1)
  assert.equal(cli('plan','1','AA').status,1)
  assert.equal(cli('plan','1','AC').stdout,JSON.stringify(report(data,0,[0,2]))+'\n')
  assert.equal(cli('csv','1','AC').stdout,csv(report(data,0,[0,2])))
  assert.equal(cli('csv').stdout.split('\r\n')[1],'A,1,4,10,6,0,3,0,0,1,2,1,1,B')
})
