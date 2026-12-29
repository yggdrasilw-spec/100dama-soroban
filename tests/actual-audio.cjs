const {chromium}=require(process.env.SOROBAN_PLAYWRIGHT_MODULE||"playwright"),http=require("node:http"),fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const root=path.resolve(__dirname,".."),server=http.createServer((req,res)=>{const f=path.resolve(root,new URL(req.url,"http://localhost").pathname.slice(1)||"index.html");if(!f.startsWith(root+path.sep)||!fs.existsSync(f)||!fs.statSync(f).isFile())return res.writeHead(404).end();res.writeHead(200,{"Content-Type":f.endsWith(".wav")?"audio/wav":f.endsWith(".js")?"application/javascript":"text/html; charset=utf-8"});fs.createReadStream(f).pipe(res)});
(async()=>{await new Promise(r=>server.listen(0,"127.0.0.1",r));const b=await chromium.launch({headless:true,...(process.env.SOROBAN_CHROME?{executablePath:process.env.SOROBAN_CHROME}:{})});try{const p=await b.newPage({viewport:{width:1280,height:720}});await p.route("**/edu-feedback/v1/feedback.mjs",r=>r.fulfill({status:200,contentType:"text/javascript",body:"",headers:{"Access-Control-Allow-Origin":"*"}}));await p.addInitScript(()=>{
 window.actualVoices=[];window.actualKnocks=[];const start=AudioBufferSourceNode.prototype.start;
 AudioBufferSourceNode.prototype.start=function(...args){
   const buffer=this.buffer,at=performance.now();if(buffer?.__voiceFiles){
      const files=buffer.__voiceFiles;window.actualVoices.push({kind:"start",files,profile:buffer.__profile,rate:this.playbackRate.value,duration:buffer.duration,at});
      this.addEventListener("ended",()=>window.actualVoices.push({kind:"end",files,at:performance.now()}));
   }else window.actualKnocks.push({duration:buffer?.duration,at});
   return start.apply(this,args);
 };

 });await p.goto("http://127.0.0.1:"+server.address().port+"/index.html");const decoded=p.waitForEvent("console",{predicate:m=>m.text().includes("voiceReady=true")&&m.text().includes("読込数=32"),timeout:20000});await p.locator('[data-app="count"]').click();await decoded;await p.waitForTimeout(250);
 await p.locator("#plus-btn").click();await p.waitForTimeout(1000);
 await p.locator("#voice-speed-select").selectOption("sprint");
 for(let i=0;i<11;i++){await p.locator("#plus-btn").click({delay:0});await p.waitForTimeout(25);}
 await p.waitForFunction(()=>window.actualVoices.some(e=>e.kind==="end"&&e.files==="num010_02_02.wav|num002_02_01.wav"),{},{timeout:15000});
 const events=await p.evaluate(()=>({voice:window.actualVoices,knocks:window.actualKnocks}));console.log(JSON.stringify(events));
 const starts=events.voice.filter(e=>e.kind==="start");assert(starts.length>=2,"browser plays recorded voices");assert(starts.every(e=>e.rate===1),"actual buffered audio is played at original rate");assert(starts.some(e=>e.profile==="sprint"),"forced sprint count selects phoneme-specific profile");assert(starts.at(-1).files==="num010_02_02.wav|num002_02_01.wav","two-part 12 combined");assert(starts.at(-1).duration<.27,"actual sprint 12 duration below 270ms");assert(events.voice.at(-1).kind==="end","last phrase reached end");assert(events.knocks.some(e=>e.duration>.23&&e.duration<.24),"actual CC0 sound decodes and plays");assert(events.knocks.every((e,i)=>i===0||e.at-events.knocks[i-1].at>70),"no piled up impact starts");
 console.log("PASS real app audio events 8");
}finally{await b.close();server.closeAllConnections();server.close()}})().catch(e=>{console.error(e);server.closeAllConnections();server.close();process.exit(1)});
