'use strict'
// An ephemeral layer for the three replies. It never intercepts input or records a drawing.
const secrets=(()=>{
 const canvas=$('glimmer'),g=canvas.getContext('2d')
 const tau=Math.PI*2,rand=Math.random
 const len=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y)
 let knocks=[],effects=[],pending=new Set(),dirty=false
 const smooth=t=>{t=clamp(t);return t*t*(3-2*t)}
 const pulse=(t,end)=>smooth(t/.48)*smooth((end-t)/1.55)
 function clear(){
  effects=[];knocks=[];pending.clear()
  g.clearRect(0,0,W,H);dirty=false
 }
 function fire(type,x,y,r){
  const start=clock()
  if(effects.some(e=>e.type===type&&start-e.start<1.4))return
  if(x<0||x>W||y<0||y>H)return
  const stars=Array.from({length:65},()=>({angle:rand()*tau,dist:rand(),seed:rand(),speed:.3+rand()}))
  effects.push({type,x,y,r,start,stars,life:type==='moon'?9:7,step:0})
  if(effects.length>5)effects.shift()
 }
 function follow(path,p,air){
  const now=clock()
  if(!path){
   path={air,points:[p],time:now,last:now,length:0,origin:p,still:now}
   if(air)pending.add(path)
   return path
  }
  if(path.done)return path
  path.last=now
  if(air){
   if(len(path.origin,p)>18*scale){path.origin=p;path.still=now}
   if(now-path.still>2.3){
    path.done=true;pending.delete(path)
    fire('cat',p.x,p.y,scale*36)
    return path
   }
  }
  const d=len(p,path.points.at(-1))
  if(d<Math.max(2.5,scale*4))return path
  path.length+=d;path.points.push(p)
  if(path.points.length>850){path.done=true;pending.delete(path)}
  if(air&&path.points.length>=10&&len(path.points[0],p)<path.length*.052){
   const reply=shape(path)
   if(reply){finish(path,reply)}
  }
  return path
 }
 // Detect a closed silhouette in either direction. A heart has two lobes, a dip
 // on the top arc and a narrower lower half. A circle has a stable radius.
 function shape(path){
  const pts=path.points,n=pts.length
  if(n<9)return null
  const xs=pts.map(p=>p.x),ys=pts.map(p=>p.y)
  const l=Math.min(...xs),t=Math.min(...ys)
  const w=Math.max(...xs)-l,h=Math.max(...ys)-t
  if(Math.min(w,h)<66*scale||w/h<.58||w/h>1.72)return null
  const gap=len(pts[0],pts.at(-1))
  if(gap>.36*Math.min(w,h)||path.length>4.9*Math.max(w,h))return null
  const cx=l+w*.5,cy=t+h*.5
  let dip=1,left=1,right=1,base=0,area=0,dev=0
  for(let i=0;i<n;i++){
   const a=pts[i],b=pts[(i+1)%n]
   area+=a.x*b.y-b.x*a.y
   const samples=Math.ceil(len(a,b)/4)
   for(let j=0;j<samples;j++){
    const x=(lerp(a.x,b.x,j/samples)-cx)/w,y=(lerp(a.y,b.y,j/samples)-t)/h
    if(Math.abs(x)<.065)dip=Math.min(dip,y)
    if(x<-.12)left=Math.min(left,y)
    if(x>.12)right=Math.min(right,y)
    if(y>.82)base=Math.max(base,Math.abs(x))
    dev+=Math.abs(Math.hypot(x,y-.5)-.5)*len(a,b)/samples
   }
  }
  const fill=Math.abs(area)/(2*w*h),r=Math.min(w,h)*.5
  if(fill<.37||fill>.97)return null
  if(dip-Math.max(left,right)>.065&&dip<.62&&base<.37)return ['heart',cx,cy,r]
  if(fill>.62&&fill<.91&&dev/(path.length+gap)<.066&&dip<.12)return ['moon',cx,cy,r]
  return null
 }
 function finish(path,reply){
  pending.delete(path)
  if(path.done)return
  path.done=true
  const now=clock(),p=path.origin
  if(!path.air&&path.length<16*scale&&now-path.time<.55){
   knocks=knocks.filter(k=>now-k.time<1.45&&len(p,k)<54*scale)
   knocks.push({...p,time:now})
   if(knocks.length===3){fire('cat',p.x,p.y,scale*36);knocks=[]}
   return
  }
  if(!path.air)knocks=[]
  const found=reply||shape(path)
  if(found)fire(...found)
 }
 function halo(x,y,r,rgb,intensity){
  const glow=g.createRadialGradient(x,y,0,x,y,r)
  glow.addColorStop(0,'rgba('+rgb+','+intensity+')')
  glow.addColorStop(.36,'rgba('+rgb+','+intensity*.43+')')
  glow.addColorStop(1,'rgba('+rgb+',0)')
  g.fillStyle=glow;g.fillRect(x-r,y-r,r*2,r*2)
 }
 function spark(x,y,r,warm=false){
  halo(x,y,r*3,warm?'255,189,101':'178,224,255',.69)
  g.fillStyle=warm?'#fff4ce':'#effaff'
  g.beginPath();g.moveTo(x,y-r*1.5)
  g.quadraticCurveTo(x+r*.06,y-r*.1,x+r,y)
  g.quadraticCurveTo(x+r*.06,y+r*.1,x,y+r*1.5)
  g.quadraticCurveTo(x-r*.06,y+r*.1,x-r,y)
  g.quadraticCurveTo(x-r*.06,y-r*.1,x,y-r*1.5);g.fill()
 }
 function moon(e,t){
  const r=e.r,rad=clamp(r*.49,21,130),light=pulse(t,e.life)
  g.globalAlpha=light
  halo(0,0,r*1.65,'12,37,76',.9)
  for(const star of e.stars){
   const a=star.angle+t*.022,d=(.58+star.dist*.97)*r
   const twinkle=.5+.5*Math.sin(t*star.speed*3+star.seed*66)
   g.globalAlpha=light*(.46+twinkle*.54)
   spark(Math.cos(a)*d,Math.sin(a)*d,(star.seed>.81?4.6:1.45)*(.54+twinkle)*scale)
  }
  g.globalAlpha=light
  g.save();g.translate(0,Math.sin(t*1.3)*4*scale);g.rotate(-.44)
  halo(0,0,rad*2.1,'205,232,255',.57)
  const gold=g.createLinearGradient(-rad,-rad,rad,rad)
  gold.addColorStop(0,'#fff');gold.addColorStop(.65,'#fff2cb');gold.addColorStop(1,'#efc682')
  g.fillStyle=gold;g.shadowColor='#ffe8ad';g.shadowBlur=18
  // Two intersecting circular arcs form a thin crescent, with no cut-out disk.
  const angle=Math.acos(.29)
  g.beginPath();g.arc(0,0,rad,angle,tau-angle)
  g.arc(rad*.58,0,rad,Math.PI+angle,Math.PI-angle,true);g.closePath();g.fill()
  g.restore()
  spark(rad*.29,-rad*.18,(7+2*Math.sin(t*3))*scale,true)
  spark(rad*.71,-rad*.56,3.1*scale,true)
  for(let n=0;n<3;n++){
   const age=(t-1.05-n*1.92)/1.32
   if(age<0||age>1)continue
   const dx=W*(.74+.12*n-.68*age)-e.x,dy=H*(.04+n*.064+.38*age)-e.y
   g.globalAlpha=light*Math.sin(age*Math.PI)
   let trail=g.createLinearGradient(dx,dy,dx+W*.16,dy-H*.089)
   trail.addColorStop(0,'#fffcde');trail.addColorStop(1,'#fff0')
   g.lineWidth=1.3*scale;g.strokeStyle=trail
   g.beginPath();g.moveTo(dx,dy);g.lineTo(dx+W*.16,dy-H*.089);g.stroke()
   spark(dx,dy,4.6*scale,true)
  }
 }
 function heartPoint(a,r){
  return [r*Math.sin(a)**3,r*(2-13*Math.cos(a)+5*Math.cos(2*a)+2*Math.cos(3*a)+Math.cos(4*a))/16]
 }
 function heart(e,t){
  const light=pulse(t,e.life),r=clamp(e.r*.49,24,108)
  const beat=t%1.85,thump=1+.14*Math.exp(-((beat-.31)**2)/.011)+.085*Math.exp(-((beat-.6)**2)/.021)
  const size=r*thump,progress=smooth(t/1.52)
  g.globalAlpha=light
  halo(0,0,r*2.25,'255,154,80',.38)
  g.lineCap='round';g.lineJoin='round'
  g.beginPath()
  for(let i=0;i<=120;i++)g.lineTo(...heartPoint(i*tau*progress/120,size))
  g.save()
  g.shadowColor='#ffa346';g.shadowBlur=13;g.lineWidth=5*scale;g.strokeStyle='#ffb35caa';g.stroke()
  g.shadowBlur=5;g.lineWidth=1.85*scale;g.strokeStyle='#fff9d9';g.stroke();g.restore()
  if(progress<1)spark(...heartPoint(progress*tau,size),7*scale,true)
  for(let star of e.stars){
   if(star.angle>progress*tau)continue
   const age=(star.dist+t*.27*star.speed)%1
   const [x,y]=heartPoint(star.angle,size*(1+age*age*1.3))
   g.globalAlpha=light*(1-age)
   spark(x+Math.sin(t+star.seed*7)*age*r*.23,y-age*age*r*.82,(1.6+star.seed**5*5.5)*scale,true)
  }
 }
 function paw(e,i){
  const size=e.r,side=e.x>W*.5?-1:1
  const dx=(side*(i-3.5)*1.48)*size,dy=((3.5-i)*.88+(i%2-.5)*.72)*size
  const theta=side*.92+(i%2-.5)*.38
  function mark(x,y,r){
   const p={x:e.x+dx+size*(x*Math.cos(theta)-y*Math.sin(theta)),y:e.y+dy+size*(x*Math.sin(theta)+y*Math.cos(theta))}
   mask.paint(p,p,size*r)
  }
  mark(0,.12,.26);mark(-.14,.21,.16);mark(.14,.21,.16)
  for(let j=0;j<4;j++)mark((j-1.5)*.24,-.26+.084*(j-1.5)**2,.116)
 }
 function cat(e,t){
  const r=e.r
  while(e.step<8&&t>e.step*.29)paw(e,e.step++)
  for(let i=0;i<e.step;i++){
   g.globalAlpha=clamp(1-(t-i*.29)*1.5)
   const side=e.x>W*.5?-1:1
   spark(side*(i-3.5)*1.48*r,((3.5-i)*.88+(i%2-.5)*.72-.5)*r,4*scale,true)
  }
  if(t<2)return
  const u=t-2
  g.globalAlpha=pulse(u,e.life-2)
  const dx=clamp(e.x,2*r,W-2*r)-e.x
  const dy=(e.y>r*4?-2.35:2.35)*r
  g.translate(dx,dy+(1-smooth(u/.65))*r*.6);g.scale(r,r);g.rotate(.08*Math.sin(u*2.1))
  halo(0,0,2,'19,48,68',.65)
  g.lineJoin='round';g.lineCap='round';g.strokeStyle='#fff6da';g.lineWidth=.066
  g.shadowBlur=8;g.shadowColor='#ffb959'
  g.stroke(new Path2D('M-1 -.12 Q-1.14 -.72 -1 -1.17 Q-.6 -1.05 -.38 -.65 Q0 -.74 .38 -.65 Q.65 -1.06 1 -1.17 Q1.14 -.72 1 -.12 C1.46 1.1 -1.46 1.1 -1 -.12Z'))
  g.stroke(new Path2D('M-.15 .15 Q-.09 .26 0 .14 Q.09 .26 .15 .15 M0 .14 V.08 M-.056 .066 H.056'))
  for(const sign of [-1,1]){
   g.save();g.scale(sign,1)
   if((u>1.05&&u<1.28)||(sign===1&&u>2.22&&u<2.92)){
    g.stroke(new Path2D('M.29 -.06 Q.43 -.2 .57 -.06'))
   }else{
    g.fillStyle='#fff9de';g.beginPath();g.ellipse(.43,-.105,.065,.102,0,0,tau);g.fill()
   }
   g.stroke(new Path2D('M.78 .07 L1.44 -.02 M.78 .23 L1.39 .35'))
   halo(.54,.17,.23,'255,150,115',.86)
   g.restore()
  }
  spark(1.24,-.83,.145,true)
 }
 function frame(now){
  if(dialogOpen())pending.clear()
  for(const path of pending)if(now-path.last>.33)finish(path)
  if(!effects.length&&!dirty)return
  const k=Math.min(devicePixelRatio,1.5)
  if(canvas.width!==Math.round(W*k)||canvas.height!==Math.round(H*k)){
   canvas.width=Math.round(W*k);canvas.height=Math.round(H*k)
  }
  g.setTransform(k,0,0,k,0,0);g.clearRect(0,0,W,H)
  effects=effects.filter(e=>now-e.start<e.life)
  for(const e of effects){
   g.save();g.translate(e.x,e.y)
   const draw={moon,heart,cat}[e.type]
   draw(e,now-e.start);g.restore()
  }
  dirty=effects.length>0
 }
 window.addEventListener('resize',clear)
 return {follow,finish,clear,frame,heart:(x,y,r)=>fire('heart',x,y,r)}
})()
