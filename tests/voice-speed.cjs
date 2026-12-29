const assert=require("node:assert/strict"),fs=require("fs"),path=require("path"),{prepare}=require("../voice-speed.js");
const root=path.resolve(__dirname,".."),names=[...new Set([...fs.readFileSync(path.join(root,"index.html"),"utf8").matchAll(/"(num\d+_\d+_\d+\.wav)"/g)].map(m=>m[1]))].sort();
let checks=0;
function check(x,msg){assert(x,msg);checks++}
function read(name){const b=fs.readFileSync(path.join(root,name));let pos=12,sr,ch,bits,data;while(pos+8<=b.length){let tag=b.toString("ascii",pos,pos+4),len=b.readUInt32LE(pos+4);pos+=8;if(tag==="fmt "){ch=b.readUInt16LE(pos+2);sr=b.readUInt32LE(pos+4);bits=b.readUInt16LE(pos+14);}if(tag==="data")data=b.subarray(pos,pos+len);pos+=len+(len%2);}assert.equal(bits,16);const a=new Float32Array(data.length/(ch*2));for(let i=0;i<a.length;i++)for(let j=0;j<ch;j++)a[i]+=data.readInt16LE((i*ch+j)*2)/32768/ch;return {a,sr};}
let total=0,compressed=0;
for(const name of names){const {a,sr}=read(name),normal=prepare(a,sr,"normal"),brisk=prepare(a,sr,"brisk"),rapid=prepare(a,sr,"rapid");
 check(normal.samples===a,"normal recording unmodified "+name);
 check(brisk.samples.length<=a.length&&rapid.samples.length<=brisk.samples.length,"monotone profile lengths "+name);
 check(rapid.samples.length>=a.length*.66,"limited compression "+name);
 check(rapid.samples.every(v=>Number.isFinite(v)&&Math.abs(v)<=1),"finite, unclipped samples "+name);
 check(rapid.cuts.every(c=>c.correlation>=.65&&c.end>c.start),"phase aligned edits "+name);
 check(rapid.original-rapid.trimmed-rapid.removed===rapid.samples.length,"exact accounting "+name);
 total+=a.length/sr;compressed+=rapid.samples.length/sr;
}
check(names.length===32,"all mapped clips");
check(compressed<total*.90,"substantial reduction across 32 clips");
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
console.log("PASS voice profile",checks,"checks; total",total.toFixed(3),"s ->",compressed.toFixed(3),"s; frequency",pitch(sample),"->",pitch(rapid.samples),"Hz");
