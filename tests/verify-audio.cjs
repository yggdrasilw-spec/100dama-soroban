// The app's existing WAV data is verified without any external generation.
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const root=path.resolve(__dirname,"..");
const html=fs.readFileSync(path.join(root,"index.html"),"utf8");
const script=html.match(/<script>\s*([\s\S]*?)<\/script>/)[1];
new Function(script);
const mapping=Function("return ("+script.match(/const VOICE_FILES = (\{[\s\S]*?\});/)[1]+")")();
const grab=(count,up)=>{
 const ones=up?mapping.ones_up:mapping.ones_down;
 if(count===100)return [mapping.hundred];
 if(count===0)return [ones[0]];
 const t=Math.floor(count/10)*10,o=count%10;
 if(o===0)return[mapping.tens_end[t]];
 if(t===0)return[ones[o]];
 return[mapping.tens_link[t],ones[o]];
};
const names=new Set();
for(let n=0;n<=100;n++)for(const up of [false,true])for(const name of grab(n,up)){
 assert.equal(typeof name,"string","missing mapping for "+n);
 names.add(name);
}
const durations=[];
for(const name of names){
 const wav=fs.readFileSync(path.join(root,name));
 assert.equal(wav.toString("ascii",0,4),"RIFF",name);
 assert.equal(wav.toString("ascii",8,12),"WAVE",name);
 let i=12,bytesPerSec=0,dataSize=0;
 while(i+8<=wav.length){
   const chunk=wav.toString("ascii",i,i+4),len=wav.readUInt32LE(i+4);i+=8;
   assert(i+len<=wav.length,"truncated "+name);
   if(chunk==="fmt ")bytesPerSec=wav.readUInt32LE(i+8);
   if(chunk==="data")dataSize=len;
   i+=len+(len%2);
 }
 assert(bytesPerSec>0&&dataSize>0,"invalid waveform "+name);
 durations.push(dataSize/bytesPerSec);
}
console.log("PASS 202 count/direction mappings, "+names.size+" RIFF/WAVE assets, duration "+Math.min(...durations).toFixed(2)+"–"+Math.max(...durations).toFixed(2)+"s");
