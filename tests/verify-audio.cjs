// The app's existing WAV data is verified without any external generation.
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const root=path.resolve(__dirname,"..");
const html=fs.readFileSync(path.join(root,"index.html"),"utf8");
const script=html.match(/<script>\s*([\s\S]*?)<\/script>/)[1];
new Function(script);
const mapping=Function("return ("+script.match(/const VOICE_FILES = (\{[\s\S]*?\});/)[1]+")")();
const grab=Function("VOICE_FILES",script.match(/function getVoiceFiles\(count, up\) \{[\s\S]*?\n    \}/)[0]+";return getVoiceFiles;")(mapping);
const names=new Set();
for(let n=0;n<=10000;n++)for(const up of [false,true])for(const name of grab(n,up)){
 assert.equal(typeof name,"string","missing mapping for "+n);
 names.add(name);
}
for(const [n,expected] of [[110,["num100_02_01.wav","num010_02_01.wav"]],[200,["num200_02_01.wav"]],[300,["num300_02_01.wav"]],[600,["num600_02_01.wav"]],[800,["num800_02_01.wav"]],[1000,["num1000_02_01.wav"]],[2300,["num2000_02_02.wav","num300_02_01.wav"]],[8310,["num8000_02_02.wav","num300_02_02.wav","num010_02_01.wav"]],[10000,["num10000_02_01.wav"]]])for(const up of [true,false])assert.deepEqual(grab(n,up),expected);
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
console.log("PASS 20002 count/direction mappings, "+names.size+" RIFF/WAVE assets, duration "+Math.min(...durations).toFixed(2)+"–"+Math.max(...durations).toFixed(2)+"s");
