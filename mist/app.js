'use strict'
const intro=$('intro'),pointers=new Map(),dialogs=[$('settings'),$('help')]
let toastTimer,echoTimer,echoPending=false,resetting=false,lastDrop=0
const dialogOpen=()=>dialogs.some(d=>d.open)
function note(text,duration=2600){
 clearTimeout(toastTimer)
 $('toast').textContent=text
 toastTimer=setTimeout(()=>$('toast').textContent='',duration)
}
function dismiss(){
 if(!intro.hidden){intro.hidden=true;intro.inert=true}
 $('echo').classList.remove('show')
}
function beginStroke(){
 dismiss();echoPending=true;resetting=false
}
function stroke(a,b,r){
 mask.paint(a,b,r)
 const len=Math.hypot(b.x-a.x,b.y-a.y)
 if(len>1&&clock()-lastDrop>.095&&Math.random()<.38){
  const sign=Math.random()<.5?-1:1,k=sign*r*.9/len
  addDrop(b.x+(b.y-a.y)*k,b.y-(b.x-a.x)*k,1.8+Math.random()*2.5)
  lastDrop=clock()
 }
}
function wipePoint(prev,p,now,r,air=false){
 const a=prev?.p||p
 const speed=prev?Math.hypot(p.x-a.x,p.y-a.y)/Math.max(.01,now-prev.t):0
 const radius=lerp(prev?.r||r,r*clamp(1.08-speed/4400,.72,1.08),.46)
 stroke(a,p,radius)
 return {p,t:now,r:radius,path:secrets.follow(prev?.path,p,air)}
}
function trace(e){
 const point={x:e.clientX,y:e.clientY}
 const pressure=e.pointerType==='pen'?.6+e.pressure:1
 const prev=pointers.get(e.pointerId)
 pointers.set(e.pointerId,wipePoint(prev,point,e.timeStamp*.001,32*scale*options.size*.01*pressure))
}
screenCanvas.onpointerdown=e=>{
 if(!started||e.button!==0||dialogOpen())return
 screenCanvas.setPointerCapture(e.pointerId);beginStroke();trace(e)
}
screenCanvas.onpointermove=e=>{
 if(!pointers.has(e.pointerId))return
 const batch=e.getCoalescedEvents?.()
 if(batch?.length)for(const sample of batch)trace(sample)
 else trace(e)
}
screenCanvas.onpointerup=e=>{
 const line=pointers.get(e.pointerId)
 if(line)secrets.finish(line.path)
 pointers.delete(e.pointerId)
}
screenCanvas.onpointercancel=screenCanvas.onlostpointercapture=e=>pointers.delete(e.pointerId)
window.addEventListener('blur',()=>pointers.clear())
function refog(){
 secrets.clear()
 resetting=true;echoPending=false;$('echo').classList.remove('show')
 scatter()
}
$('reset').onclick=()=>{refog();note('雾气重新凝结',1500)}
$('home').onclick=()=>{
 stopCamera();stopMic();refog();note('');intro.hidden=false;intro.inert=false
}
for(const d of dialogs){
 d.querySelector('button.close').onclick=()=>d.close()
 d.onclick=e=>{
  if(e.target!==d)return
  const r=d.getBoundingClientRect()
  if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)d.close()
 }
}
$('guide').onclick=()=>$('help').showModal()
$('adjust').onclick=()=>$('settings').showModal()
$('full').onclick=async()=>{
 try{
  if(document.fullscreenElement)await document.exitFullscreen()
  else await document.documentElement.requestFullscreen()
 }catch{note('当前浏览器不支持全屏')}
}
document.onfullscreenchange=()=>{
 const b=$('full'),on=!!document.fullscreenElement
 b.title=on?'退出全屏':'全屏';b.setAttribute('aria-label',b.title)
 b.querySelector('path').setAttribute('d',on?'M8 3v5H3m13-5v5h5M8 21v-5H3m13 5v-5h5':'M3 9V4h5m8 0h5v5M3 15v5h5m8 0h5v-5')
}
for(const input of document.querySelectorAll('input')){
 input.oninput=()=>{
  options[input.id]=input.valueAsNumber
  input.previousElementSibling.value=input.value+(input.id==='duration'?' 秒':'%')
  if(input.id==='drops'&&W)scatter()
 }
 input.oninput()
}
$('defaults').onclick=()=>{
 for(const input of document.querySelectorAll('input')){input.value=input.defaultValue;input.oninput()}
 stopMic()
}
function update(dt,time){
 secrets.frame(time)
 breathFrame(dt)
 vapor=Math.max(0,vapor-dt*.27)
 if(resetting)vapor=Math.min(1,vapor+dt*3)
 mask.fade(dt,resetting?dt*1.8:blowPower?dt*(1.45+blowPower*1.25):0)
 if(!mask.active){
  resetting=false
  if(echoPending&&!pointers.size){
   echoPending=false
   $('echo').classList.add('show');clearTimeout(echoTimer)
   echoTimer=setTimeout(()=>$('echo').classList.remove('show'),5200)
  }
 }
}
