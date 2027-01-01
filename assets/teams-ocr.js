// Pinned Tesseract.js 6.0.1, Tesseract.js-core 6.1.2 and trained data.
// Fetch only immutable public assets. The selected pixels stay in a temporary local worker.
const files=[
 ['tesseract.js-core@6.1.2/tesseract-core-lstm.wasm.js','775a35df6f2ae100e02609443e6bd5cafcd07983dd6175454ca4a432a7730687'],
 ['tesseract.js@6.0.1/dist/worker.min.js','38645599043239c0eb6db08a6504a92dcdc292200535f3e9339cd77c4443b842'],
 ['@tesseract.js-data/chi_tra@1.0.0/4.0.0_best_int/chi_tra.traineddata.gz','11fe2610dab05d8a880d02f193ce70203f4c4bbe061b987d5529a2c038a22743'],
 ['@tesseract.js-data/eng@1.0.0/4.0.0_best_int/eng.traineddata.gz','45b4cb346724ac1774f1c36f42f182b887bcdb28ebe63e6fff90ac41f3fcff91']
]
async function asset([file,expected],signal){
 const r=await fetch('https://cdn.jsdelivr.net/npm/'+file,{credentials:'omit',referrerPolicy:'no-referrer',signal})
 if(!r.ok)throw Error('assets')
 const data=await r.arrayBuffer()
 const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',data))
 if(Array.from(hash,b=>b.toString(16).padStart(2,'0')).join('')!==expected)throw Error('assets')
 return new Uint8Array(data)
}
async function prepare(frame,{x,y,w,h}){
 const k=Math.min(3,3200/Math.max(w,h),Math.sqrt(5100000/(w*h)))
 const c=document.createElement('canvas')
 c.width=Math.round(w*k)+32;c.height=Math.round(h*k)+32
 const ctx=c.getContext('2d')
 ctx.drawImage(frame,x,y,w,h,16,16,c.width-32,c.height-32)
 const pixels=ctx.getImageData(16,16,c.width-32,c.height-32),p=pixels.data
 let dark=0
 for(let i=0;i<p.length;i+=4)if(p[i+1]<128)dark++
 for(let i=0;i<p.length;i+=4){
   const gray=p[i]*.3+p[i+1]*.59+p[i+2]*.11
   p[i]=p[i+1]=p[i+2]=((dark>p.length/8?255-gray:gray)-128)*1.35+128
 }
 ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height)
 ctx.putImageData(pixels,16,16)
 const blob=await new Promise(resolve=>c.toBlob(resolve))
 c.width=0
 return new Uint8Array(await blob.arrayBuffer())
}
export async function recognize(frame,box,signal,notice){
 const [core,script,zh,en]=await Promise.all(files.map(f=>asset(f,signal)))
 signal.throwIfAborted()
 const url=URL.createObjectURL(new Blob([core,'\n;',script],{type:'text/javascript'}))
 let worker
 try{
   worker=new Worker(url)
   const rpc=(action,payload)=>new Promise((resolve,reject)=>{
     signal.throwIfAborted()
     const abort=()=>reject(signal.reason)
     signal.addEventListener('abort',abort,{once:true})
     worker.onerror=()=>reject(Error('worker'))
     worker.onmessage=({data:m})=>{
       if(m.action!==action||m.status==='progress')return
       signal.removeEventListener('abort',abort)
       if(m.status==='resolve')resolve(m.data)
       else reject(Error(action))
     }
     worker.postMessage({workerId:'local',jobId:action,action,payload})
   })
   notice('正在本機辨識中英文…')
   await rpc('load',{options:{lstmOnly:true}})
   await rpc('loadLanguage',{langs:[{code:'chi_tra',data:zh},{code:'eng',data:en}],options:{cacheMethod:'none',gzip:true}})
   await rpc('initialize',{langs:'chi_tra+eng',oem:1,config:{}})
   await rpc('setParameters',{params:{tessedit_pageseg_mode:'6',user_defined_dpi:'300'}})
   const image=await prepare(frame,box)
   const result=await rpc('recognize',{image,options:{},output:{text:true}})
   return result.text.trim().replace(/([\u3400-\u9fff])[ \t]+(?=[\u3400-\u9fff])/g,'$1')
 }finally{worker?.terminate();URL.revokeObjectURL(url)}
}
