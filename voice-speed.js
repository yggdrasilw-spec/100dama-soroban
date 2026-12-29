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
    const maxTotal=Math.floor(x.length*(profile==="rapid"?.32:.18));
    for(const run of runs){
      // Retain the transitions and most of each vowel; never cut noisy consonants.
      const loPos=run[0]+ms(10,sr),hiPos=Math.min(x.length,run[1])-ms(12,sr);
      const len=hiPos-loPos,fade=ms(5,sr);
      if(len<ms(22,sr))continue;
      const amount=Math.min(Math.floor(len*(profile==="rapid"?.50:.30)),ms(profile==="rapid"?80:42,sr),maxTotal-removed);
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
  function prepare(input,sr,profile){
    const result=prepareProfile(input,sr,profile);
    if(profile==="rapid"){
      const brisk=prepareProfile(input,sr,"brisk");
      return brisk.samples.length<result.samples.length?brisk:result;
    }
    return result;
  }
  return {prepare};
});
