const assert=require("node:assert/strict");
const {chromium}=require(process.env.SOROBAN_PLAYWRIGHT_MODULE||"playwright");
(async()=>{const b=await chromium.launch({headless:true,args:["--autoplay-policy=no-user-gesture-required"],...(process.env.SOROBAN_CHROME?{executablePath:process.env.SOROBAN_CHROME}:{})});
try{
  const page=await b.newPage();
  await page.setContent("<button>start</button>");await page.locator("button").click();
  const result=await page.evaluate(async()=>{
    const ctx=new AudioContext();await ctx.resume();
    const sr=ctx.sampleRate,len=sr*2,v=new DataView(new ArrayBuffer(44+len*2));
    const tag=(off,s)=>{for(let i=0;i<s.length;i++)v.setUint8(off+i,s.charCodeAt(i));};
    tag(0,"RIFF");v.setUint32(4,36+len*2,true);tag(8,"WAVE");tag(12,"fmt ");v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,sr,true);v.setUint32(28,sr*2,true);v.setUint16(32,2,true);v.setUint16(34,16,true);tag(36,"data");v.setUint32(40,len*2,true);
    for(let i=0;i<len;i++)v.setInt16(44+i*2,Math.sin(2*Math.PI*440*i/sr)*16000,true);
    const url=URL.createObjectURL(new Blob([v.buffer],{type:"audio/wav"}));
    async function measure(rate,pitch){
      const audio=new Audio(url);audio.preservesPitch=pitch;audio.playbackRate=rate;
      const src=ctx.createMediaElementSource(audio),an=ctx.createAnalyser(),silent=ctx.createGain();silent.gain.value=0;an.fftSize=8192;an.smoothingTimeConstant=0;
      src.connect(an);an.connect(silent);silent.connect(ctx.destination);await audio.play();
      await new Promise(r=>setTimeout(r,400));
      const values=new Float32Array(an.frequencyBinCount);an.getFloatFrequencyData(values);
      let max=0;for(let i=1;i<values.length;i++)if(values[i]>values[max])max=i;
      const playedTime=audio.currentTime;audio.pause();src.disconnect();an.disconnect();silent.disconnect();return {frequency:max*sr/an.fftSize,db:values[max],playedTime,rate,pitch};
    }
    const baseline=await measure(1,true),preserved=await measure(1.3,true),shifted=await measure(1.3,false);
    URL.revokeObjectURL(url);await ctx.close();return {baseline,preserved,shifted};
  });
  console.log(JSON.stringify(result));
  assert(result.baseline.db>-40&&result.preserved.db>-40&&result.shifted.db>-40,"actual rendered audio reaches analyzer");
  assert(Math.abs(result.baseline.frequency-440)<15,"base pitch");
  assert(Math.abs(result.preserved.frequency-result.baseline.frequency)<15,"pitch preserved at 1.3 speed");
  assert(Math.abs(result.shifted.frequency-572)<20,"control: turning pitch preservation off raises pitch");
  assert(result.preserved.playedTime>result.baseline.playedTime*1.15,"faster playback advances media time faster");
  console.log("PASS real Chromium frequency and tempo tests: 5");
}finally{await b.close()}})().catch(e=>{console.error(e);process.exit(1)});
