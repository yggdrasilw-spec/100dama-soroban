const { chromium }=require(process.env.SOROBAN_PLAYWRIGHT_MODULE||"playwright");
const assert=require("node:assert/strict"), fs=require("node:fs"), path=require("node:path"), http=require("node:http");
const root=path.resolve(__dirname,".."), pageName=process.env.SOROBAN_PAGE||"index.html", baseline=process.env.SOROBAN_BASELINE==="1";
const artifact=process.env.SOROBAN_ARTIFACTS||path.join(root,".browser-results");
fs.mkdirSync(artifact,{recursive:true});
const server=http.createServer((req,res)=>{
  const name=decodeURIComponent(new URL(req.url,"http://localhost").pathname).replace(/^\/+/, "");
  const file=path.resolve(root,name||pageName);
  if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()){res.writeHead(404).end();return;}
  const types={".html":"text/html; charset=utf-8",".wav":"audio/wav",".mjs":"text/javascript",".js":"text/javascript"};
  res.writeHead(200,{"content-type":types[path.extname(file)]||"application/octet-stream","cache-control":"no-store"});
  fs.createReadStream(file).pipe(res);
});
const pause=(ms)=>new Promise(r=>setTimeout(r,ms));
let browser,base,passed=0;
const check=(value,msg)=>{assert(value,msg);passed++;};
async function mockVoice(page){
 await page.addInitScript(()=>{
   const events=window.__voiceEvents=[];
   const files=new WeakMap();
   const realFetch=window.fetch.bind(window);
   window.fetch=async (...args)=>{
     const res=await realFetch(...args), orig=res.arrayBuffer.bind(res);
     res.arrayBuffer=async()=>{const value=await orig();files.set(value,String(args[0]).split("/").at(-1));return value;};
     return res;
   };
   class Context {
     constructor(){this.state="running";this.sampleRate=44100;this.origin=performance.now()/1000;this.destination={};}
     get currentTime(){return performance.now()/1000-this.origin;}
     resume(){this.state="running";return Promise.resolve();}
     async decodeAudioData(ab){return {duration:.19,file:files.get(ab),sampleRate:44100,length:8379,numberOfChannels:1,getChannelData(){return new Float32Array(8379)}};}
     createGain(){return {gain:{value:1},connect(){},disconnect(){}};}
     createBuffer(ch,length,sr){const data=Array.from({length:ch},()=>new Float32Array(length));return {sampleRate:sr,length,numberOfChannels:ch,duration:length/sr,getChannelData:i=>data[i]};}
     createBufferSource(){
       const ctx=this;let pending=false,started=false,timer,endTimer;
       return {buffer:null,playbackRate:{value:1},onended:null,connect(){},disconnect(){},
         start(when=ctx.currentTime){
           const file=this.buffer?.__voiceFiles||this.buffer?.file;
           if(file&&file!=="wood-knock.wav"&&window.__forceWaveFailure){window.__forceWaveFailure=false;throw Error("synthetic buffer failure");}
           const delay=Math.max(0,(when-ctx.currentTime)*1000);pending=true;
           timer=setTimeout(()=>{
             if(!pending)return;started=true;
             if(file)events.push({type:file==="wood-knock.wav"?"knock-start":"wav-start",file,profile:this.buffer.__profile,rate:this.playbackRate.value,at:performance.now()});
             endTimer=setTimeout(()=>{pending=false;if(file)events.push({type:file==="wood-knock.wav"?"knock-end":"wav-end",file,at:performance.now()});this.onended?.();},this.buffer.duration*1000/(this.playbackRate?.value||1));
           },delay);
         },
         stop(){if(!pending)return;pending=false;clearTimeout(timer);clearTimeout(endTimer);const file=this.buffer?.__voiceFiles||this.buffer?.file;if(file)events.push({type:file==="wood-knock.wav"?"knock-stop":"wav-stop",file,started,at:performance.now()});}
       };
     }
   }
   window.AudioContext=Context;window.webkitAudioContext=Context;
   class Utt{constructor(text){this.text=text;this.rate=1;this.volume=1;}}
   let active=null,timer=null;
   const synth={speak(u){active=u;events.push({type:"tts-start",text:u.text,at:performance.now()});timer=setTimeout(()=>{active=null;events.push({type:"tts-end",text:u.text,at:performance.now()});u.onend?.();},180/u.rate);},
     cancel(){if(!active)return;const u=active;active=null;clearTimeout(timer);events.push({type:"tts-stop",text:u.text,at:performance.now()});u.onerror?.();}
   };
   Object.defineProperty(window,"speechSynthesis",{value:synth,configurable:true});
   window.SpeechSynthesisUtterance=Utt;
 });
}
async function feedback(page){
 const f=process.env.SOROBAN_FEEDBACK_FIXTURE;
 if(f){
  await page.route("**/edu-feedback/v1/feedback.mjs",route=>route.fulfill({path:f,contentType:"text/javascript",headers:{"access-control-allow-origin":"*"}}));
  await page.route("**/edu-feedback/v1/transport.mjs",route=>route.fulfill({body:"export const submit=()=>{throw new Error('test only')};",contentType:"text/javascript",headers:{"access-control-allow-origin":"*"}}));
 }else{
  await page.route("**/edu-feedback/v1/feedback.mjs",route=>route.fulfill({contentType:"text/javascript",headers:{"access-control-allow-origin":"*"},body:`for(const node of document.querySelectorAll('[data-edu-feedback]')){const root=node.attachShadow({mode:'open'});const btn=document.createElement('button');btn.setAttribute('aria-label','先生向け ご意見');btn.textContent=node.hasAttribute('data-edu-icon-only')?'✎':'先生向け ご意見';btn.style.cssText=node.hasAttribute('data-edu-icon-only')?'width:30px;height:30px':'min-height:44px';root.append(btn);}`}));
 }
}
async function open(w=1366,h=768,opts={}){
 console.log("new page",w,h); const page=await browser.newPage({viewport:{width:w,height:h},reducedMotion:"reduce",...opts});
 const errs=[];page.on("pageerror",e=>{errs.push(e.message);console.error("pageerror",e.message)});
 await feedback(page);await mockVoice(page);
 console.log("goto",pageName); await page.goto(base+"/"+pageName,{timeout:20000,waitUntil:"domcontentloaded"});console.log("dom ready");await page.locator(".bead-group").first().waitFor();
 await page.locator('[data-edu-feedback]').getByRole("button",{name:"先生向け ご意見"}).waitFor();
 return {page,errs};
}
async function value(page,n){check(await page.locator("#count-display").textContent()===String(n),"count "+n);}
async function audioEvents(page){return page.evaluate(()=>window.__voiceEvents.slice());}
async function pressMany(page,selector,n,delay=0){await page.evaluate(async({selector,n,delay})=>{for(let i=0;i<n;i++){document.querySelector(selector).click();if(delay)await new Promise(r=>setTimeout(r,delay));}},{selector,n,delay});}
async function countMode(page){await page.locator("#sfx-btn").click();await page.locator('[data-app="count"]').click();await pause(500);}
function safeRect(r,w){return r.width>0&&r.left>=-1&&r.right<=w+1;}
async function sizeCheck(page,w,h,mode){
 const dims=await page.evaluate(()=>{
  const box=e=>{const r=e.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height}};
  return {viewport:innerWidth,doc:document.documentElement.scrollWidth,svg:box(document.querySelector("#soroban")),
    icon:box(document.querySelector("[data-edu-feedback]").shadowRoot.querySelector("button")),
    buttons:[...document.querySelectorAll(".btn")].filter(e=>e.offsetWidth).map(box),
    count:box(document.querySelector("#count-display"))};
 });
 check(dims.doc<=w+1,`${w}/${mode} horizontal overflow`);
 check(safeRect(dims.svg,w),`${w}/${mode} board clipped`);
 check(dims.buttons.every(r=>safeRect(r,w)&&r.height>=43),`${w}/${mode} button target`);
 check(dims.icon.width<=35&&dims.icon.height<=35&&safeRect(dims.icon,w),`${w}/${mode} feedback compact`);
 check(dims.svg.bottom<=h+1,`${w}/${mode} board bottom ${dims.svg.bottom}`);
 if(mode==="count")check(dims.count.bottom<=dims.svg.top+1,"count display doesn't cover beads");
}
(async()=>{
 await new Promise(r=>server.listen(0,"127.0.0.1",r));base="http://127.0.0.1:"+server.address().port;
 browser=await chromium.launch({headless:true,timeout:20000,args:["--disable-gpu"],...(process.env.SOROBAN_CHROME?{executablePath:process.env.SOROBAN_CHROME}:{})});
 console.log("browser ready"); if(baseline){
   const {page}=await open(320,640);
   await page.screenshot({path:path.join(artifact,"before-320.png")});
   console.log("BASELINE",await page.evaluate(()=>({viewport:innerWidth,width:document.querySelector("#soroban").getBoundingClientRect().width,feedback:document.querySelector("[data-edu-feedback]").shadowRoot.querySelector("button").getBoundingClientRect().width})));
   await countMode(page);await page.evaluate(()=>window.__voiceEvents.length=0);
   await pressMany(page,"#tap-right",6,35);await pause(650);
   console.log("BASELINE_AUDIO",JSON.stringify(await audioEvents(page)));
   await page.close();return;
 }
 for(const [w,h] of [[320,640],[390,844],[768,1024],[1024,600],[1280,720],[1366,768]]){
   const {page,errs}=await open(w,h);
   await sizeCheck(page,w,h,"free");
   if(w===320||w===1366)await page.screenshot({path:path.join(artifact,`after-free-${w}.png`)});
   await page.locator('[data-app="count"]').click();await sizeCheck(page,w,h,"count");
   if(w===390||w===1366)await page.screenshot({path:path.join(artifact,`after-count-${w}.png`)});
   await page.locator('[data-app="demo"]').click();await sizeCheck(page,w,h,"demo");
   check(errs.length===0,"layout JS errors "+errs);await page.close();
 }
 {
  const {page,errs}=await open(1366,768);await countMode(page);await page.evaluate(()=>window.__voiceEvents.length=0);
  await page.locator("#sfx-btn").click();
  await page.locator("#plus-btn").click();await value(page,1);await pause(320);
  check((await audioEvents(page)).some(e=>e.type==="knock-start"&&e.file==="wood-knock.wav"),"actual recording mapped to contact event");
  await page.locator("#reset-btn").click();await pause(300);
  await page.evaluate(()=>window.__voiceEvents.length=0);
  await pressMany(page,"#tap-right",8,25);await pause(350);
  const knocks=(await audioEvents(page)).filter(e=>e.type==="knock-start");
  check(knocks.length>0&&knocks.every((e,i)=>i===0||e.at-knocks[i-1].at>=80),"rapid knocks coalesce, no late overlap");
  await page.locator("#sfx-btn").click();await page.locator("#reset-btn").click();await pause(320);await page.evaluate(()=>window.__voiceEvents.length=0);

  for(let i=1;i<=3;i++){await page.locator("#plus-btn").click();await value(page,i);await pause(260);}
  let ev=await audioEvents(page);
  check(ev.filter(e=>e.type==="wav-start").map(e=>e.file).join(",")==="num001_02_01.wav,num002_02_01.wav,num003_02_01.wav","ordinary count spoken in order");
  await page.locator("#voice-speed-select").selectOption("sprint");await page.evaluate(()=>window.__voiceEvents.length=0);
  await page.locator("#plus-btn").click();await value(page,4);await pause(300);
  check((await audioEvents(page)).some(e=>e.type==="wav-start"&&e.profile==="sprint"),"forced sprint profile selected independently of tap interval");
  await page.locator("#voice-speed-select").selectOption("normal");await page.evaluate(()=>window.__voiceEvents.length=0);
  await page.locator("#minus-btn").click();await value(page,3);await pause(300);
  check((await audioEvents(page)).some(e=>e.type==="wav-start"&&e.profile==="normal"),"forced original profile selected independently of tap interval");
  await page.locator("#voice-speed-select").selectOption("auto");
  check(!ev.some(e=>e.type==="wav-stop"),"no clipping slow count");
  await page.locator('[data-mode="2"]').click();await pause(350);
  await page.locator("#plus-btn").click();await value(page,4);await pause(250);
  await page.locator("#minus-btn").click();await value(page,2);
  await page.locator('[data-mode="1"]').click();await pause(250);
  await page.locator("#reset-btn").click();await page.evaluate(()=>window.__voiceEvents.length=0);
  await pressMany(page,"#tap-right",12,25);await value(page,12);await pause(1300);
  ev=await audioEvents(page);let wav=ev.filter(e=>e.type==="wav-start").map(e=>e.file);
  check(wav[0]==="num001_02_01.wav"&&wav.at(-1)==="num010_02_02.wav|num002_02_01.wav","burst speaks first and final whole count: "+wav);
  check(!ev.some(e=>e.type==="wav-stop"),"burst never cuts number audio");
  check(ev.some(e=>e.type==="wav-start"&&["rapid","mid","fast","sprint"].includes(e.profile))&&ev.filter(e=>e.type==="wav-start").every(e=>e.rate===1),"fast narration uses shorter profile at unchanged sample rate");
  await page.locator("#reset-btn").click();await page.evaluate(()=>{window.__voiceEvents.length=0;window.__forceWaveFailure=true;});
  await page.locator("#plus-btn").click();await value(page,1);await pause(380);
  check((await audioEvents(page)).some(e=>e.type==="tts-start"&&e.text==="いち"),"WAV start error falls back to intact number");
  await page.locator("#reset-btn").click();await value(page,0);
  await page.evaluate(()=>window.__voiceEvents.length=0);
  await pressMany(page,"#tap-right",7,15);await page.locator("#reset-btn").click();const at=await page.evaluate(()=>performance.now());await pause(800);
  await value(page,0);ev=await audioEvents(page);
  check(!ev.some(e=>e.type.endsWith("start")&&e.at>at),"no stale reading after reset");
  await page.evaluate(()=>window.__voiceEvents.length=0);
  await pressMany(page,"#tap-right",5,15);await page.locator("#voice-btn").click();const off=await page.evaluate(()=>performance.now());await pause(800);
  check(! (await audioEvents(page)).some(e=>e.type.endsWith("start")&&e.at>off),"no stale reading after off");
  await page.locator("#voice-btn").click();await page.locator('[data-unit="100"]').click();await value(page,0);
  await pause(350);await page.locator('[data-mode="10"]').click();await pause(370);await page.evaluate(()=>window.__voiceEvents.length=0);
  await page.locator("#plus-btn").click();await value(page,1000);await pause(300);
  check((await audioEvents(page)).some(e=>e.type==="wav-start"&&e.file==="num1000_02_01.wav"),"1000 recorded pronunciation");
  await pressMany(page,"#plus-btn",9,20);await value(page,10000);await pause(950);
  check((await audioEvents(page)).some(e=>e.type==="wav-start"&&e.file==="num10000_02_01.wav"),"10000 recorded pronunciation");
  check(await page.locator("#plus-btn").isDisabled(),"upper bound disabled");
  await page.locator("#minus-btn").focus();await page.keyboard.press("Enter");await value(page,9000);
  await page.locator('[data-app="free"]').click();await pause(600);
  check(errs.length===0,"count JS errors "+errs);await page.close();
 }
 {
   const {page,errs}=await open(390,844,{hasTouch:true,isMobile:true});
   await page.locator("#sfx-btn").tap();await page.locator("#voice-btn").tap();
   const g=page.locator(".bead-group").first();await g.tap();check((await g.getAttribute("aria-label")).includes("ひだり"),"bead touch moves one");
   check(await g.evaluate(e=>getComputedStyle(e).outlineStyle==="none"&&getComputedStyle(e.querySelector(".bead-focus")).stroke==="rgba(0, 0, 0, 0)"),"touch leaves no black frame");
   check(await g.locator(".bead-visual path").count()===4 && await g.locator(".bead-visual ellipse").count()===0,"front-facing symmetric bead faces and ridge; no visible end face");
   await page.locator('[data-mode="5"]').tap();await page.locator('.bead-group[data-row="0"][data-index="5"]').tap();
   check(await page.locator('.bead-group[data-row="0"][aria-label$="ひだり"]').count()===5,"tap moves group to five");
   await page.locator('[data-mode="10"]').tap();await page.locator('.bead-group[data-row="1"][data-index="0"]').tap();
   check(await page.locator('.bead-group[data-row="1"][aria-label$="ひだり"]').count()===10,"ten mode moves full row");
   await page.locator('[data-app="count"]').tap();await page.locator('[data-mode="1"]').tap();await page.locator("#tap-right").tap();await value(page,1);
   await page.locator("#tap-left").tap();await value(page,0);
   await page.locator('[data-app="free"]').tap();await page.locator('.bead-group[data-row="0"][data-index="0"]').focus();
   await page.keyboard.press("ArrowDown");check(await page.evaluate(()=>document.activeElement.dataset.row==="1"),"keyboard roving row");
   await page.keyboard.press("Enter");check(await page.locator('.bead-group[data-row="1"][aria-label$="ひだり"]').count()===1,"keyboard bead operation");
   check(await page.evaluate(()=>document.documentElement.classList.contains("keyboard-nav")&&getComputedStyle(document.activeElement.querySelector(".bead-focus")).stroke!=="rgba(0, 0, 0, 0)"),"keyboard still has visible focus");
   const trigger=page.locator("[data-edu-feedback]").getByRole("button",{name:"先生向け ご意見"});
   if(process.env.SOROBAN_FEEDBACK_FIXTURE){
     await trigger.tap();check(await page.getByRole("dialog").isVisible(),"real shared feedback dialog opens");
     check(await page.getByRole("button",{name:"送信",exact:true}).isDisabled(),"no feedback submission");
     await page.getByRole("button",{name:"閉じる"}).tap();check(!(await page.getByRole("dialog").count()),"feedback closes");
   }
   check(errs.length===0,"touch JS errors "+errs);await page.close();
 }
 {
   const {page,errs}=await open(1366,768);await page.locator("#voice-btn").click();await page.locator("#sfx-btn").click();
   await page.locator('[data-app="demo"]').click();await page.locator("#gousei-btn").click();await pause(100);await page.locator("#reset-btn").click();
   await page.locator("#kaidan-btn").click();await pause(800);await page.locator("#demo-stop").click();await page.locator("#reset-btn").click();await pause(1400);
   check(await page.locator('.bead-group[aria-label$="ひだり"]').count()===0,"old demos cannot overwrite reset");
   await page.locator("#bunkai-btn").click();await page.setViewportSize({width:1024,height:700});await pause(1100);
   check(await page.locator("#demo-stop").isDisabled(),"resize stops obsolete animation");
   await page.locator("#kaidan-btn").click();await page.waitForFunction(()=>document.querySelector("#demo-stop").disabled,{},{timeout:15000});
   for(let row=0;row<10;row++)check(await page.locator(`.bead-group[data-row="${row}"][aria-label$="ひだり"]`).count()===row+1,"stairs "+row);
   await page.locator("#bunkai-btn").click();await page.waitForFunction(()=>document.querySelector("#demo-stop").disabled,{},{timeout:20000});
   for(let row=0;row<10;row++)check(await page.locator(`.bead-group[data-row="${row}"][aria-label$="ひだり"]`).count()===row+1,"split "+row);
   await page.locator("#gousei-btn").click();await page.waitForFunction(()=>document.querySelector("#demo-stop").disabled,{},{timeout:22000});
   const bounds=await page.locator('.bead-group[data-row="0"]').evaluateAll(groups=>groups.map(g=>g.getBoundingClientRect().x));
   check(bounds.every((x,i)=>i===0||x>bounds[i-1]),"composed row ordered");
   await page.locator('[data-app="free"]').click();
   check(await page.locator('.bead-group[data-row="9"][aria-label$="ひだり"]').count()===10,"demo return preserved mathematical split");
   check(errs.length===0,"demo JS errors "+errs);await page.close();
 }
 {
   // Real browser decoder (no speech or speaker output needed); logic above uses
   // deterministic audio event doubles so the race conditions are reproducible.
   const page=await browser.newPage({viewport:{width:1280,height:720}});await feedback(page);
   await page.goto(base+"/"+pageName,{waitUntil:"domcontentloaded"});
   const decoded=page.waitForEvent("console",{predicate:m=>m.text().includes("voiceReady=true")&&m.text().includes("読込数=67"),timeout:20000});
   await page.locator("#sfx-btn").click();await decoded;
   check(true,"all 32 local recordings decode in actual Chromium WebAudio");await page.close();
 }
 console.log("PASS checks:",passed,"feedback fixture:",process.env.SOROBAN_FEEDBACK_FIXTURE?"actual module":"CI marker simulation");
})().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{await Promise.race([browser?.close(),pause(5000)]);server.closeAllConnections();server.close();process.exit(process.exitCode||0);});
