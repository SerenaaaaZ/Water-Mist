'use strict'
// Sample independently of the render loop, so short puffs survive slow camera frames.
class Airflow {
 constructor(rate,fft){
  this.bin=rate/fft
  this.floor=-80;this.age=0;this.rise=0;this.samples=0;this.hold=0;this.quiet=0
  this.volume=0;this.level=0;this.calibration=[]
 }
 read(wave,spectrum,dt,sensitivity){
  let power=0,mean=0
  for(const v of wave){power+=v*v;mean+=v}
  const db=10*Math.log10(Math.max(1e-10,power/wave.length-(mean/wave.length)**2))
  let total=0,peak=0,bass=0,high=0,mid=0
  for(let i=1;i<spectrum.length&&i*this.bin<7800;i++){
   const energy=10**(spectrum[i]*.1),freq=i*this.bin
   total+=energy;peak=Math.max(peak,energy)
   if(freq<380)bass+=energy
   if(freq>1400)high+=energy
   if(freq>380&&freq<1400)mid+=energy
  }
  this.age+=dt
  this.quiet=db<-88?this.quiet+dt:0
  this.volume=Math.max(clamp((db+84)/65),this.volume-dt*2.4)
  this.hold=Math.max(0,this.hold-dt)
  // Use a low percentile so a click during permission approval won't raise the gate.
  if(this.age<.55){
   if(db>-92)this.calibration.push(db)
   this.floor=this.calibration.length?[...this.calibration].sort((a,b)=>a-b)[Math.floor(this.calibration.length*.22)]:-80
   return false
  }
  const s=sensitivity*.01
  const threshold=Math.max(-47-25*s,Math.min(-27,this.floor+13-10*s))
  // Wind may be a low rumble or a broad hiss after device noise filtering.
  // Concentrated single-frequency tones should not open the gate.
  const share=peak/(total||1)
  const wind=bass>total*.54&&share<.23+s*.25
  const hiss=high>total*.16&&share<.045+s*.14
  const wide=mid>total*.27&&share<.06+s*.09
  const hit=db>threshold&&total>0&&(wind||hiss||wide)
  if(hit){
   this.rise+=dt;this.samples++
  }else{
   this.rise=Math.max(0,this.rise-dt*1.65)
   if(!this.rise)this.samples=0
  }
  if(this.samples>=3&&this.rise>.155-.1*s){
   this.hold=.7
   this.level=Math.max(this.level,clamp(.59+(db-threshold)/32))
  }
  if(!this.hold)this.level=0
  // Follow quieter rooms quickly. A sustained fan eventually becomes background.
  const tau=db<this.floor?.38:hit&&this.rise<1.7?28:1.4
  this.floor=lerp(this.floor,Math.max(-82,db),1-Math.exp(-dt/tau))
  return this.hold>0
 }
}
const defaultHint=$('micHint').textContent
let audioCtx,micStream,analyser,micTicket=0,micTimer,air,airSource
let blowPower=0,cloud=0,spread=0
function micFeedback(active,volume,message){
 for(const el of [$('mic'),$('micTools')]){
  el.style.setProperty('--level',volume.toFixed(2))
  el.classList.toggle('flowing',active)
 }
 if($('inputState').textContent!==message)$('inputState').textContent=message
}
function stopMic(){
 ++micTicket;clearInterval(micTimer)
 $('mic').hidden=$('micTools').hidden=true
 airSource?.disconnect();airSource=null
 micStream?.getTracks().forEach(t=>t.stop());micStream=null
 audioCtx?.close();audioCtx=null;analyser=null;air=null;blowPower=0
 $('breath').setAttribute('aria-pressed','false');$('breath').lastElementChild.textContent='开启麦克风'
 $('micHint').textContent=defaultHint
 micFeedback(false,0,'正在适应环境音')
}
function resumeMic(){
 if(audioCtx&&audioCtx.state!=='running')audioCtx.resume().catch(()=>{})
}
window.addEventListener('pointerdown',resumeMic)
window.addEventListener('pagehide',stopMic)
$('mic').onclick=stopMic
$('breath').onclick=async()=>{
 if(audioCtx){stopMic();return}
 const ticket=++micTicket,btn=$('breath').lastElementChild
 try{
  audioCtx=new AudioContext()
  resumeMic()
  btn.textContent='等待授权…'
  $('micHint').textContent='请允许使用麦克风。开启后先安静一秒，再轻吹。'
  const media=await navigator.mediaDevices.getUserMedia({audio:{noiseSuppression:false,autoGainControl:false,echoCancellation:false,channelCount:1}})
  if(ticket!==micTicket){media.getTracks().forEach(t=>t.stop());return}
  micStream=media
  const track=media.getAudioTracks()[0]
  track.onended=()=>{if(ticket===micTicket){stopMic();note('麦克风已断开')}}
  analyser=audioCtx.createAnalyser()
  analyser.fftSize=2048;analyser.smoothingTimeConstant=.12
  const wave=new Float32Array(analyser.fftSize),spectrum=new Float32Array(analyser.frequencyBinCount)
  airSource=audioCtx.createMediaStreamSource(media)
  airSource.connect(analyser)
  air=new Airflow(audioCtx.sampleRate,analyser.fftSize)
  $('mic').hidden=$('micTools').hidden=false
  $('inputName').textContent=track.label||'默认麦克风'
  $('inputName').title=track.label
  $('micHint').textContent='先安静一秒，再朝麦克风轻吹。若音量条有变化但未起雾，可调高灵敏度。'
  $('breath').setAttribute('aria-pressed','true');btn.textContent='关闭麦克风'
  if($('settings').open)$('micTools').scrollIntoView({block:'nearest'})
  let last=clock(),lastAudio=-1
  micTimer=setInterval(()=>{
   if(ticket!==micTicket)return
   const t=clock(),dt=clamp(t-last,.001,.1);last=t
   if(document.hidden||track.muted||audioCtx.state!=='running'){
    air.hold=air.rise=air.samples=blowPower=0
    micFeedback(false,0,track.muted?'麦克风已静音':'轻触页面恢复收音')
    return
   }
   if(audioCtx.currentTime===lastAudio)return
   lastAudio=audioCtx.currentTime
   analyser.getFloatTimeDomainData(wave)
   analyser.getFloatFrequencyData(spectrum)
   const active=air.read(wave,spectrum,dt,options.sensitivity)
   if(active&&!blowPower)spread=0
   blowPower=active?air.level:0
   micFeedback(active,air.volume,active?'检测到吹气 · 起雾中':air.age<.55?'正在适应环境音':air.quiet>2?'未收到声音，请检查输入':'等待吹气')
  },25)
 }catch(err){
  if(ticket!==micTicket)return
  stopMic()
  $('micHint').textContent=({NotAllowedError:'麦克风未获授权，请检查浏览器的麦克风权限。',NotFoundError:'没有找到麦克风，请检查输入设备。',NotReadableError:'麦克风被占用，关闭其他录音应用后重试。'})[err.name]||'无法启动麦克风，请使用新版 Chrome 或 Edge。'
 }
}
function breathFrame(dt){
 if(blowPower){
  cloud=Math.min(1,cloud+dt*(2+blowPower*3))
  spread=Math.min(1,spread+dt*(.96+blowPower*.72))
 }else{
  cloud=Math.max(0,cloud-dt*.35)
  spread=cloud?Math.min(1,spread+dt*.6):0
 }
}
