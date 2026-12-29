// Amounts are whole multiples of a user-chosen unit. Count vectors run
// from the smallest denomination to the largest.
const integer=(v,lo,hi)=>Number.isInteger(v)&&v>=lo&&v<=hi
export const count=v=>v.reduce((a,b)=>a+b,0)
export const value=(denoms,v)=>v.reduce((a,b,i)=>a+b*denoms[i],0)
function lex(a,b){
  for(let i=0;i<a.length;i++)if(a[i]!==b[i])return a[i]-b[i]
  return 0
}
function fits(need,have){
  for(let i=0;i<need.length;i++)if(need[i]>have[i])return false
  return true
}
export const coins=t=>Array.isArray(t)?t:[t]
export const change=([price,t])=>count(coins(t))-price
export const deposit=(job,type)=>job.denoms.map(d=>coins(job.sales[type][1]).filter(v=>v===d).length)
export function validate(job){
  if(!job||Object.keys(job).sort().join()!=='denoms,sales')throw Error('fields')
  const {denoms,sales}=job
  if(!Array.isArray(denoms)||!integer(denoms.length,2,6))throw Error('denoms')
  let last=0
  for(const d of denoms){
    if(!integer(d,last+1,10000))throw Error('denoms')
    last=d
  }
  if(!Array.isArray(sales)||!integer(sales.length,1,6))throw Error('sales')
  const seen=new Set()
  let n=0
  for(const row of sales){
    if(!Array.isArray(row)||row.length!==3)throw Error('sale')
    const pieces=coins(row[1])
    if(!integer(pieces.length,1,6))throw Error('tender')
    for(let i=0;i<pieces.length;i++){
      if(!denoms.includes(pieces[i])||i&&pieces[i-1]>pieces[i])throw Error('tender')
    }
    if(!integer(row[0],1,count(pieces))||!integer(row[2],1,12))throw Error('sale')
    const key=row[0]+','+row[1]
    if(seen.has(key))throw Error('duplicate')
    seen.add(key)
    n+=row[2]
  }
  if(n>12)throw Error('count')
  return job
}
export const limits=Object.freeze({enumerate:100000,payouts:500,pairs:1500000,checks:30000000,front:3000})
function limit(){throw Error('budget')}
function payments(denoms,due){
  const row=denoms.map(()=>0),all=[]
  let visits=0
  function visit(i,left){
    if(++visits>limits.enumerate)limit()
    if(i===0){
      if(left%denoms[0]===0){
        row[0]=left/denoms[0]
        all.push(row.slice())
        if(all.length>limits.payouts)limit()
      }
      return
    }
    for(let k=0;k*denoms[i]<=left;k++){
      row[i]=k
      visit(i-1,left-k*denoms[i])
    }
  }
  visit(denoms.length-1,due)
  return all.sort((a,b)=>count(a)-count(b)||lex(a,b))
}
export function settle(job,stock,type,pay){
  const tender=deposit(job,type)
  return stock.map((n,i)=>n-pay[i]+tender[i])
}
export function prepare(input){
  const job=structuredClone(validate(input)),{denoms,sales}=job
  const root=sales.map(r=>r[2]),memo=new Map()
  const payouts=sales.map(row=>payments(denoms,change(row)))
  const stats={pairs:0,checks:0,states:0}
  // Sort by piece count. A later distinct vector cannot dominate an
  // earlier one, and equally long distinct vectors are incomparable.
  function merge(a,b,combine){
    stats.pairs+=a.length*b.length
    if(stats.pairs>limits.pairs)limit()
    const unique=new Map()
    for(const x of a)for(const y of b){
      const v=combine(x,y)
      unique.set(v.join(),v)
      if(unique.size>50000)limit()
    }
    const sorted=Array.from(unique.values(),v=>[count(v),v]).sort((a,b)=>a[0]-b[0])
    let shorter=0,prev=-1
    const keep=[]
    outer:for(const [n,v] of sorted){
      if(prev!==n){prev=n;shorter=keep.length}
      for(let i=0;i<shorter;i++){
        if(++stats.checks>limits.checks)limit()
        if(fits(keep[i],v))continue outer
      }
      keep.push(v)
      if(keep.length>limits.front)limit()
    }
    return keep
  }
  const after=(r,t)=>r.map((n,i)=>n-Number(t===i))
  function solve(r){
    const key=r.join()
    if(memo.has(key))return memo.get(key)
    stats.states++
    const cases=[]
    for(let t=0;t<r.length;t++)if(r[t]){
      // For this next sale any payout and any future minimum suffice.
      const bank=deposit(job,t)
      const prev=merge(solve(after(r,t)),payouts[t],(need,pay)=>
        need.map((n,i)=>pay[i]+Math.max(0,n-bank[i])))
      cases.push(prev)
    }
    // All possible arrivals must be covered by the SAME current drawer.
    cases.sort((a,b)=>a.length-b.length)
    let front=cases.shift()??[denoms.map(()=>0)]
    for(const other of cases)front=merge(front,other,(x,y)=>x.map((v,i)=>Math.max(v,y[i])))
    memo.set(key,front)
    return front
  }
  const front=solve(root).sort((a,b)=>value(denoms,a)-value(denoms,b)||count(a)-count(b)||lex(a,b))
  function inspect(stock,r,t){
    if(!Array.isArray(stock)||stock.length!==denoms.length||!Array.from(stock).every(v=>integer(v,0,1000000))||
       !Array.isArray(r)||r.length!==root.length||!Array.from(r).every((v,i)=>integer(v,0,root[i]))||
       !integer(t,0,r.length-1)||!r[t])throw Error('state')
    const future=solve(after(r,t))
    let immediate=null
    for(const pay of payouts[t]){
      if(!fits(pay,stock))continue
      immediate??=pay
      const next=settle(job,stock,t,pay)
      if(future.some(v=>fits(v,next)))return {pay:pay.slice(),immediate:immediate.slice()}
    }
    return {pay:null,immediate:immediate?.slice()??null}
  }
  return {front:front.map(v=>v.slice()),payouts:structuredClone(payouts),stats,
    inspect,choose:(stock,r,t)=>inspect(stock,r,t).pay}
}
