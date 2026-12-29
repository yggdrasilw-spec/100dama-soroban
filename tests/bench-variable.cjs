const {chromium}=require(process.env.SOROBAN_PLAYWRIGHT_MODULE||"playwright"),http=require("http"),fs=require("fs"),path=require("path");
const root=path.resolve(__dirname,".."),server=http.createServer((req,res)=>{const f=path.resolve(root,new URL(req.url,"http://localhost").pathname.slice(1)||"index.html");if(!f.startsWith(root+path.sep)||!fs.existsSync(f)||!fs.statSync(f).isFile())return res.writeHead(404).end();res.writeHead(200,{"Content-Type":f.endsWith(".wav")?"audio/wav":f.endsWith(".js")?"application/javascript":"text/html; charset=utf-8"});fs.createReadStream(f).pipe(res)});
const scenarios=[
 {name:"accelerate",gaps:[450,450,350,350,260,260,180,180,120,120,120]},
 {name:"decelerate",gaps:[120,120,180,180,260,260,350,350,450,450,450]},
 {name:"jitter",gaps:[450,120,350,180,260,120,450,180,350,120,260]},
 {name:"alternating",gaps:[180,340,180,340,180,340,180,340,180,340,180]},
 {name:"direction-change",gaps:[240,180,120,120,260,180,180,450,120,120,350],dirs:[1,1,1,1,1,1,-1,-1,1,-1,1,1]},
 {name:"long-compounds",seed:20,gaps:[450,350,260,180,120,120,180,260,350,450,120]},
 {name:"unit-ten",unit:10,gaps:[350,260,180,120,180,260,450,120,260]},
 {name:"unit-hundred",unit:100,gaps:[350,260,180,120,180,260,450,120,260]},
 {name:"unit-ten-110",unit:10,seed:100,gaps:[520,499,260,259,220,219,260,219,260]},
 {name:"unit-hundred-thousands",unit:100,seed:1000,gaps:[520,499,260,259,220,219,260,219,260]},
 {name:"unit-hundred-sprint",unit:100,speed:"sprint",gaps:[350,260,180,120,180,260,450,120,260]},
 {name:"unit-ten-sprint",unit:10,seed:100,speed:"sprint",gaps:[520,499,260,259,220,219,260,219,260]},
 {name:"unit-thousands-sprint",unit:100,seed:1000,speed:"sprint",gaps:[520,499,260,259,220,219,260,219,260]}
];
(async()=>{await new Promise(r=>server.listen(0,"127.0.0.1",r));const b=await chromium.launch({headless:true,executablePath:process.env.SOROBAN_CHROME});try{
 for(const sc of scenarios.filter(sc=>!process.env.SOROBAN_BENCH_SCENARIOS||process.env.SOROBAN_BENCH_SCENARIOS.split(",").includes(sc.name))){const p=await b.newPage({viewport:{width:1280,height:720}});await p.route("**/edu-feedback/v1/feedback.mjs",r=>r.fulfill({status:200,contentType:"text/javascript",body:"",headers:{"Access-Control-Allow-Origin":"*"}}));await p.addInitScript(({syntheticTts})=>{
 window.measure={audio:[],taps:[]};let serial=0;
 const start=AudioBufferSourceNode.prototype.start;AudioBufferSourceNode.prototype.start=function(when=0,...args){if(this.buffer?.__voiceFiles){const name=this.buffer.__voiceFiles,id=++serial;window.measure.audio.push({kind:"start",id,files:name,profile:this.buffer.__profile,at:performance.now(),duration:this.buffer.duration,rate:this.playbackRate.value});this.addEventListener("ended",()=>window.measure.audio.push({kind:"end",id,files:name,at:performance.now()}));}return start.call(this,when,...args);};
 if(syntheticTts){let utter,timer;Object.defineProperty(window,"speechSynthesis",{configurable:true,value:{speak(u){utter=u;const id=++serial;window.measure.audio.push({kind:"start",id,files:"TTS:"+u.text,profile:"synthetic",at:performance.now(),rate:u.rate,pitch:u.pitch,duration:.22});timer=setTimeout(()=>{window.measure.audio.push({kind:"end",id,files:"TTS:"+u.text,at:performance.now()});utter=null;u.onend?.();},220);},cancel(){if(utter){clearTimeout(timer);const u=utter;utter=null;u.onerror?.();}}}});}
 },{syntheticTts:sc.syntheticTts});
 await p.goto("http://127.0.0.1:"+server.address().port+"/"+(process.env.SOROBAN_BENCH_PAGE||"index.html"));const ready=p.waitForEvent("console",{predicate:m=>m.text().includes("voiceReady=true")&&m.text().includes("読込数=67"),timeout:30000});await p.locator('[data-app="count"]').click();await ready;await p.waitForTimeout(200);
 if(sc.unit)await p.locator('[data-unit="'+sc.unit+'"]').click();
 if(sc.seed){await p.locator('[data-mode="10"]').click();for(let i=0;i<(sc.unit?1:2);i++){await p.locator("#plus-btn").click();await p.waitForTimeout(600);}await p.locator('[data-mode="1"]').click();}
 if(sc.speed)await p.locator("#voice-speed-select").selectOption(sc.speed);
 await p.waitForTimeout(700);await p.evaluate(async sc=>{window.measure={audio:[],taps:[]};const delay=ms=>new Promise(r=>setTimeout(r,ms));for(let i=0;i<=sc.gaps.length;i++){const dir=sc.dirs?.[i]||1,t=performance.now();document.querySelector(dir===1?"#plus-btn":"#minus-btn").click();window.measure.taps.push({n:Number(document.getElementById("count-display").textContent),dir,at:t});if(i<sc.gaps.length)await delay(sc.gaps[i]);}},sc);await p.waitForTimeout(2200);const m=await p.evaluate(()=>window.measure);
 const t=m.taps.at(-1),end=m.audio.filter(a=>a.kind==="end"),start=m.audio.filter(a=>a.kind==="start");
 const row={name:sc.name,taps:m.taps,events:m.audio,issued:m.taps.length,completed:end.length,final:t.n,firstDelay:start[0]?.at-m.taps[0].at,lastDelay:end.at(-1)?.at-t.at,lastStartDelay:start.at(-1)?.at-t.at};const line=JSON.stringify(row);if(process.env.SOROBAN_BENCH_OUTPUT)fs.appendFileSync(process.env.SOROBAN_BENCH_OUTPUT,line+"\n","utf8");else console.log(line);
 await p.close();}
 }finally{await b.close();server.closeAllConnections();server.close()}})().catch(e=>{console.error(e);server.closeAllConnections();server.close();process.exit(1)});
