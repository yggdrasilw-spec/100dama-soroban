const assert=require("node:assert/strict"), {pathToFileURL}=require("node:url"),path=require("node:path");
const {chromium}=require(process.env.SOROBAN_PLAYWRIGHT_MODULE||"playwright");
(async()=>{const b=await chromium.launch({headless:true,...(process.env.SOROBAN_CHROME?{executablePath:process.env.SOROBAN_CHROME}:{})});let checks=0;try{
  for(const [width,height] of [[320,640],[390,844],[768,1024],[1024,600],[1280,720],[1366,768]]){
    const p=await b.newPage({viewport:{width,height},reducedMotion:"reduce"});
    await p.route("**/edu-feedback/v1/feedback.mjs",r=>r.fulfill({status:200,contentType:"text/javascript",body:"",headers:{"Access-Control-Allow-Origin":"*"}}));
    await p.goto(pathToFileURL(path.join(__dirname,"../index.html")).href);await p.locator(".bead-visual").first().waitFor();
    const result=await p.locator(".bead-group").evaluateAll(groups=>groups.map(g=>{const v=g.querySelector(".bead-visual").getBoundingClientRect(),h=g.querySelector(".bead-focus").getBoundingClientRect();return {width:v.width,height:v.height,left:v.left,right:v.right,top:v.top,bottom:v.bottom,hitWidth:h.width,hitHeight:h.height,row:Number(g.dataset.row),i:Number(g.dataset.index)}}));
    assert.equal(result.length,100);checks++;
    assert(result.every(v=>v.height/v.width>1.28&&v.height/v.width<1.6));checks++;
    assert(result.every(v=>v.hitWidth>v.width&&v.hitHeight>v.height));checks++;
    assert(result.every((v,i)=>v.i===0||result[i-1].right<v.left));checks++;
    assert(result.every((v,i)=>v.row===0||result[i-10].bottom<v.top));checks++;
    console.log(width,height,"visual ratio",result[0].height/result[0].width,"hit",[result[0].hitWidth,result[0].hitHeight],"gap",result[1].left-result[0].right);
    await p.close();
  }
  console.log("PASS bead geometry",checks);
}finally{await b.close()}})().catch(e=>{console.error(e);process.exit(1)});
