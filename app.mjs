import {coins,count,change,value,settle} from './core.mjs'
import {analyse,report,restore,parse,parseJSON,letter,csv} from './formats.mjs'
const $=id=>document.getElementById(id),put=(id,v)=>$(id).textContent=v
let example,data,r,t,zh=false
const tr=(en,cn)=>zh?cn:en
function add(el,tag,text='',cls=''){
  const child=document.createElement(tag)
  child.textContent=text
  child.className=cls
  el.append(child)
  return child
}
function mix(v){
  return v.flatMap((n,i)=>n?[r.job.denoms[i]+' × '+n]:[]).join('  +  ')||'0'
}
function language(){
  document.documentElement.lang=tr('en','zh-CN')
  for(const el of document.querySelectorAll('[data-t]'))el.textContent=tr(...el.dataset.t.split('|'))
  document.title='FloatFork · '+document.querySelector('h1').textContent
  put('lang',tr('简体中文','English'))
  if(data)render()
  else put('error',tr('Example unavailable. Enter your batch.','样例不可用，请输入交易。'))
}
function load(job){
  const next=analyse(job)
  next.example=job===example
  data=next
  put('error','')
  $('work').hidden=false
  show(0,[])
}
function show(plan,path,sale){
  put('restored','')
  r=report(data,plan,path)
  t=sale??r.left.findIndex(n=>n>0)
  render()
}
function render(){
  const {job:{denoms,sales,stock},selected,drawer,steps,left,path}=r
  put('tag',data.example?tr('Market stall · Example','集市摊位 · 样例'):tr('Custom batch','自定义交易'))
  put('cost','+'+selected.cost);put('extra',mix(selected.add))
  put('total',value(denoms,drawer))
  put('balance',tr('Started with ','已有 ')+value(denoms,stock)+tr(' · Opened at ',' · 开摊 ')+value(denoms,selected.open))
  $('bins').replaceChildren()
  drawer.forEach((n,i)=>{
    const el=add($('bins'),'div','','bin')
    add(el,'span',denoms[i],'coin');add(el,'b','× '+n)
  })
  $('choice').replaceChildren(...data.plans.map((p,i)=>new Option(
    (i+1)+' / '+data.plans.length+' · +'+p.cost+'   ('+mix(p.add)+') · '+tr('need ','需 ')+p.need.join('/'),i)))
  $('choice').value=r.plan
  put('compare',tr('Minimum from empty ','空箱最低备款 ')+r.minimum+tr('   /   Separate reserves ','   /   逐笔单独备款 ')+r.separate)
  put('progress',steps.length+' / '+(steps.length+count(left))+tr(' served',' 已完成'))
  put('trace',path.map(letter).join(' → '))
  $('undo').disabled=$('restart').disabled=!path.length
  $('csv').disabled=!count(left)
  $('orders').replaceChildren()
  sales.forEach((row,i)=>{
    const button=add($('orders'),'button','','order')
    button.id='row'+i
    add(button,'b',letter(i))
    const paid=coins(row[1]).join(' + ')
    for(const v of [row[0],paid,change(row),left[i]])add(button,'span',v)
    button.ariaLabel=letter(i)+tr(' price ',' 售价 ')+row[0]+tr(' paid with ',' 实付 ')+paid+tr(' change ',' 找零 ')+change(row)+tr(' left ',' 剩余 ')+left[i]
    button.disabled=!left[i]
    button.onclick=()=>{t=i;ticket()}
  })
  ticket()
}
function ticket(){
  const d=$('detail'),{job,next,drawer}=r
  d.replaceChildren()
  job.sales.forEach((row,i)=>$('row'+i).setAttribute('aria-pressed',i===t))
  if(t===-1){
    add(d,'div',tr('Batch complete','演练结束'),'cap')
    add(d,'h2',tr('All customers served','全部交易已完成'))
    add(d,'p',tr('Sales revenue ','销售收入 ')+(value(job.denoms,drawer)-value(job.denoms,r.selected.open)))
    add(d,'p',tr('Closing mix','钱箱余额'))
    add(d,'b',mix(drawer))
    put('serve',tr('Run again','再来一次'))
    return
  }
  const {pay,immediate,risk}=next[t],row=job.sales[t]
  add(d,'div',tr('Sale ','交易 ')+letter(t)+tr('  /  Paid ','  /  实付 ')+count(coins(row[1])),'cap')
  add(d,'h2',tr('Give back ','找零 ')+change(row))
  const line=add(d,'div','','pay')
  if(!count(pay))add(line,'b',tr('Exact payment','正好付清'))
  pay.forEach((n,i)=>{
    if(!n)return
    add(line,'span',job.denoms[i],'coin');add(line,'b','× '+n)
  })
  add(d,'p',tr('Drawer after payment','交易后钱箱'))
  add(d,'b',mix(settle(job,drawer,t,pay)))
  if(risk.length){
    const note=add(d,'aside')
    add(note,'b',tr('Why use this mix?','为何这样找零？'))
    const sequence=risk.map(s=>letter(s.t)).join(' → ')
    add(note,'span',tr('Give ','若找出 ')+mix(immediate)+tr(' instead and keep using the fewest pieces. This next order fails at the last sale shown',' 并继续每次优先少给几件，以下顺序会在最后一笔失败')+' · '+sequence)
  }else add(d,'p',tr('This payout uses the fewest pieces available now and preserves every remaining order.','这次用最少件数就能保持后续任意顺序均可找零。'))
  put('serve',tr('Serve ','完成交易 ')+letter(t)+' →')
}
$('serve').onclick=()=>{
  if(t===-1)show(r.plan,[])
  else show(r.plan,[...r.path,t])
}
$('restart').onclick=()=>show(r.plan,[])
$('undo').onclick=()=>show(r.plan,r.path.slice(0,-1),r.path.at(-1))
$('choice').onchange=e=>show(Number(e.target.value),[])
$('reset').onclick=()=>load(example)
$('lang').onclick=()=>{zh=!zh;language()}
$('help').onclick=()=>$('guide').showModal()
$('close').onclick=()=>$('guide').close()
$('edit').onclick=()=>{
  const job=r?.job
  $('denoms').value=job?.denoms.join(', ')??'1, 2, 5, 10'
  $('stock').value=job?.stock.join(', ')??''
  $('data').value=job?.sales.map(([p,c,n])=>[p,coins(c).join('+'),n].join(', ')).join('\n')??''
  put('invalid','')
  $('editor').showModal()
}
$('cancel').onclick=()=>$('editor').close()
$('editor').onclose=()=>{if(!$('editor').open)$('form').reset()}
$('form').onsubmit=e=>{
  e.preventDefault()
  try{
    load(parse($('denoms').value,$('stock').value,$('data').value))
    $('editor').close()
  }catch(err){
    const messages={
      denoms:['Check denomination order and range.','请检查面额顺序和范围。'],
      stock:['Enter a count for each denomination.','请核对已有件数。'],
      number:['Use whole numbers and commas.','请使用整数和英文逗号。'],
      duplicate:['Combine identical sales in one line.','请将相同交易合并到一行。'],
      count:['At most 12 sales.','交易最多 12 笔。'],
      tender:['Use up to six listed pieces per payment.','实付需用已有面额，每笔最多 6 件。'],
      impossible:['Exact change is impossible with these denominations.','所选面额无法精确找零。'],
      budget:['Search limit reached. Try a smaller batch or fewer denominations.','超出计算预算，请减少交易或面额种类。']
    }
    put('invalid',tr(...(messages[err.message]??['Check price, payment and quantity.','请检查售价、付款和笔数。'])))
  }
}
$('restore').onclick=()=>$('file').click()
$('file').onchange=async e=>{
  const file=e.target.files[0]
  e.target.value=''
  if(!file)return
  try{
    if(file.size>1048576)throw Error('size')
    const raw=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer())
    const saved=restore(raw)
    data=saved.data
    show(saved.snapshot.plan,saved.snapshot.path)
    put('restored',tr('Report checked and restored.','报告已复算并恢复。'))
    $('choice').focus()
  }catch{
    put('restored',tr('Cannot restore. Choose an unchanged report JSON.','恢复失败。请选择原始报告 JSON。'))
  }
}
for(const id of ['csv','job','report'])$(id).onclick=()=>{
  const ext=id==='csv'?'csv':'json',a=document.createElement('a')
  const body=id==='csv'?csv(r):JSON.stringify(id==='job'?r.job:r)+'\n'
  a.href=URL.createObjectURL(new Blob([body],{type:ext==='csv'?'text/csv':'application/json'}))
  a.download='floatfork-'+id+'-'+(r.plan+1)+'-'+(r.path.map(letter).join('')||'open')+'.'+ext
  a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000)
}
try{
  const res=await fetch('./examples/stall.json')
  if(!res.ok)throw Error('sample')
  example=parseJSON(await res.text())
  load(example)
  $('reset').disabled=false
}catch{example=null}
$('edit').disabled=false
language()
