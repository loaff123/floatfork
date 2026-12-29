import {readFileSync,statSync} from 'node:fs'
import {isDeepStrictEqual} from 'node:util'
import {analyse,report,csv,parseJSON,number,letter} from './formats.mjs'
import example from './examples/stall.json' with {type:'json'}
function read(path){
  const file=statSync(path)
  if(!file.isFile()||file.size>1048576)throw Error('Invalid file or too large')
  return new TextDecoder('utf-8',{fatal:true}).decode(readFileSync(path))
}
try{
  const [cmd,...args]=process.argv.slice(2)
  const n=args.length
  if(!(cmd==='demo'&&!n||cmd==='verify'&&n===2||['plan','csv'].includes(cmd)&&n>=1&&n<=3))
    throw Error('demo | plan input.json [planNumber [order]] | csv input.json [planNumber [order]] | verify input.json report.json')
  const data=analyse(cmd==='demo'?example:parseJSON(read(args[0])))
  if(cmd==='verify'){
    const raw=read(args[1]),saved=JSON.parse(raw)
    if(raw.trim()!==JSON.stringify(saved)||!isDeepStrictEqual(saved,report(data,saved.plan,saved.path)))throw Error('Report mismatch')
    console.log('Verified')
  }else if(cmd==='demo'){
    const r=report(data)
    console.log('Minimum',r.minimum,'Separate',r.separate,'Add',r.selected.cost,'Opening',r.drawer.join(','))
    for(const [i,opt] of r.next.entries())console.log(letter(i),opt.pay.join(','),'risk after myopic',opt.risk.map(s=>letter(s.t)).join('')||'-')
  }else{
    const path=args[2]??''
    if(!/^[A-F]{0,12}$/.test(path))throw Error('path')
    const out=report(data,n===1?0:number(args[1])-1,Array.from(path,c=>c.charCodeAt(0)-65))
    if(cmd==='plan')console.log(JSON.stringify(out))
    else process.stdout.write(csv(out))
  }
}catch(e){console.error(e instanceof SyntaxError?'Invalid JSON':e.code?'Cannot read file':e.message);process.exitCode=1}
