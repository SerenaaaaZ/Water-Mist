'use strict'
let detectorPromise,session=0,stream,opening=false,previousHands=[],heartSince=0,heartDrawn=false
async function model(){
 if(!window.handFiles&&!window.handAssetPaths)await new Promise((resolve,reject)=>{
  const s=document.createElement('script')
  s.src='./vision.js';s.onload=resolve;s.onerror=reject;document.head.appendChild(s)
 })
 const embedded=window.handFiles
 const files=await Promise.all((embedded||window.handAssetPaths).map(async data=>{
  if(!embedded){
   const response=await fetch(data)
   if(!response.ok)throw Error('Unable to load '+data+' ('+response.status+')')
   return new Uint8Array(await response.arrayBuffer())
  }
  const bytes=Uint8Array.fromBase64?Uint8Array.fromBase64(data):Uint8Array.from(atob(data),v=>v.charCodeAt(0))
  if(!window.handFilesGzip)return bytes
  const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
 }))
 const url=(i,type='text/javascript')=>URL.createObjectURL(new Blob([files[i]],{type}))
 const urls=[url(0),url(1),url(2,'application/wasm')]
 try{
  const {HandLandmarker}=await import(urls[0])
  return await HandLandmarker.createFromOptions({wasmLoaderPath:urls[1],wasmBinaryPath:urls[2]},{
   baseOptions:{modelAssetBuffer:files[3],delegate:'CPU'},runningMode:'VIDEO',numHands:2,
   minHandDetectionConfidence:.52,minHandPresenceConfidence:.51,minTrackingConfidence:.5
  })
 }finally{urls.forEach(u=>URL.revokeObjectURL(u))}
}
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y)
// Estimate approach from radial motion. Keep only one tiny, in-memory luminance frame.
const motion=document.createElement('canvas')
motion.width=motion.height=64
const probe=motion.getContext('2d',{willReadFrequently:true})
let lastFrame=null,probeTime=0,approach=0
function expansion(a,b){
 let outward=0,eligible=0
 for(let cy=12;cy<=52;cy+=10)for(let cx=12;cx<=52;cx+=10){
  if(cx===32&&cy===32)continue
  let best=Infinity,still=0,movement=0
  for(let y=-3;y<=3;y++)for(let x=-3;x<=3;x++){
   let diff=0
   for(let i=-2;i<=2;i++)for(let j=-2;j<=2;j++){
    const k=(cy+i)*64+cx+j
    diff+=Math.abs(a[k]-b[k+y*64+x])
   }
   if(!x&&!y)still=diff
   diff+=12*(Math.abs(y)+Math.abs(x))
   if(diff<best){best=diff;movement=(cx-32)*x+(cy-32)*y}
  }
  if(still<90||best>still*.82)continue
  eligible++
  outward+=Math.sign(movement)
 }
 return eligible>=6&&outward>eligible*.52
}
function senseApproach(now){
 if(now-probeTime<.14)return
 let w=video.videoWidth,h=video.videoHeight,side=Math.min(w,h)*.87
 probe.drawImage(video,(w-side)/2,(h-side)/2,side,side,0,0,64,64)
 const rgba=probe.getImageData(0,0,64,64).data
 const frame=new Uint8Array(4096)
 for(let i=0;i<4096;i++)frame[i]=rgba[4*i+1]
 if(lastFrame&&now-probeTime<.5&&expansion(lastFrame,frame))approach++
 else approach=0
 if(approach>=2)vapor=Math.min(1,vapor+.42)
 lastFrame=frame;probeTime=now
}
function mixPoint(a,b,t){
 return {x:lerp(a.x,b.x,t),y:lerp(a.y,b.y,t)}
}
function project(p,crop){
 const [x,y,u,v]=crop
 return {x:(p.x-u)*W/x,y:(p.y-v)*H/y}
}
function pose(p){
 const d=(a,b)=>distance(p[a],p[b])
 const span=Math.max(1,d(0,9),d(5,17))
 const extended=[8,12,16,20].map(i=>d(i,0)>span*1.28&&d(i,0)>d(i-2,0)*1.12)
 const count=extended.filter(Boolean).length
 const pinch=d(4,8)/span
 const pointing=extended[0]&&count<=2
 const closedPinch=pinch<.32&&d(8,0)>span*1.16&&count<2
 return {span,pinch,kind:count>=3?'palm':pointing||closedPinch?'point':'pause'}
}
function wipePalm(hand,old){
 const {p,span}=hand,unit=span*options.size*.01
 const prior=old?.p||p
 const center=pts=>mixPoint(pts[0],mixPoint(pts[5],pts[17],.5),.62)
 const a=center(prior),b=center(p)
 stroke(a,b,unit*.52)
 for(let j of [1,5,9,13,17]){
  const r=unit*(j===1?.133:j===17?.089:.105)
  mask.paint(b,p[j],unit*.24)
  for(let k=j;k<j+4;k++){
   mask.paint(prior[k],p[k],r)
   if(k>j)mask.paint(p[k-1],p[k],r)
  }
 }
}
function matchingHeart(hands){
 if(hands.length!==2)return false
 const [a,b]=hands.map(h=>h.p),s=(hands[0].span+hands[1].span)*.5
 return distance(a[8],b[8])<s*.53&&distance(a[4],b[4])<s*.55&&
  distance(a[0],b[0])>s*1.2&&a[4].y-a[8].y>s*.35&&b[4].y-b[8].y>s*.35
}
function drawHeart(hands){
 const [a,b]=hands.map(h=>h.p),m=mixPoint(a[8],b[8],.5)
 const r=clamp(distance(a[0],b[0])*.39,40,Math.min(W,H)*.35)
 let last
 for(let i=0;i<=88;i++){
  const t=i*Math.PI/44
  let p={x:m.x+r*Math.sin(t)**3,y:m.y+r*(5-13*Math.cos(t)+5*Math.cos(2*t)+2*Math.cos(3*t)+Math.cos(4*t))/16}
  if(last)mask.paint(last,p,r*.13)
  last=p
 }
 beginStroke()
 secrets.heart(m.x,m.y+r*.33,r)
}
function track(landmarks,now){
 if(!started||dialogOpen()||pointers.size){previousHands=[];heartSince=0;return}
 const crop=fit(video.videoWidth||640,video.videoHeight||480)
 const pool=previousHands.filter(h=>now-h.t<.3)
 const hands=landmarks.map(pts=>{
  let p=pts.map(pt=>project(pt,crop))
  pool.sort((a,b)=>distance(a.p[0],p[0])-distance(b.p[0],p[0]))
  const old=pool.length&&distance(pool[0].p[0],p[0])<Math.min(W,H)*.33?pool.shift():null
  const reading=pose(p)
  const connected=old&&old.kind===reading.kind&&distance(old.p[8],p[8])<Math.max(W,H)*.36
  if(connected){
   const k=clamp(1-Math.exp(-(now-old.t)*23),.32,.93)
   p=p.map((pt,i)=>mixPoint(old.p[i],pt,k))
  }
  return {...reading,p,t:now,old:connected?old:null}
 })
 if(matchingHeart(hands)){
  if(!heartSince)heartSince=now
  if(now-heartSince>.34&&!heartDrawn){drawHeart(hands);heartDrawn=true}
  previousHands=[];return
 }
 heartSince=0;heartDrawn=false
 for(const h of hands){
  const {p,kind,span,pinch,old}=h
  delete h.old
  if(kind==='pause')continue
  beginStroke()
  if(kind==='palm')wipePalm(h,old)
  else{
   const r=clamp(span*.19,12*scale,43*scale)*options.size*.01*clamp(.32+pinch,.32,1.2)
   h.line=wipePoint(old?.line,p[8],now,r,true)
  }
 }
 previousHands=hands
}
function cameraStatus(name,active,title){
 $('mode').textContent=name
 $('camera').title=title;$('camera').setAttribute('aria-label',title)
 $('camera').setAttribute('aria-pressed',active)
}
function stopCamera(){
 lastFrame=null;approach=0;vapor=0;probe.clearRect(0,0,64,64)
 session++;live=opening=false;previousHands=[];heartSince=0;heartDrawn=false
 stream?.getTracks().forEach(t=>t.stop());stream=null;video.srcObject=null
 cameraStatus('虚拟镜面',false,'开启摄像头')
}
async function toggleCamera(){
 if(opening||live){stopCamera();note('已切换至虚拟镜面');return}
 const token=++session
 opening=true;dismiss()
 cameraStatus('等待授权',true,'取消开启摄像头')
 note('请允许使用摄像头，影像只在本机处理',10000)
 try{
  const media=await navigator.mediaDevices.getUserMedia({video:{facingMode:'user',width:{ideal:1280},height:{ideal:720}},audio:false})
  if(session!==token){media.getTracks().forEach(t=>t.stop());return}
  stream=media
  media.getVideoTracks()[0].onended=()=>{if(session===token){stopCamera();note('摄像头已断开')}}
  video.muted=true;video.playsInline=true;video.srcObject=stream;await video.play()
  if(session!==token)return
  live=true;opening=false;refog()
  cameraStatus('实时镜面',true,'关闭摄像头')
  note('正在准备手势识别…',8000)
 }catch(e){
  if(session!==token)return
  stopCamera()
  note((({NotAllowedError:'未获摄像头授权',NotFoundError:'未找到摄像头',NotReadableError:'摄像头被占用'})[e.name]||'摄像头不可用')+'，可直接拖动擦雾',4800)
  return
 }
 try{
  const detector=await (detectorPromise??=model())
  if(session!==token)return
  note('伸出食指写字，张开手掌擦拭，握拳暂停',4200)
  let last=-1
  while(session===token){
   if(!document.hidden&&video.readyState>=2&&video.currentTime!==last&&!dialogOpen()){
    last=video.currentTime
    const landmarks=detector.detectForVideo(video,performance.now()).landmarks
    track(landmarks,clock())
    if(!landmarks.length)senseApproach(clock())
    else {lastFrame=null;approach=0}
   }else if(document.hidden||dialogOpen())previousHands=[]
   await new Promise(r=>setTimeout(r,32))
  }
 }catch(err){
  detectorPromise=null
  if(session===token)note('手势识别暂不可用，可拖动擦拭实时镜面',5200)
 }
}
$('start').onclick=$('camera').onclick=toggleCamera
window.addEventListener('pagehide',stopCamera)
initialize().catch(err=>{console.error(err);note('镜面未能加载，请用新版 Chrome 或 Edge 重新打开',30000)})
