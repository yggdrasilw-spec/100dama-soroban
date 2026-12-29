// Locally prepare quicker versions of the user's existing number recordings.
// No resampling or pitch-shifting: remove short, phase-aligned spans only within
// stable periodic voiced regions, leaving noisy consonants and transitions intact.
(function(root,factory){const api=factory();if(typeof module==="object"&&module.exports)module.exports=api;else root.SorobanVoiceSpeed=api;})(typeof globalThis!=="undefined"?globalThis:this,function(){
  "use strict";
  const ms=(n,sr)=>Math.round(n*sr/1000);
  const corr=(a,x,y,n,step=1)=>{
    let sum=0,xx=0,yy=0;
    for(let i=0;i<n;i+=step){const u=a[x+i]||0,v=a[y+i]||0;sum+=u*v;xx+=u*u;yy+=v*v;}
    return sum/Math.sqrt(xx*yy+1e-15);
  };
  function prepareProfile(input,sr,profile){
    const a=input instanceof Float32Array?input:Float32Array.from(input);
    const n=a.length;
    if(profile==="normal"||n<ms(30,sr))return {samples:a,original:n,trimmed:0,removed:0,cuts:[]};
    let peak=0;for(const x of a)peak=Math.max(peak,Math.abs(x));
    // Keep weak fricatives/attacks. Tiny guards avoid trimming acoustic transitions.
    const threshold=Math.max(.0015,peak*.006),guard=ms(8,sr);
    let first=0,last=n;
    while(first<n&&Math.abs(a[first])<threshold)first++;
    while(last>first&&Math.abs(a[last-1])<threshold)last--;
    first=Math.max(0,first-guard);last=Math.min(n,last+guard);
    if(last-first<ms(30,sr)){first=0;last=n;}
    const x=a.slice(first,last),trimmed=n-x.length;
    const ds=Math.max(1,Math.round(sr/8000)), fs=sr/ds;
    const low=Float32Array.from({length:Math.floor(x.length/ds)},(_,i)=>{let total=0;for(let j=0;j<ds;j++)total+=x[i*ds+j];return total/ds;});
    const hop=ms(5,fs),win=ms(18,fs),lo=Math.max(2,ms(2,fs)),hi=ms(10,fs);
    const frames=[];
    for(let i=0;i+win+hi<low.length;i+=hop){
      let rms=0;for(let j=0;j<win;j++)rms+=low[i+j]*low[i+j];
      rms=Math.sqrt(rms/win);
      let quality=-1,period=0;
      // Only stable periodic, adequately strong regions are eligible.
      if(rms>peak*.045){
        for(let lag=lo;lag<=hi;lag++){const c=corr(low,i,i+lag,win);if(c>quality){quality=c;period=lag;}}
      }
      frames.push({at:i*ds,period:period*ds,quality,rms});
    }
    const runs=[];
    let start=-1,prev=null;
    for(let i=0;i<=frames.length;i++){
      const f=frames[i];
      const good=f&&f.quality>.76&&(!prev||Math.abs(f.period-prev.period)/Math.max(f.period,prev.period)<.30||corr(low,Math.floor(f.at/ds),Math.floor(f.at/ds)+Math.round(prev.period/ds),win)>.76);
      if(good){if(start<0)start=i;prev=f;continue;}
      if(start>=0&&i-start>=6)runs.push([frames[start].at,frames[i-1].at+ms(18,sr)]);
      start=f&&f.quality>.76?i:-1;prev=start>=0?f:null;
    }
    const cuts=[];let removed=0;
    const maxTotal=Math.floor(x.length*(profile==="sprint"?.47:profile==="rapid"?.32:.18));
    for(const run of runs){
      // Retain the transitions and most of each vowel; never cut noisy consonants.
      const loPos=run[0]+ms(10,sr),hiPos=Math.min(x.length,run[1])-ms(12,sr);
      const len=hiPos-loPos,fade=ms(5,sr);
      if(len<ms(22,sr))continue;
      const amount=Math.min(Math.floor(len*(profile==="sprint"?.67:profile==="rapid"?.50:.30)),ms(profile==="sprint"?110:profile==="rapid"?80:42,sr),maxTotal-removed);
      if(amount<ms(8,sr))continue;
      const idealStart=Math.round(loPos+(len-amount-fade)*.5);
      let cutStart=idealStart,end=idealStart+amount,best=-1,bestRank=-Infinity;
      // Seek a locally phase-aligned pair. A few milliseconds either side of the
      // centre avoid accidentally placing a seam at a change in the vowel.
      const search=ms(6,sr),step=Math.max(1,Math.round(sr/16000)),startStep=Math.max(1,ms(2,sr));
      for(let aPos=Math.max(loPos,idealStart-search);aPos<=Math.min(hiPos-fade-ms(7,sr),idealStart+search);aPos+=startStep){
        const idealEnd=aPos+amount;
        for(let q=Math.max(aPos+ms(7,sr),idealEnd-search);q<=Math.min(hiPos-fade,idealEnd+search,aPos+maxTotal-removed);q+=step){
          const score=corr(x,aPos,q,fade,2),rank=score-.04*Math.abs(q-idealEnd)/Math.max(1,search);
          if(rank>bestRank){bestRank=rank;best=score;cutStart=aPos;end=q;}
        }
      }
      if(best<.65||end<=cutStart||end+fade>hiPos||cuts.some(c=>c.end+c.fade>cutStart))continue;
      cuts.push({start:cutStart,end,fade,correlation:best});removed+=end-cutStart;
    }
    if(!cuts.length)return {samples:x,original:n,trimmed,removed:0,cuts};
    const out=new Float32Array(x.length-removed);let src=0,dst=0;
    for(const c of cuts){
      out.set(x.subarray(src,c.start),dst);dst+=c.start-src;
      for(let i=0;i<c.fade;i++){const f=(1-Math.cos(Math.PI*(i+1)/(c.fade+1)))/2;out[dst++]=x[c.start+i]*(1-f)+x[c.end+i]*f;}
      src=c.end+c.fade;
    }
    out.set(x.subarray(src),dst);
    return {samples:out,original:n,trimmed,removed,cuts};
  }
  // Source-specific acoustic region plans. Millisecond bounds are manually
  // checked against the spectrograms of the original recordings (not guessed
  // from text). v = periodic nucleus, q = quiet closure, n = frication.
  // Values are kept durations; onsets, releases and transitions outside these
  // ranges are not edited. No pitch-changing resampling is used.
  const sprintPlans={
    "num000_02_01.wav":[332,[[8,42,20,"n"],[45,122,38,"v"],[126,151,12,"q"],[160,315,60,"v"]]],
    "num001_02_01.wav":[335,[[12,117,38,"v"],[126,231,18,"q"],[241,324,37,"n"]]],
    "num002_02_01.wav":[220,[[10,196,87,"v"]]],
    "num003_02_01.wav":[332,[[10,100,35,"n"],[110,228,57,"v"],[235,318,37,"v"]]],
    "num004_02_02.wav":[247,[[5,102,42,"n"],[112,230,56,"v"]]],
    "num005_02_01.wav":[200,[[20,174,83,"v"]]],
    "num006_02_01.wav":[362,[[15,106,38,"v"],[122,200,15,"q"],[210,233,19,"n"],[240,345,28,"v"]]],
    "num007_02_02.wav":[311,[[8,53,25,"n"],[59,118,28,"v"],[135,200,18,"q"],[217,299,38,"n"]]],
    "num008_02_01.wav":[322,[[8,44,20,"n"],[45,95,32,"v"],[108,212,18,"q"],[225,315,40,"n"]]],
    "num009_02_02.wav":[167,[[15,145,77,"v"]]],
    "num004_02_01.wav":[307,[[42,95,24,"v"],[100,158,26,"v"],[170,215,26,"v"],[220,290,30,"v"]]],
    "num007_02_01.wav":[329,[[15,92,45,"v"],[100,150,20,"v"],[160,220,37,"v"],[225,320,40,"v"]]],
    "num009_02_01.wav":[266,[[5,50,30,"n"],[55,255,66,"v"]]],
    "num010_02_01.wav":[275,[[8,47,25,"n"],[50,255,70,"v"]]],
    "num020_02_01.wav":[460,[[8,128,35,"v"],[135,174,14,"q"],[177,226,22,"n"],[235,438,62,"v"]]],
    "num030_02_01.wav":[567,[[5,54,24,"n"],[62,125,23,"v"],[130,204,28,"v"],[210,286,30,"v"],[290,324,12,"q"],[330,375,25,"n"],[380,550,60,"v"]]],
    "num040_02_01.wav":[625,[[20,95,28,"v"],[100,190,34,"v"],[200,285,25,"v"],[290,333,15,"q"],[340,382,23,"n"],[390,605,60,"v"]]],
    "num050_02_01.wav":[457,[[10,108,43,"v"],[118,170,14,"q"],[174,225,23,"n"],[230,438,62,"v"]]],
    "num060_02_01.wav":[522,[[20,105,36,"v"],[108,130,14,"q"],[153,211,27,"v"],[218,255,14,"q"],[260,294,24,"n"],[300,509,55,"v"]]],
    "num070_02_01.wav":[623,[[45,133,35,"v"],[137,181,18,"v"],[190,283,40,"v"],[290,342,15,"q"],[347,392,25,"n"],[400,610,58,"v"]]],
    "num080_02_01.wav":[585,[[10,75,32,"v"],[90,140,17,"q"],[150,190,25,"n"],[195,245,25,"v"],[252,285,15,"q"],[290,339,25,"n"],[346,570,62,"v"]]],
    "num090_02_01.wav":[574,[[45,125,30,"v"],[130,240,38,"v"],[250,291,13,"q"],[298,334,23,"n"],[342,561,58,"v"]]],
    "num100_02_01.wav":[331,[[5,70,36,"n"],[75,125,32,"v"],[135,182,15,"q"],[211,315,51,"v"]]],
    "num010_02_02.wav":[338,[[8,51,26,"n"],[65,310,62,"v"],[311,334,12,"v"]]],
    "num020_02_02.wav":[540,[[10,153,30,"v"],[163,204,13,"q"],[210,248,22,"n"],[258,520,48,"v"]]],
    "num030_02_02.wav":[652,[[6,56,26,"n"],[67,132,23,"v"],[136,205,24,"v"],[214,305,25,"v"],[310,345,12,"q"],[351,422,25,"n"],[433,641,55,"v"]]],
    "num040_02_02.wav":[638,[[40,108,24,"v"],[112,195,28,"v"],[205,280,23,"v"],[286,326,12,"q"],[332,408,25,"n"],[417,630,55,"v"]]],
    "num050_02_02.wav":[544,[[10,126,45,"v"],[135,171,12,"q"],[177,235,25,"n"],[245,525,60,"v"]]],
    "num060_02_02.wav":[674,[[10,110,35,"v"],[120,170,18,"q"],[190,252,28,"v"],[255,295,14,"q"],[300,352,22,"n"],[360,650,58,"v"]]],
    "num070_02_02.wav":[664,[[10,140,50,"v"],[176,224,25,"v"],[228,294,25,"v"],[313,358,14,"q"],[365,422,22,"n"],[430,649,56,"v"]]],
    "num080_02_02.wav":[634,[[10,55,23,"n"],[70,140,16,"q"],[153,244,40,"v"],[245,290,14,"q"],[300,345,23,"n"],[352,604,55,"v"]]],
    "num090_02_02.wav":[641,[[55,135,24,"v"],[140,243,28,"v"],[260,305,13,"q"],[310,373,24,"n"],[380,612,58,"v"]]]
  };
  function sprint(input,sr,name,strength=1){
    const a=input instanceof Float32Array?input:Float32Array.from(input),n=a.length;
    const plan=sprintPlans[name];
    // Never apply a timing map to a replaced/changed recording.
    if(!plan||Math.abs(n/sr*1000-plan[0])>8)return prepareProfile(a,sr,"sprint");
    const cuts=[];
    for(const [begin,end,keep,kind] of plan[1]){
      const l=ms(begin,sr),r=Math.min(n,ms(end,sr)),fade=ms(kind==="v"?4:2,sr);
      // Shorten quiet closures sooner than voiced nuclei. Intermediate
      // profiles scale each source-specific region rather than resample speech.
      const mix=kind==="q"?Math.max(strength,.78):strength;
      const amount=Math.round(Math.max(0,r-l-ms(keep,sr))*mix);
      if(amount<ms(6,sr)||r-l<fade*3)continue;
      const ideal=l+Math.round((r-l-amount-fade)*.5);
      let aPos=ideal,bPos=ideal+amount,quality=1;
      if(kind==="v"){
        const range=ms(8,sr),step=Math.max(1,Math.round(sr/18000)),startStep=ms(1,sr);
        let rank=-Infinity;quality=-1;
        for(let p=Math.max(l,ideal-range);p<=Math.min(r-fade-amount,ideal+range);p+=startStep){
          for(let q=Math.max(p+ms(6,sr),p+amount-range);q<=Math.min(r-fade,p+amount+range);q+=step){
            const score=corr(a,p,q,fade,2),value=score-.03*Math.abs(q-p-amount)/Math.max(1,range);
            if(value>rank){rank=value;quality=score;aPos=p;bPos=q;}
          }
        }
        // If a seam cannot be phase aligned, retain the acoustic material.
        if(quality<.57)continue;
      }
      if(aPos<l||bPos+fade>r||bPos<=aPos||cuts.some(c=>c.end+c.fade>aPos))continue;
      cuts.push({start:aPos,end:bPos,fade,kind,correlation:quality});
    }
    const removed=cuts.reduce((v,c)=>v+c.end-c.start,0);
    if(n-removed<ms(90,sr)||!cuts.length)return prepareProfile(a,sr,"sprint");
    const out=new Float32Array(n-removed);let src=0,dst=0;
    for(const c of cuts){
      out.set(a.subarray(src,c.start),dst);dst+=c.start-src;
      for(let i=0;i<c.fade;i++){const f=(1-Math.cos(Math.PI*(i+1)/(c.fade+1)))/2;out[dst++]=a[c.start+i]*(1-f)+a[c.end+i]*f;}
      src=c.end+c.fade;
    }
    out.set(a.subarray(src),dst);
    return {samples:out,original:n,trimmed:0,removed,cuts,manual:true};
  }
  function prepare(input,sr,profile,name,prior){
    if(["mid","fast","sprint"].includes(profile)){
      const strength={mid:.58,fast:.82,sprint:1}[profile];
      const previous={mid:"rapid",fast:"mid",sprint:"fast"}[profile];
      const base=prior||prepare(input,sr,previous,name);
      const result=sprint(input,sr,name,strength);
      return result.samples.length<base.samples.length?result:base;
    }
    const result=prepareProfile(input,sr,profile);
    if(profile==="rapid"){
      const brisk=prior||prepareProfile(input,sr,"brisk");
      return brisk.samples.length<result.samples.length?brisk:result;
    }
    return result;
  }
  // On these older clips only, remove recording-room silence using 5 ms RMS
  // and a conservative 24 ms guard. Never trim internal phonemes or change pitch.
  function trimOuterSilence(input,sr){
    const a=input instanceof Float32Array?input:Float32Array.from(input),hop=ms(5,sr),levels=[];
    for(let i=0;i<a.length;i+=hop){let energy=0;const end=Math.min(i+hop,a.length);for(let j=i;j<end;j++)energy+=a[j]*a[j];levels.push(Math.sqrt(energy/(end-i)));}
    const peak=Math.max(...levels),threshold=Math.max(.0005,peak*.012);
    if(peak<.005)return a;
    const first=levels.findIndex(v=>v>threshold),last=levels.findLastIndex(v=>v>threshold);
    const begin=Math.max(0,first*hop-ms(24,sr)),end=Math.min(a.length,(last+1)*hop+ms(24,sr));
    return first<0||end-begin<ms(130,sr)?a:a.slice(begin,end);
  }
  return {prepare,trimOuterSilence};
});
