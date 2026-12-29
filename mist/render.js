'use strict'
const $=id=>document.getElementById(id)
const screenCanvas=$('glass'), video=document.createElement('video')
const imageFiles=['mirror.png','clear.png'].map(src=>Object.assign(new Image(),{src}))
const options={},clamp=(n,l=0,h=1)=>Math.max(l,Math.min(h,n))
const lerp=(a,b,t)=>a+(b-a)*t, clock=()=>performance.now()/1000
let W,H,live=false,quality=1,scale=1,started=false,vapor=0
function surface(w,h){
 const c=document.createElement('canvas')
 c.width=w;c.height=h
 return c.getContext('2d',{willReadFrequently:false})
}
// The fog clock is local to each raster cell. Neighbouring strokes never reset one another.
class Condensation{
 resize(preserve=false){
  const old=preserve&&this.active?{...this}:null
  this.k=Math.min(.68,760/Math.max(W,H))
  this.w=Math.ceil(W*this.k);this.h=Math.ceil(H*this.k)
  const count=this.w*this.h
  this.opacity=new Float32Array(count)
  this.delay=new Float32Array(count)
  this.data=new Uint8Array(count)
  this.active=false;this.dirty=true
  if(old){
   for(let j=0;j<this.h;j++)for(let i=0;i<this.w;i++){
    const from=Math.floor(j*old.h/this.h)*old.w+Math.floor(i*old.w/this.w),to=j*this.w+i
    this.data[to]=old.data[from];this.opacity[to]=old.opacity[from];this.delay[to]=old.delay[from]
   }
   this.active=true
  }
 }
 paint(a,b,r,alpha=1,hold=3){
  const {k,w,h,opacity,delay}=this
  let x=a.x*k,y=a.y*k,dx=(b.x-a.x)*k,dy=(b.y-a.y)*k,rr=Math.max(1.2,r*k)
  const left=Math.max(0,Math.floor(Math.min(x,x+dx)-rr)),right=Math.min(w-1,Math.ceil(Math.max(x,x+dx)+rr))
  const top=Math.max(0,Math.floor(Math.min(y,y+dy)-rr)),bottom=Math.min(h-1,Math.ceil(Math.max(y,y+dy)+rr))
  const inv=1/(dx*dx+dy*dy||1),invR=1/(rr*rr)
  for(let j=top;j<=bottom;j++)for(let i=left;i<=right;i++){
   let t=clamp(((i-x)*dx+(j-y)*dy)*inv)
   let f=((i-x-dx*t)**2+(j-y-dy*t)**2)*invR
   if(f>=1)continue
   const u=j*w+i,s=alpha*Math.min(1,(1-f)*2.45)
   if(s>=opacity[u]){opacity[u]=s;delay[u]=hold;this.data[u]=s*255}
  }
  this.dirty=this.active=true
 }
 fade(dt,boost=0){
  if(!this.active)return
  const {opacity,delay,data}=this
  let count=0
  for(let i=0;i<data.length;i++)if(opacity[i]>0){
   if(boost)delay[i]=0
   const elapsed=Math.max(0,dt-delay[i])
   delay[i]=Math.max(0,delay[i]-dt)
   opacity[i]=Math.max(0,opacity[i]-elapsed/options.duration-boost)
   data[i]=opacity[i]*255
   count+=data[i]>0
  }
  this.active=count>0;this.dirty=true
 }
}
const mask=new Condensation()
let running=[],beads,water,waterScale,sprites=[],waterDirty=true,lastWater=0
// Encode local surface normals in red/green and coverage in blue, including asymmetric menisci.
function beadSprite(n){
 const g=surface(64,80),pixels=g.createImageData(64,80)
 for(let j=0;j<80;j++)for(let i=0;i<64;i++){
  let y=(j-40)/35, x=(i-32)/29
  x+=.045*Math.sin(y*5+n)*y
  x*=1-y*.12
  let a=Math.atan2(y,x),r=Math.hypot(x,y)*(1+.044*Math.cos(3*a+n)+.02*Math.sin(5*a-n))
  let at=(j*64+i)*4, d=pixels.data
  d[at]=128+118*x;d[at+1]=128+118*y;d[at+2]=255;d[at+3]=255*clamp((1-r)*16)
 }
 g.putImageData(pixels,0,0);return g.canvas
}
function bead(g,x,y,r,stretch=1,n=0){
 g.drawImage(sprites[n%6],x-r*1.12,y-r*1.27*stretch,r*2.24,r*2.54*stretch)
}
function scatter(){
 if(!sprites.length)sprites=Array.from({length:6},(_,i)=>beadSprite(i))
 waterScale=Math.min(1.55,2000/Math.max(W,H))
 const w=Math.ceil(W*waterScale),h=Math.ceil(H*waterScale)
 beads=surface(w,h);water=surface(w,h)
 beads.fillStyle='rgb(128,128,0)';beads.fillRect(0,0,w,h)
 let seed=7041
 const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
 running=[]
 for(let i=0;i<W*H*options.drops/32000;i++){
  const a=rand(),b=rand(),x=a*w,y=b*h
  if(Math.abs(a-.5)<.17&&Math.abs(b-.47)<.25&&rand()<.78)continue
  const r=(.5+Math.pow(rand(),6)*4.3)*waterScale
  beads.globalAlpha=.32+rand()*.64
  bead(beads,x,y,r,.76+rand()*.26,i)
  if(r>2.8*waterScale&&rand()<.48){
   for(let j=0;j<7;j++)bead(beads,x+(rand()-.5)*r*7,y-r*rand()*9,r*rand()*.36,.88,j)
  }
 }
 for(let i=0;i<Math.ceil(W*H/150000*options.drops/100);i++){
  const x=(i%2?.05:.67)*W+rand()*.28*W,y=rand()*H
  addDrop(x,y,2.5+rand()*3.3,rand()*155)
 }
 waterDirty=true
}
function addDrop(x,y,r,length=0){
 if(!options.drops||running.length>45)return
 running.push({x,y,r,start:y-length,seed:Math.random()*50,age:0,v:5})
}
function stepDrops(dt,time){
 if(!options.drops)return
 for(let d of running){
  d.age+=dt
  let v=Math.max(0,(Math.sin(d.age*2+d.seed)+.3)*d.r*d.r*1.95)
  d.v=lerp(d.v,v,Math.min(1,dt*3))
  d.y+=dt*d.v;d.x+=Math.sin(d.seed+d.y*.07)*d.v*dt*.055
  d.r+=dt*.041
  if(d.y>H+15){d.y=d.start=-8;d.x=Math.random()*W;d.r=2.4+Math.random()*2.9;d.age=0}
 }
 // Merge overlapping moving beads, conserving their projected area.
 for(let i=0;i<running.length;i++)for(let j=running.length-1;j>i;j--){
  let a=running[i],b=running[j]
  if(Math.hypot(a.x-b.x,a.y-b.y)<a.r+b.r){
   a.r=Math.min(8,Math.hypot(a.r,b.r));a.v+=b.v;running.splice(j,1)
  }
 }
 if(time-lastWater<1/26)return
 lastWater=time
 const g=water,k=waterScale
 g.drawImage(beads.canvas,0,0)
 g.save();g.scale(k,k)
 for(let d of running){
  let len=Math.min(d.y-d.start,175)
  if(len>1){
   let grad=g.createLinearGradient(0,d.y-len,0,d.y)
   grad.addColorStop(0,'rgba(128,128,255,0)');grad.addColorStop(1,'rgba(128,128,255,.68)')
   g.strokeStyle=grad;g.lineWidth=d.r*.68;g.beginPath()
   for(let a=0;a<len;a+=3)g.lineTo(d.x+Math.sin(a*.058)*.85,d.y-a)
   g.stroke()
  }
  bead(g,d.x,d.y,d.r,1.06+Math.min(d.v*.005,.65),Math.floor(d.seed))
 }
 g.restore();waterDirty=true
}
function fit(w,h){
 const s=Math.max(W/w,H/h)
 const x=W/(w*s),y=H/(h*s)
 const anchor=live?.5:lerp(.185,.5,clamp((W/H-.65)/.9))
 return [live?-x:x,y,(1-x)*anchor+(live?x:0),(1-y)*.4]
}
const vertex=`#version 300 es
out vec2 uv;
void main(){
 vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
 gl_Position=vec4(2.*p-1.,0.,1.);
 uv=vec2(p.x,1.-p.y);
}`
const fragment=`#version 300 es
precision highp float;
in vec2 uv;
out vec4 frag;
uniform sampler2D clearView,cloudy,stroke,waterMap,grain;
uniform vec4 crop;
uniform vec2 size;
uniform float time,density,vapor;
uniform vec2 exhale;
uniform bool camera;
float noise(vec2 p){
 vec2 i=floor(p),f=fract(p);
 return texture(grain,(i+.5+f*f*(3.-2.*f))/256.).r;
}
void main(){
 vec2 p=uv*size;
 float t=time*.042;
 float broad=noise(p*.004+vec2(t,-t))*.51+noise(p*.011-vec2(t,.2*t))*.27
             +noise(p*.029+t*.43)*.14+noise(p*.061)*.08;
 float dust=texture(grain,p/256.).g-.5;
 float grit=noise(p*.31)-.5;
 vec2 distortion=vec2(grit,noise(p*.21)-.5);
 vec2 at=uv+distortion*3.6/size;
 float mask=texture(stroke,at).r;
 float wet=smoothstep(.015,.96,mask+(broad-.5+grit*.38)*1.15*mask*(1.-mask)*3.);
 float rim=smoothstep(.04,.28,mask)*(1.-smoothstep(.36,.72,mask));
 vec3 bead=texture(waterMap,uv).rgb;
 float drop=bead.b*(1.-wet);
 vec2 n=(bead.rg-.502)*2.16;
 float radial=length(n);
 vec2 coord=uv*crop.xy+crop.zw;
 vec2 lens=coord+crop.xy*(n*drop*24.+distortion*rim*4.)/size;
 vec3 sharp=textureLod(clearView,lens,0.).rgb;
 vec3 fog;
 if(camera){
  vec3 blurred=textureLod(clearView,coord+distortion*.009,4.9+density*1.2).rgb;
  float l=dot(blurred,vec3(.27,.62,.11));
  fog=mix(blurred,vec3(.45,.64,.75)+l*.3,.48);
 }else{
  fog=texture(cloudy,coord+distortion*.002).rgb;
  fog=mix(fog,vec3(.62,.77,.85),.07);
 }
 fog+=(broad-.5)*.149+grit*.036+dust*.046;
 fog+=vec3(.052,.063,.069)*(density-.8)*3.;
 float mist=(1.-wet)*min(1.,density*1.21);
 vec3 col=mix(sharp,fog,mist);
 col+=rim*vec3(.035,.054,.065);
 // Inverted image, dark upper lip, bright lower caustic and window reflection.
 vec3 refracted=textureLod(clearView,coord-.12*n*crop.xy,1.5).rgb;
 vec3 glass=mix(fog,refracted,.34)+.035;
 glass+=.32*n.y-.085*smoothstep(.48,.94,radial);
 glass+=vec3(1.1)*exp(-53.*dot(n-vec2(.29,-.51),n-vec2(.29,-.51)));
 glass+=vec3(.54)*exp(-14.*dot(n-vec2(-.15,.54),n-vec2(-.15,.54)));
 glass+=.21*smoothstep(.77,.98,radial);
 col=mix(col,glass,drop*min(1.,density*1.5));
 vec2 plume=(uv-vec2(.5,.51+vapor*.07))*size/min(size.x,size.y);
 plume.y*=1.36;
 float breath=vapor*(1.-smoothstep(.06,.37,length(plume)+.18*(broad-.5)));
 col=mix(col,vec3(.79,.87,.91)+grit*.07,breath*.5);
 if(exhale.x>0.){
  float reach=exhale.y;
  vec2 delta=uv-vec2(.5,.64-.17*reach);
  delta.x*=mix(1.,1.22,reach);
  float billow=noise(p*.008+vec2(.4*time,.85*time))*.55+broad*.45;
  float d=length(delta)+(.08+.24*reach)*(billow-.5);
  float radius=.14+.58*reach;
  float vaporMix=exhale.x*(1.-smoothstep(.08,1.,d/radius));
  vec3 veil=vec3(.84,.92,.96)+(billow-.5)*.17+grit*.04+dust*.036;
  col=mix(col,veil,vaporMix*.83);
 }
 vec2 vignette=(uv-.5)*1.35;
 col*=1.-.29*dot(vignette,vignette)*(1.-wet*.78);
 frag=vec4(col,1.);
}`
function webGL(gl){
 function compile(type,src){
  const sh=gl.createShader(type);gl.shaderSource(sh,src);gl.compileShader(sh)
  if(!gl.getShaderParameter(sh,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(sh))
  return sh
 }
 const program=gl.createProgram()
 gl.attachShader(program,compile(gl.VERTEX_SHADER,vertex))
 gl.attachShader(program,compile(gl.FRAGMENT_SHADER,fragment))
 gl.linkProgram(program)
 if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program))
 gl.useProgram(program)
 const loc=key=>gl.getUniformLocation(program,key)
 const textures=['clearView','cloudy','stroke','waterMap','grain'].map((name,i)=>{
  const tex=gl.createTexture()
  gl.activeTexture(gl.TEXTURE0+i);gl.bindTexture(gl.TEXTURE_2D,tex)
  gl.uniform1i(loc(name),i)
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,i===0?gl.LINEAR_MIPMAP_LINEAR:gl.LINEAR)
  for(let k of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,k,i===4?gl.REPEAT:gl.CLAMP_TO_EDGE)
  return tex
 })
 gl.pixelStorei(gl.UNPACK_ALIGNMENT,1)
 const noise=Uint8Array.from({length:256*256*2},()=>Math.random()*256)
 gl.texImage2D(gl.TEXTURE_2D,0,gl.RG8,256,256,0,gl.RG,gl.UNSIGNED_BYTE,noise)
 function send(i,img){
  gl.activeTexture(gl.TEXTURE0+i)
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,img)
  if(!i)gl.generateMipmap(gl.TEXTURE_2D)
 }
 send(1,imageFiles[0])
 let previous,frame=-1
 return (time,img,crop)=>{
  gl.viewport(0,0,screenCanvas.width,screenCanvas.height)
  if(previous!==img||live&&video.currentTime!==frame){
   send(0,img);previous=img;frame=video.currentTime
  }
  if(mask.dirty){
   gl.activeTexture(gl.TEXTURE2)
   gl.texImage2D(gl.TEXTURE_2D,0,gl.R8,mask.w,mask.h,0,gl.RED,gl.UNSIGNED_BYTE,mask.data)
   mask.dirty=false
  }
  if(waterDirty){send(3,water.canvas);waterDirty=false}
  gl.uniform4fv(loc('crop'),crop);gl.uniform2f(loc('size'),W,H)
  gl.uniform1f(loc('density'),options.mist/100);gl.uniform1f(loc('time'),time)
  gl.uniform1f(loc('vapor'),vapor)
  gl.uniform2f(loc('exhale'),cloud,spread)
  gl.uniform1i(loc('camera'),live?1:0);gl.drawArrays(gl.TRIANGLES,0,3)
 }
}

function canvas2D(){
 const ctx=screenCanvas.getContext('2d')
 let layer,brush,alpha
 return (time,img,[x,y,u,v])=>{
  if(!layer||layer.canvas.width!==screenCanvas.width||layer.canvas.height!==screenCanvas.height){
   layer=surface(screenCanvas.width,screenCanvas.height)
   brush=surface(mask.w,mask.h);alpha=brush.createImageData(mask.w,mask.h)
  }
  const w=layer.canvas.width,h=layer.canvas.height
  function draw(g,source){
   g.save()
   if(live){g.translate(w,0);g.scale(-1,1)}
   g.drawImage(source,-(live?1-u:u)*w/Math.abs(x),-v*h/y,w/Math.abs(x),h/y)
   g.restore()
  }
  draw(ctx,img);layer.clearRect(0,0,w,h)
  if(live)layer.filter='blur(25px)'
  draw(layer,live?img:imageFiles[0]);layer.filter='none'
  layer.fillStyle=live?'#92b7cd85':'#85b7d321';layer.fillRect(0,0,w,h)
  layer.globalCompositeOperation='soft-light';layer.globalAlpha=.48
  layer.filter='grayscale(1)';layer.drawImage(water.canvas,0,0,w,h);layer.filter='none'
  layer.globalAlpha=1
  if(mask.dirty){
   for(let i=0;i<mask.data.length;i++)alpha.data[i*4+3]=mask.data[i]
   brush.putImageData(alpha,0,0);mask.dirty=false
  }
  layer.globalCompositeOperation='destination-out';layer.drawImage(brush.canvas,0,0,w,h)
  layer.globalCompositeOperation='source-over'
  ctx.globalAlpha=Math.min(1,options.mist/90);ctx.drawImage(layer.canvas,0,0);ctx.globalAlpha=1
  if(vapor>0){
   const x=w*.5,y=h*(.51+vapor*.07)
   const halo=ctx.createRadialGradient(x,y,0,x,y,Math.min(w,h)*.37)
   halo.addColorStop(0,'rgba(200,221,232,'+vapor*.52+')')
   halo.addColorStop(1,'rgba(200,221,232,0)')
   ctx.fillStyle=halo;ctx.fillRect(0,0,w,h)
  }
  if(cloud>0){
   ctx.save();ctx.scale(w,h)
   const y=.64-.17*spread
   const plume=ctx.createRadialGradient(.5,y,.015,.5,y,.14+.55*spread)
   plume.addColorStop(0,'rgba(216,235,245,'+cloud*.85+')')
   plume.addColorStop(1,'rgba(216,235,245,0)')
   ctx.fillStyle=plume;ctx.fillRect(0,0,1,1);ctx.restore()
  }
 }
}
function resolution(){
 const dpr=Math.min(devicePixelRatio,1.6,Math.sqrt(2400000/(W*H)))*quality
 screenCanvas.width=Math.round(W*dpr);screenCanvas.height=Math.round(H*dpr)
}
function resize(){
 W=innerWidth;H=innerHeight;scale=clamp(Math.min(W,H)/800,.68,1.5)
 resolution();mask.resize(true);scatter()
}
async function initialize(){
 if(location.protocol==='file:'&&!window.handFiles){
  location.replace(new URL('雾中镜.html',location.href))
  return
 }
 await Promise.all(imageFiles.map(img=>img.decode()))
 resize()
 window.addEventListener('resize',resize)
 const gl=screenCanvas.getContext('webgl2',{alpha:false,antialias:false,powerPreference:'high-performance'})
 let render=gl?webGL(gl):canvas2D()
 screenCanvas.onwebglcontextlost=e=>e.preventDefault()
 screenCanvas.onwebglcontextrestored=()=>{render=webGL(gl);mask.dirty=waterDirty=true}
 let last=clock(),ticks=0,windowStart=last
 function loop(){
  requestAnimationFrame(loop)
  const now=clock(),dt=now-last
  if(document.hidden||dt<.014)return
  last=now
  if(now-windowStart>2){
   let fps=ticks/(now-windowStart)
   if(ticks>4&&fps<27&&quality>.56){quality*=.81;resolution()}
   if(fps>54&&quality<.97){quality=Math.min(1,quality*1.06);resolution()}
   windowStart=now;ticks=0
  }
  ticks++
  update(dt,now)
  stepDrops(Math.min(.1,dt),now)
  const img=live?video:imageFiles[1]
  if(live&&video.readyState<2)return
  render(now,img,fit(img.videoWidth||img.width,img.videoHeight||img.height))
  started=true
 }
 loop()
}

