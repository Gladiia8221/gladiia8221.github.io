// TenderPilot V1.1. Only fixed public model URLs receive network requests.
import {Wllama} from './wllama.js';
const file='qwen2.5-0.5b-instruct-q4_0.gguf';
const urls=['https://modelscope.cn/models/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/master/'+file,'https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/main/'+file];
const expected='7671c0c304e6ce5a7fc577bcb12aba01e2c155cc2efd29b2213c95b18edaf6ed',size=428730208;
const asset=new URL('./weights-'+expected,import.meta.url).href,storeName='tenderpilot-qwen-v11';
const digest=async data=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),v=>v.toString(16).padStart(2,'0')).join('');
async function wasm(){
 const r=await fetch(new URL('./cpu.gz.txt',import.meta.url));
 if(!r.ok)throw Error('无法读取推理组件，请刷新后重试。');
 const bytes=Uint8Array.from(atob(await r.text()),c=>c.charCodeAt(0));
 const data=await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
 if(await digest(data)!=='529c780d43cb57cb9ac7ef4c42e16463afb0b2dec4ecaae9a6df8179c435fd71')throw Error('推理组件校验失败，请刷新。');
 return URL.createObjectURL(new Blob([data],{type:'application/wasm'}));
}
async function fetchModel(url,progress,signal){
 const ctrl=new AbortController();
 const cancel=()=>ctrl.abort();
 let timer;
 const reset=()=>{clearTimeout(timer);timer=setTimeout(cancel,30000)};
 signal.throwIfAborted();signal.addEventListener('abort',cancel);reset();
 try{
  const res=await fetch(url,{signal:ctrl.signal,credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store'});
  if(!res.ok||!res.body)throw Error('下载失败');
  const data=new Uint8Array(size), reader=res.body.getReader();
  let n=0,prev=-1;
  while(true){
   const {value,done}=await reader.read();
   if(done)break;
   reset();data.set(value,n);n+=value.length;
   const percent=Math.floor(n*100/size);
   if(percent!==prev){progress('下载千问模型　'+Math.floor(n/1e6)+' / 429 MB　'+percent+'%',percent);prev=percent}
  }
  if(n!==size)throw Error('模型文件不完整');
  progress('正在校验模型文件…',100);
  if(await digest(data)!==expected)throw Error('文件校验失败');
  return new Blob([data]);
 }finally{clearTimeout(timer);signal.removeEventListener('abort',cancel)}
}
async function weights(progress,signal){
 let cache;
 try{
  cache=await caches.open(storeName);
  const res=await cache.match(asset);
  if(res){
   progress('正在校验已缓存的模型…',100);
   const blob=await res.blob();
   if(blob.size===size&&await digest(await blob.arrayBuffer())===expected)return blob;
   await cache.delete(asset);
  }
 }catch{}
 for(let i=0;i<urls.length;i++){
  progress(i?'正在切换至备用下载源…':'正在连接模型下载源…',0);
  try{
   const b=await fetchModel(urls[i],progress,signal);
   signal.throwIfAborted();
   if(cache)try{await cache.put(asset,new Response(b))}catch{}
   return b;
  }catch(e){signal.throwIfAborted()}
 }
 throw Error('未能下载完整模型。请检查网络或稍后重试，也可使用规则扫描。');
}
export async function start(progress,signal){
 if(!window.isSecureContext||!window.WebAssembly||!window.DecompressionStream||!crypto.subtle)throw Error('请在电脑上用新版 Chrome 或 Edge 打开 HTTPS 体验页。');
 const url=await wasm();
 let engine;
 try{
  const model=await weights(progress,signal);
  signal.throwIfAborted();progress('正在初始化千问模型…',100);
  const logger={debug(){},info(){},log(){},warn(){},error(){}};
  engine=new Wllama({'single-thread/wllama.wasm':url},{logger,suppressNativeLog:true});
  let timeout;
  try{
   await Promise.race([engine.loadModel([model],{n_threads:1,n_ctx:2048,n_batch:256,seed:42}),
    new Promise((_,rej)=>{timeout=setTimeout(()=>rej(Error('模型启动超时，请关闭其他标签页后刷新。')),60000)})]);
  }finally{clearTimeout(timeout)}
  signal.throwIfAborted();
  return engine;
 }catch(e){
  if(engine)engine.exit().catch(()=>{});
  if(signal.aborted)throw Error('已取消模型加载。');
  if(engine)throw Error('模型初始化失败，请在内存充足的电脑上用新版 Chrome 或 Edge 重试。');
  throw e;
 }finally{URL.revokeObjectURL(url)}
}
