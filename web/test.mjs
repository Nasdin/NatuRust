import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { Engine, volumes, conditions } from "./engine.js";

const bytes = await readFile(new URL("../dist/naturust.wasm", import.meta.url));
const module = await WebAssembly.compile(bytes);
const golden = JSON.parse(await readFile(new URL("../tests/golden.json", import.meta.url)));
const defaults = { volume: 400, condition: "bra", softness: 1, damping: 1 };

test("the browser module has no imports and requires the adult confirmation", () => {
  assert.deepEqual(WebAssembly.Module.imports(module), []);
  const api = new WebAssembly.Instance(module).exports;
  assert.equal(api.configure(400, 0, 1, 1, 0), 0);
  assert.equal(api.configure(500, 0, 1, 1, 1), 0);
  assert.equal(api.frame(0, false), 0);
  assert.equal(api.configure(400, 1, 1, 1, 1), 1);
  assert.equal(api.tune(1, 0), 0);
  assert.equal(api.frame(2, false), 0);
  assert.equal(api.play(6, 0), 0);
});

test("WebAssembly reproduces all 16,416 upstream golden coordinates", () => {
  const engine = new Engine(new WebAssembly.Instance(module));
  let maxError = 0, count = 0;
  for (const volume of volumes) for (const condition of conditions) {
    engine.configure({ ...defaults, volume, condition });
    const expected = golden[volume + "_" + condition];
    const dt = 1 / 120;
    for (let i = 0; i < 160; ++i) {
      const t = i * dt;
      const s = (hz, phase = 0) => Math.sin(2 * Math.PI * hz * t + phase);
      const ramp = Math.min(1, t / 0.3) ** 2;
      const drive = [
        3*s(1.4), 9*s(2.8,0.4), 4*s(2.8,1.1), 0.8*s(2.8), 2.2*s(1.4,0.7),
        0.7*s(1.4,2), 14*s(2.8,1.6), 19*s(1.4,2.2), 6*s(1.4,3.5),
      ].map(x => x * ramp);
      drive[1] -= 9.80665;
      assert.equal(engine.wasm.step(dt, ...drive, ramp * 0.9 * s(1.4,0.2)), 1);
      if (i % 20 !== 19) continue;
      const row = expected[Math.floor(i / 20)];
      engine.moved[0].forEach((x, j) => {
        maxError = Math.max(maxError, Math.abs(1000 * x - row[j]));
        ++count;
      });
    }
  }
  assert.equal(count, 16416);
  assert.ok(maxError < 1e-6, "worst difference " + maxError + " mm");
  console.log("Maximum difference in mm", maxError);
});

test("both sides, all preset changes, six motion clips and reset", () => {
  const engine = new Engine(new WebAssembly.Instance(module));
  for (const volume of volumes) for (const condition of conditions) {
    engine.configure({ ...defaults, volume, condition });
    assert.equal(engine.rest[0][42], -engine.rest[1][42]);
    engine.tune({ softness: 1.5, damping: 0.5 });
    for (let clip = 0; clip < 6; ++clip) {
      assert.ok(engine.wasm.interval(clip) > 0);
      for (let i = 0; i < 420; ++i) engine.advance(clip, i);
      for (const side of engine.moved) {
        assert.ok(side.every(Number.isFinite));
        if (clip !== 3) assert.ok(side.some(x => Math.abs(x) > 0.00001));
      }
    }
    engine.wasm.reset();
    engine.advance(3, 0);
    assert.ok(engine.moved.every(frame => frame.every(x => Math.abs(x) < 1e-9)));
  }
});

import { rigPath } from "./guide.js";
import { generatePortrait, getVideo, submitVideo, videoRequest } from "./minimax.js";

test("the film rig follows the current clip and never changes the lab's state", () => {
  const lab = new Engine(new WebAssembly.Instance(module), module);
  lab.configure(defaults);
  lab.advance(0, 5);
  const before = lab.moved.map(d => d.slice());
  const rig = lab.fork();
  rig.configure({ ...defaults, volume:743.54 });
  for (const [clip,count] of [111,48,390,1,600,600].entries()) {
    const path = rigPath(rig.wasm,clip);
    assert.equal(path.length,count);
    if(clip===4) assert.ok(path[220].pitch>0.35 && path[220].z>120);
    if(clip===5) assert.ok(path[220].yaw>0.6);
    for (const sample of path) assert.ok(Object.values(sample).every(Number.isFinite));
    if (clip === 1) {
      const heights = path.map(p=>p.y);
      assert.ok(Math.abs(Math.max(...heights)-Math.min(...heights)-80)<0.3);
    }
    rig.advance(clip, 3);
  }
  assert.deepEqual(lab.moved,before);
});

test("MiniMax contract from portrait through reference video, polling and result", async t=>{
  const responses=[
    {data:[{b64_json:"YWJj"}]},
    {task_id:"12345"},
    {task:{status:"queued"}},
    {task:{status:"running"}},
    {task:{status:"succeeded",content:{url:"https://cdn.example.com/result.mp4"}}},
  ];
  const transport=t.mock.method(globalThis,"fetch",async (url,options)=>{
    assert.equal(new URL(url).origin,"https://api.minimax.io");
    assert.equal(options.headers.Authorization,"Bearer example-only");
    assert.equal(options.redirect,"error");
    assert.equal(options.credentials,"omit");
    assert.ok(!JSON.stringify(options.body||"").includes("example-only"));
    return Response.json(responses.shift());
  });
  const key="example-only";
  const portrait=await generatePortrait(key,"Satin dress");
  assert.equal(portrait.type,"image/jpeg");
  const image="data:image/jpeg;base64,YWJj";
  const video="data:video/mp4;base64,YWJj";
  const body=videoRequest(image,video,"Steady camera",{motion:2});
  assert.equal(body.model,"MiniMax-H3");
  assert.equal(body.duration,5);
  assert.deepEqual(body.content[1],{type:"image_url",role:"reference_image",image_url:{url:image}});
  assert.deepEqual(body.content[2],{type:"video_url",role:"reference_video",video_url:{url:video}});
  assert.match(body.content[0].text,/swaying gently/);
  const id=await submitVideo(key,body);
  assert.equal(id,"12345");
  assert.equal((await getVideo(key,id)).status,"queued");
  assert.equal((await getVideo(key,id)).status,"running");
  assert.equal((await getVideo(key,id)).url,"https://cdn.example.com/result.mp4");
  assert.equal(responses.length,0);
  const requests=transport.mock.calls.map(c=>c.arguments);
  assert.equal(requests[0][0],"https://api.minimax.io/v1/images/generations");
  assert.equal(JSON.parse(requests[0][1].body).model,"MiniMax-H3-Image");
  assert.equal(requests[1][0],"https://api.minimax.io/v2/video_generation");
  assert.equal(requests[2][0],"https://api.minimax.io/v2/query/video_generation/12345");
  assert.equal(requests.filter(([,opts])=>opts.method==="POST").length,2);
});

test("no billing on invalid input, no retry or credential echo on a declined request",async t=>{
  const transport=t.mock.method(globalThis,"fetch",async ()=>
    Response.json({error:{message:"Sensitive text example-only"}},{status:401}));
  await assert.rejects(submitVideo("",{}),/pay-as-you-go/);
  await assert.rejects(getVideo("example-only","../foreign"),/task ID/);
  assert.throws(()=>videoRequest("https://other.invalid","data:video/mp4;base64,YQ==","",{}));
  assert.equal(transport.mock.callCount(),0);
  await assert.rejects(submitVideo("example-only",{}),e=>!e.message.includes("example-only") && /key/.test(e.message));
  assert.equal(transport.mock.callCount(),1);
});

test("do not open unexpected task links or retry failed or cancelled tasks",async t=>{
  const responses=[{status:"succeeded",content:{url:"javascript:bad()"}},{status:"failed",error:{message:"sensitive detail"}},{status:"cancelled"}];
  t.mock.method(globalThis,"fetch",async ()=>Response.json(responses.shift()));
  await assert.rejects(getVideo("example-only","123"),/invalid video link/);
  await assert.rejects(getVideo("example-only","123"),/could not generate/);
  await assert.rejects(getVideo("example-only","123"),/cancelled/);
});

test("MiniMax cancels before submission and rejects oversized reference inputs", async t=>{
  const requests=t.mock.method(globalThis,"fetch",()=>{throw new Error("Unexpected request")});
  const controller=new AbortController();
  controller.abort();
  await assert.rejects(submitVideo("example-only",{},controller.signal),{name:"AbortError"});
  const img="data:image/jpeg;base64,AAAA";
  const video="data:video/mp4;base64,AAAA";
  assert.throws(()=>videoRequest(img+"A".repeat(40_000_000),video,"",{motion:4}),/limit/);
  assert.throws(()=>videoRequest(img,video,"x".repeat(7000),{motion:4}),/Shorten/);
  assert.match(videoRequest(img,video,"",{motion:4}).content[0].text,/leaning/);
  assert.equal(requests.mock.callCount(),0);
});

// A deterministic, non-person image permits testing a whole clip in Node.
test("browser film filter runs the native mesh, holds rest and preserves the background",()=>{
  const api=new WebAssembly.Instance(module).exports;
  const w=160,h=240,size=w*h*4;
  const input=Uint8Array.from({length:size},(_,i)=>i%4===3?255:(i*23+Math.floor(i/640)*13)%251);
  assert.equal(api.film_start(w,h,590,.52,.59,0),0);
  assert.equal(api.film_pixels(0),0);
  assert.equal(api.film_start(w,h,590,.52,.59,1),1);
  const pixels=result=>new Uint8Array(api.memory.buffer,api.film_pixels(result),size);
  pixels(false).set(input);
  for(let i=0;i<6;i++) assert.equal(api.film_observe(),1);
  assert.equal(api.film_fit(24,400,1,1,1),1);
  assert.equal(api.film_render(2,0),1);
  assert.deepEqual(pixels(true),input);
  assert.equal(api.film_start(w,h,590,.52,.59,1),1);
  for(let i=0;i<48;i++)api.film_pose(.52,.59+.035*Math.sin(i/2),1,0);
  assert.equal(api.film_fit(24,400,1,1,1),1);
  pixels(false).set(input);
  assert.equal(api.film_render(17,0),1);
  assert.ok(Math.abs(api.film_tip(17,0,1))>0.0001);
  const first=pixels(true).slice();
  assert.ok(first.some((x,i)=>x!==input[i]));
  assert.deepEqual(first.slice(0,w*70*4),input.slice(0,w*70*4));
  assert.equal(api.film_render(17,1),1);
  assert.ok(pixels(true).some((x,i)=>x!==first[i]));
  assert.equal(api.film_fit(24,400,2,1,1),1);
  assert.equal(api.film_render(17,0),1);
  assert.ok(pixels(true).some((x,i)=>x!==first[i]));
  assert.equal(api.film_render(48,0),0);
  api.film_clear();
  assert.equal(api.film_pixels(0),0);
});

test("every static preview and download resolves in the built site", async () => {
  const root = new URL("../dist/",import.meta.url);
  const refs = new Set();
  for (const entry of ["index.html","app.js","style.css"]) {
    const content = await readFile(new URL(entry,root),"utf8");
    for (const [,path] of content.matchAll(/["'(]\.\/([\w.-]+\.(?:png|svg|wasm|woff2|mp4|zip|csv|css|js))["')]/g)) refs.add(path);
  }
  for (const path of ["naturust-comfyui.zip","naturust.wasm","bounce.mp4","bounce-mesh.mp4","aria.png"]) assert.ok(refs.has(path),path);
  for (const path of refs) assert.ok((await readFile(new URL(path,root))).length>0,path);
});

test("the offline ComfyUI kit contains the exact tested module and every workflow input", async () => {
  const { unzipSync }=await import("fflate");
  const zip=unzipSync(await readFile(new URL("../dist/naturust-comfyui.zip",import.meta.url)));
  assert.ok(bytes.equals(zip["custom_nodes/naturust/naturust.wasm"]));
  const paths=Object.keys(zip);
  assert.ok(!paths.some(p=>p.includes("..")||p.endsWith(".safetensors")||p.startsWith("/")));
  for(const path of paths.filter(p=>p.startsWith("workflows/api/"))) {
    const read=p=>JSON.parse(new TextDecoder().decode(zip[p]));
    const api=read(path), ui=read(path.replace("/api/","/"));
    assert.equal(ui.nodes.length,Object.keys(api).length);
    for(const {id,type} of ui.nodes) {
      const item=api[id];
      assert.equal(item.class_type,type);
      if (type==="LoadVideo" || type==="LoadImage") {
        const media=item.inputs.file??item.inputs.image;
        assert.ok(zip["input/"+media],media);
      }
    }
    for(const [link,source,slot,target,port] of ui.links) {
      const input=ui.nodes.find(n=>n.id===target).inputs[port];
      assert.equal(input.link,link);
      assert.deepEqual(api[target].inputs[input.name],[String(source),slot]);
    }
  }
});

test("invalid WebAssembly inputs leave the current track and rendered film usable",()=>{
  const api=new WebAssembly.Instance(module).exports;
  assert.equal(api.configure(400,0,1,1,1),1);
  assert.equal(api.frame(0,2),0);
  assert.equal(api.film_start(96,128,590,.5,.58,2),0);
  assert.equal(api.film_start(96,128,590,.5,.58,1),1);
  for(let i=0;i<5;i++)assert.equal(api.film_pose(.5,.58+i*.003,1,0),1);
  assert.equal(api.film_fit(24,400,1,1,1),1);
  const tip=api.film_tip(2,0,1);
  assert.ok(Number.isFinite(tip));
  assert.equal(api.film_pixels(2),0);
  assert.equal(api.film_render(2,2),0);
  for(const p of [[NaN,.4,1,0],[.4,-1,1,0],[.4,.4,0,0],[.4,.4,1,10]]) assert.equal(api.film_pose(...p),0);
  assert.equal(api.film_start(16,16,590,.5,.58,1),0);
  assert.equal(api.film_fit(24,400,1,3,1),0);
  assert.equal(api.film_tip(2,0,1),tip);
  assert.equal(api.film_render(2,0),1);
});
