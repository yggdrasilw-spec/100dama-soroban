const assert=require("node:assert/strict"),fs=require("fs"),path=require("path"),{prepare}=require("../voice-speed.js");
const root=path.resolve(__dirname,".."),names=[...new Set([...fs.readFileSync(path.join(root,"index.html"),"utf8").matchAll(/"(num\d+_\d+_\d+\.wav)"/g)].map(m=>m[1]))].filter(n=>Number(n.match(/num(\d+)/)[1])<=100).sort();
let checks=0;
function check(x,msg){assert(x,msg);checks++}
function read(name){const b=fs.readFileSync(path.join(root,name));let pos=12,sr,ch,bits,data;while(pos+8<=b.length){let tag=b.toString("ascii",pos,pos+4),len=b.readUInt32LE(pos+4);pos+=8;if(tag==="fmt "){ch=b.readUInt16LE(pos+2);sr=b.readUInt32LE(pos+4);bits=b.readUInt16LE(pos+14);}if(tag==="data")data=b.subarray(pos,pos+len);pos+=len+(len%2);}assert.equal(bits,16);const a=new Float32Array(data.length/(ch*2));for(let i=0;i<a.length;i++)for(let j=0;j<ch;j++)a[i]+=data.readInt16LE((i*ch+j)*2)/32768/ch;return {a,sr};}
let total=0,compressed=0,sprintTotal=0;const duration={};
for(const name of names){const {a,sr}=read(name),normal=prepare(a,sr,"normal"),brisk=prepare(a,sr,"brisk"),rapid=prepare(a,sr,"rapid",name,brisk),mid=prepare(a,sr,"mid",name,rapid),fast=prepare(a,sr,"fast",name,mid),sprint=prepare(a,sr,"sprint",name,fast);
 check(normal.samples===a,"normal recording unmodified "+name);
 check(brisk.samples.length<=a.length&&rapid.samples.length<=brisk.samples.length,"monotone profile lengths "+name);
 check(rapid.samples.length>=a.length*.66,"limited compression "+name);
 check(rapid.samples.every(v=>Number.isFinite(v)&&Math.abs(v)<=1),"finite, unclipped samples "+name);
 check(rapid.cuts.every(c=>c.correlation>=.65&&c.end>c.start),"phase aligned edits "+name);
 check(rapid.original-rapid.trimmed-rapid.removed===rapid.samples.length,"exact accounting "+name);
 check(mid.samples.length<=rapid.samples.length&&fast.samples.length<=mid.samples.length&&sprint.samples.length<=fast.samples.length,"intermediate lengths monotonic "+name);
 check(mid.samples.every(v=>Number.isFinite(v)&&Math.abs(v)<=1)&&fast.samples.every(v=>Number.isFinite(v)&&Math.abs(v)<=1),"intermediate finite "+name);
 check([...mid.cuts,...fast.cuts].every(c=>c.correlation>=.57&&c.end>c.start),"intermediate phase seams "+name);
 check(sprint.samples.length<=rapid.samples.length&&sprint.samples.length>=sr*.09,"sprint length safely bounded "+name);
 check(sprint.samples.every(v=>Number.isFinite(v)&&Math.abs(v)<=1),"sprint finite and unclipped "+name);
 check(sprint.cuts.every(c=>c.correlation>=.57&&c.end>c.start),"sprint seams phase aligned "+name);
 check(sprint.original-sprint.trimmed-sprint.removed===sprint.samples.length,"sprint sample accounting "+name);
 duration[name]={normal:a.length/sr,rapid:rapid.samples.length/sr,mid:mid.samples.length/sr,fast:fast.samples.length/sr,sprint:sprint.samples.length/sr,cuts:sprint.cuts.map(c=>({kind:c.kind,start:c.start/sr,end:c.end/sr})),manual:sprint.manual===true};
 total+=a.length/sr;compressed+=rapid.samples.length/sr;sprintTotal+=sprint.samples.length/sr;
}
check(names.length===32,"all mapped clips");
check(compressed<total*.90,"substantial reduction across 32 clips");
 check(sprintTotal<total*.67,"sprint substantial extra compression");
 check(Object.values(duration).filter(v=>v.mid<v.rapid&&v.mid>v.sprint).length>=22,"intermediate mid levels exist");
 check(Object.values(duration).filter(v=>v.fast<v.mid&&v.fast>v.sprint).length>=18,"intermediate fast levels exist");
 const ichi=duration["num001_02_01.wav"],juu=duration["num010_02_02.wav"];
 check(ichi.sprint<.18&&ichi.cuts.some(c=>c.kind==="q"&&c.end-c.start>.06)&&ichi.cuts.some(c=>c.kind==="n"),"ichi shortens the closure and voiced nucleus while retaining ch");
 check(juu.sprint<.16&&juu.cuts.some(c=>c.kind==="v"&&c.end-c.start>.15),"connected juu long vowel shortened");
 const up=["num001_02_01.wav","num002_02_01.wav","num003_02_01.wav","num004_02_02.wav","num005_02_01.wav","num006_02_01.wav","num007_02_02.wav","num008_02_01.wav","num009_02_02.wav"];
 check(up.every(n=>duration[n].sprint<.185),"all ascending single digits below 185ms");
 check(up.every(n=>juu.sprint+duration[n].sprint-.002<.315),"11–19 below 315ms each");
 console.log("11-19 sprint durations ms",up.map(n=>Math.round((juu.sprint+duration[n].sprint-.002)*1000)).join(", "));
 console.log("source-specific sprint plans",Object.values(duration).filter(x=>x.manual).length,"total",sprintTotal.toFixed(3),"s");
const sr=44100,head=Math.round(sr*.045),body=Math.round(sr*.2),tail=Math.round(sr*.06);
let seed=1;const rnd=()=>{seed=(1664525*seed+1013904223)>>>0;return (seed/0x100000000-.5)*.20};
const sample=new Float32Array(head+body+tail);
for(let i=0;i<head;i++)sample[i]=rnd();
for(let i=0;i<body;i++)sample[head+i]=.42*Math.sin(2*Math.PI*440*i/sr);
for(let i=0;i<tail;i++)sample[head+body+i]=rnd();
const rapid=prepare(sample,sr,"rapid");
check(rapid.samples.length<sample.length,"voiced centre shortened");
check(sample.subarray(0,head-100).every((v,i)=>v===rapid.samples[i]),"initial unvoiced noise unchanged");
check(sample.subarray(sample.length-tail+100).every((v,i)=>v===rapid.samples[rapid.samples.length-tail+100+i]),"final unvoiced noise unchanged");
// Direct DFT over the remaining periodic centre: same peak, never resampled.
function pitch(a){const s=head+Math.round(sr*.025),n=Math.min(Math.round(sr*.07),a.length-tail-s);let best=0,bestPower=0;for(let hz=400;hz<=480;hz++){let c=0,q=0;for(let j=0;j<n;j++){const w=.5-.5*Math.cos(2*Math.PI*j/(n-1)),v=a[s+j]*w,p=2*Math.PI*hz*j/sr;c+=v*Math.cos(p);q+=v*Math.sin(p);}const pow=c*c+q*q;if(pow>bestPower){bestPower=pow;best=hz;}}return best;}
check(Math.abs(pitch(sample)-pitch(rapid.samples))<=2&&Math.abs(pitch(rapid.samples)-440)<=2,"440 Hz stays 440 Hz through local edits");
// Long recordings from the original asset collection have silence outside
// speech. Verify every added recording, preserving pitch and valid boundaries.
const {trimOuterSilence}=require("../voice-speed.js");
const largeNames=[...new Set([...fs.readFileSync(path.join(root,"index.html"),"utf8").matchAll(/"(num\d+_\d+_\d+\.wav)"/g)].map(m=>m[1]))].filter(n=>Number(n.match(/num(\d+)/)[1])>100);
let fullMs=0,trimmedMs=0,fastMs=0;const largeDurations={};
for(const name of largeNames){const {a,sr}=read(name),trim=trimOuterSilence(a,sr),normal=prepare(trim,sr,"normal");check(normal.samples===trim,"ordinary large waveform preserved "+name);let prior=normal;for(const profile of ["brisk","rapid","mid","fast","sprint"]){const v=prepare(trim,sr,profile,name,prior);check(v.samples.length<=prior.samples.length,"large numeral profile monotonic "+name);check(v.samples.every(x=>Number.isFinite(x)&&Math.abs(x)<=1),"large numeral safe waveform "+name);check(v.original-v.trimmed-v.removed===v.samples.length,"large exact sample accounting "+name);check(v.cuts.every(c=>c.correlation>=.57&&c.end>c.start),"large phase aligned edits "+name);prior=v;}check(trim.length<a.length&&trim.length>=sr*.13,"outer silence only "+name);fullMs+=a.length/sr*1000;trimmedMs+=trim.length/sr*1000;fastMs+=prior.samples.length/sr*1000;largeDurations[name]=prior.samples.length/sr*1000;check(prior.manual===true,"spectrogram-guided sprint profile "+name);}
check(largeNames.length===35,"all additional numerals checked");
check(fastMs<14000,"large sprint total duration below 14s");
for(const [name,max] of Object.entries({num200_02_01:320,num300_02_01:420,num800_02_01:430,num1000_02_01:300,num10000_02_01:360}))check(largeDurations[name+".wav"]<max,"targeted compact pronunciation "+name);
check(duration["num100_02_01.wav"].sprint<.19,"compact hyaku for 110-199 compounds");console.log("large number clips ms raw/trimmed/sprint",Math.round(fullMs),Math.round(trimmedMs),Math.round(fastMs));
console.log("PASS voice profile",checks,"checks; total",total.toFixed(3),"s ->",compressed.toFixed(3),"s; frequency",pitch(sample),"->",pitch(rapid.samples),"Hz");
