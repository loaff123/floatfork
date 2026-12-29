import {validate,prepare,count,value,change,settle,coins} from './core.mjs'
export function input(raw){
  if(!raw||Object.keys(raw).some(k=>!['denoms','sales','stock'].includes(k)))throw Error('fields')
  const {denoms,sales}=validate({denoms:raw.denoms,sales:raw.sales})
  const stock=Object.hasOwn(raw,'stock')?raw.stock:denoms.map(()=>0)
  if(!Array.isArray(stock)||stock.length!==denoms.length||
     !Array.from(stock).every(n=>Number.isInteger(n)&&n>=0&&n<=10000))throw Error('stock')
  return {denoms,stock,sales}
}
export function parseJSON(text){
  if(text.length>1048576)throw Error('size')
  const data=JSON.parse(text)
  const compact=text.replace(/"(?:\\.|[^"\\])*"|[ \r\n\t]+/g,s=>s[0]==='"'?JSON.stringify(JSON.parse(s)):'')
  if(compact!==JSON.stringify(data))throw Error('JSON')
  return input(data)
}
export function number(s){
  if(typeof s!=='string'||!/^\d{1,5}$/.test(s.trim()))throw Error('number')
  return Number(s)
}
export function parse(d,s,raw){
  const list=x=>x.split(',').map(number)
  const denoms=list(d),stock=s.trim()?list(s):denoms.map(()=>0)
  const sales=raw.trim().split(/\r?\n/).map(line=>{
    const parts=line.split(',')
    if(parts.length!==3)throw Error('sale')
    const pieces=parts[1].split('+').map(number).sort((a,b)=>a-b)
    return [number(parts[0]),pieces.length===1?pieces[0]:pieces,number(parts[2])]
  })
  return input({denoms,stock,sales})
}
export function analyse(raw){
  const job=input(structuredClone(raw)),{denoms,stock,sales}=job
  const engine=prepare({denoms,sales})
  if(!engine.front.length)throw Error('impossible')
  const plans=engine.front.map((need,index)=>{
    const add=need.map((n,i)=>Math.max(0,n-stock[i]))
    const open=stock.map((n,i)=>n+add[i])
    return {index,need,add,open,cost:value(denoms,add),pieces:count(add)}
  }).sort((a,b)=>a.cost-b.cost||a.pieces-b.pieces||a.index-b.index)
  const separate=sales.reduce((s,row)=>s+change(row)*row[2],0)
  return {job,engine,plans,separate}
}
const decrease=(left,t)=>left.map((n,i)=>n-Number(t===i))
// From a losing state choose an arrival that no payout can rescue.
// The displayed branch follows the local fewest-piece rule to a dead end.
function failure({job,engine},drawer,left){
  const steps=[]
  while(count(left)){
    let found=false
    for(let t=0;t<left.length;t++)if(left[t]){
      const {pay,immediate}=engine.inspect(drawer,left,t)
      if(pay)continue
      steps.push({t,pay:immediate})
      if(!immediate)return steps
      drawer=settle(job,drawer,t,immediate)
      left=decrease(left,t)
      found=true
      break
    }
    if(!found)throw Error('witness')
  }
  throw Error('witness')
}
export function report(data,plan=0,path=[]){
  const {job,engine,plans,separate}=data
  if(!Number.isInteger(plan)||plan<0||plan>=plans.length)throw Error('plan')
  if(!Array.isArray(path)||path.length>12)throw Error('path')
  let drawer=plans[plan].open,left=job.sales.map(row=>row[2])
  const steps=[]
  for(const t of path){
    if(!Number.isInteger(t)||!left[t]||t<0)throw Error('path')
    const pay=engine.choose(drawer,left,t)
    if(!pay)throw Error('policy')
    drawer=settle(job,drawer,t,pay)
    steps.push({t,pay,drawer})
    left=decrease(left,t)
  }
  const next=left.map((n,t)=>{
    if(!n)return null
    const {pay,immediate}=engine.inspect(drawer,left,t)
    if(!pay)throw Error('policy')
    const risk=pay.join()===immediate.join()?[]:failure(data,settle(job,drawer,t,immediate),decrease(left,t))
    return {pay,immediate,risk}
  })
  return structuredClone({job,separate,minimum:value(job.denoms,engine.front[0]),front:engine.front,plan,
    selected:plans[plan],path,steps,drawer,left,next})
}
export function restore(raw){
  if(raw.length>1048576)throw Error('size')
  const saved=JSON.parse(raw)
  const data=analyse(saved.job)
  const snapshot=report(data,saved.plan,saved.path)
  if(JSON.stringify(snapshot)!==raw.trim())throw Error('mismatch')
  return {data,snapshot}
}
export const letter=t=>String.fromCharCode(65+t)
export function csv(r){
  const {job,drawer,next}=r
  const rows=[['sale','remaining','price','tender','due',...job.denoms.map(d=>'give_'+d),...job.denoms.map(d=>'after_'+d),'myopic_risk']]
  next.forEach((opt,t)=>{
    if(!opt)return
    const row=job.sales[t]
    rows.push([letter(t),r.left[t],row[0],coins(row[1]).join(' + '),change(row),...opt.pay,
      ...settle(job,drawer,t,opt.pay),opt.risk.map(step=>letter(step.t)).join(' ')])
  })
  return rows.map(row=>row.join(',')).join('\r\n')+'\r\n'
}
