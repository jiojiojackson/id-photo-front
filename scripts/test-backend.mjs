import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import { test, after } from 'node:test';

const compile = code => ts.transpileModule(code, {compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
const source = fs.readFileSync(new URL('../lib/backend.ts',import.meta.url),'utf8');
const backend = await import('data:text/javascript;base64,' + Buffer.from(compile(source)).toString('base64'));
const keys = ['PANGOLIN_API_URL','PANGOLIN_ACCESS_TOKEN_ID','PANGOLIN_ACCESS_TOKEN','MODAL_API_URL','MODAL_BACKEND_TOKEN','WORKER_CALLBACK_ORIGIN','VERCEL_ENV','VERCEL_GIT_REPO_SLUG'];
const original = Object.fromEntries(keys.map(key=>[key,process.env[key]]));
after(()=>{ for(const key of keys) { if(original[key] === undefined) delete process.env[key]; else process.env[key]=original[key]; } delete globalThis.__startDependencies; });
function configure() {
  Object.assign(process.env,{PANGOLIN_API_URL:'https://oracle.example/process-queue',PANGOLIN_ACCESS_TOKEN_ID:'oracle-id',PANGOLIN_ACCESS_TOKEN:'oracle-token',MODAL_API_URL:'https://example--id-photo.modal.run',MODAL_BACKEND_TOKEN:'modal-token'});
}
test('Modal is the default even when legacy Oracle credentials remain configured',()=>{
  configure();
  const config=backend.backendConfig();
  assert.equal(config.url.href,'https://example--id-photo.modal.run/');
  assert.deepEqual(config.headers,{Authorization:'Bearer modal-token'});
});
test('Modal receives its dedicated token without Oracle credentials',()=>{
  configure();
  for (const key of keys.filter(key=>key.startsWith('PANGOLIN'))) delete process.env[key];
  const config=backend.backendConfig();
  assert.equal(config.url.hostname,'example--id-photo.modal.run');
  assert.deepEqual(config.headers,{Authorization:'Bearer modal-token'});
});
test('missing Modal configuration and arbitrary endpoint URLs are rejected',()=>{
  configure();delete process.env.MODAL_BACKEND_TOKEN;
  assert.throws(()=>backend.backendConfig(),/尚未配置/);
  process.env.MODAL_BACKEND_TOKEN='test';process.env.MODAL_API_URL='http://localhost';
  assert.throws(()=>backend.backendConfig(),/地址无效/);
  assert.equal(backend.isBackendLocation('https://elsewhere.example'),false);
});

let version=0;
const routeSource=fs.readFileSync(new URL('../app/api/jobs/start/route.ts',import.meta.url),'utf8').replace(/^import .*;\n/gm,'');
const routeCode=compile('const {NextResponse,sql,backendConfig,isBackendLocation,createWorkerCredential,hashWorkerCredential,credentialExpiryDate,fetch}=globalThis.__startDependencies;\n' + routeSource);
async function start(location, active=null, { origin='https://front.example', wakeResponses=null }={}) {
  const queries=[], wakes=[];
  const queue=wakeResponses ? [...wakeResponses] : null;
  const tx=async(strings,...values)=>{
    const query=strings.join('?').trim();queries.push({query,values});
    if(query.startsWith('SELECT status, active_run_id'))return [{status:active ? 'starting' : 'idle',active_run_id:active ? 'existing' : null}];
    if(query.startsWith('SELECT status, backend'))return active ? [active] : [];
    if(query.startsWith('SELECT COUNT'))return [{count:1}];
    return [];
  };
  const sql=async()=>[{avg_ms:0}];sql.begin=async callback=>callback(tx);
  globalThis.__startDependencies={
    sql,backendConfig:()=>({url:new URL('https://test.modal.run'),headers:{Authorization:'Bearer dedicated-modal-token'}}),
    isBackendLocation:backend.isBackendLocation,createWorkerCredential:()=> 'a'.repeat(64),hashWorkerCredential:async()=> 'hash',credentialExpiryDate:()=>new Date(Date.now()+3600000),
    NextResponse:{json:(body,options={})=>new Response(JSON.stringify(body),{status:options.status||200})},
    fetch:async(url,options)=>{
      const payload=JSON.parse(options.body);
      wakes.push({url:String(url),payload,headers:options.headers});
      if(queue && queue.length) return queue.shift()(payload);
      return new Response(JSON.stringify({status:'started',worker_run_id:payload.worker_run_id}));
    },
  };
  const route=await import(`data:text/javascript;base64,${Buffer.from(routeCode).toString('base64')}#${version++}`);
  const response=await route.POST({json:async()=>location ? {backend:location} : {},nextUrl:new URL(origin)});
  return {response,body:await response.json(),queries,wakes};
}
test('invalid backend selection never creates a run or contacts a backend',async()=>{
  const result=await start('unknown');
  assert.equal(result.response.status,400);assert.equal(result.queries.length,0);assert.equal(result.wakes.length,0);
});
test('explicit Oracle requests are rejected before database or network access',async()=>{
  const result=await start('oracle');
  assert.equal(result.response.status,400);assert.equal(result.queries.length,0);assert.equal(result.wakes.length,0);
});
test('Modal starts asynchronously and remains starting until a GPU heartbeat',async()=>{
  const result=await start('modal');
  assert.equal(result.response.status,200);assert.equal(result.body.backend,'modal');
  assert.equal(result.wakes[0].url,'https://test.modal.run/process-queue');
  assert.equal(result.wakes[0].payload.bridge_url,'https://front.example/api/worker');
  assert.ok(result.queries.some(q=>q.query.startsWith('INSERT INTO photo_worker_runs') && q.values.includes('modal')));
  assert.ok(result.queries.every(q=>!q.query.includes("SET status = 'running'")));
});
test('start requests without a backend use Modal and await GPU readiness',async()=>{
  const result=await start();
  assert.equal(result.body.backend,'modal');
  assert.equal(result.wakes[0].url,'https://test.modal.run/process-queue');
  assert.equal(result.wakes[0].headers.Authorization,'Bearer dedicated-modal-token');
  assert.ok(result.queries.every(q=>!q.query.includes("SET status = 'running'")));
});
test('Modal cold start is not reclaimed after only three minutes',async()=>{
  const result=await start(undefined,{backend:'modal',status:'starting',credential_expires_at:new Date(Date.now()+3600000),last_seen_at:new Date(Date.now()-180000)});
  assert.equal(result.body.status,'already_running');
  assert.equal(result.wakes.length,0);
});
test('WORKER_CALLBACK_ORIGIN overrides custom domain origin on first wake request',async()=>{
  process.env.WORKER_CALLBACK_ORIGIN='https://photo-studio.vercel.app';
  delete process.env.VERCEL_ENV;
  try {
    const result=await start('modal',null,{origin:'https://photos.example.com'});
    assert.equal(result.response.status,200);
    assert.equal(result.wakes.length,1);
    assert.equal(result.wakes[0].payload.vercel_origin,'https://photo-studio.vercel.app');
    assert.equal(result.wakes[0].payload.bridge_url,'https://photo-studio.vercel.app/api/worker');
  } finally {
    delete process.env.WORKER_CALLBACK_ORIGIN;
  }
});
test('production custom domain falls back to canonical vercel.app origin on Modal 400 origin rejection',async()=>{
  delete process.env.WORKER_CALLBACK_ORIGIN;
  process.env.VERCEL_ENV='production';
  process.env.VERCEL_GIT_REPO_SLUG='photo-studio';
  try {
    const result=await start('modal',null,{
      origin:'https://photos.example.com',
      wakeResponses:[
        ()=>new Response(JSON.stringify({detail:'Vercel origin is not allowed'}),{status:400}),
        (payload)=>new Response(JSON.stringify({status:'started',worker_run_id:payload.worker_run_id}),{status:200}),
      ],
    });
    assert.equal(result.response.status,200);
    assert.equal(result.wakes.length,2);
    assert.equal(result.wakes[0].payload.vercel_origin,'https://photos.example.com');
    assert.equal(result.wakes[1].payload.vercel_origin,'https://photo-studio.vercel.app');
    assert.equal(result.wakes[1].payload.bridge_url,'https://photo-studio.vercel.app/api/worker');
    assert.ok(result.queries.every(q=>!q.query.includes("SET status = 'idle'")));
  } finally {
    delete process.env.VERCEL_ENV;
    delete process.env.VERCEL_GIT_REPO_SLUG;
  }
});
test('non-origin Modal 400 error does not retry and resets worker state to idle',async()=>{
  delete process.env.WORKER_CALLBACK_ORIGIN;
  process.env.VERCEL_ENV='production';
  process.env.VERCEL_GIT_REPO_SLUG='photo-studio';
  try {
    const result=await start('modal',null,{
      origin:'https://photos.example.com',
      wakeResponses:[
        ()=>new Response(JSON.stringify({detail:'Invalid worker credential'}),{status:400}),
      ],
    });
    assert.equal(result.response.status,502);
    assert.equal(result.wakes.length,1);
    assert.ok(result.queries.some(q=>q.query.includes("SET status = 'idle'")));
  } finally {
    delete process.env.VERCEL_ENV;
    delete process.env.VERCEL_GIT_REPO_SLUG;
  }
});
