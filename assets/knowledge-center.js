import {desk} from './telegram-desk.js?v=3'
// Only encrypted credentials and an optional session are persisted, never chat history.
const fileLimit=50*1024*1024
const autoImageLimit=10*1024*1024
const storageKey='csr.telegram.self.v1'
const bytes=new TextEncoder()
async function vaultKey(pass,salt){
 const seed=await crypto.subtle.importKey('raw',bytes.encode(pass),'PBKDF2',false,['deriveKey'])
 return crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:600000,hash:'SHA-256'},seed,
   {name:'AES-GCM',length:256},false,['encrypt','decrypt'])
}
async function remember(value,pass,signal){
 const salt=crypto.getRandomValues(new Uint8Array(16))
 const iv=crypto.getRandomValues(new Uint8Array(12))
 const key=await vaultKey(pass,salt)
 const data=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,bytes.encode(JSON.stringify(value)))
 signal.throwIfAborted()
 localStorage.setItem(storageKey,JSON.stringify([[...salt],[...iv],[...new Uint8Array(data)]]))
}
async function unlock(value,pass){
 const [salt,iv,data]=JSON.parse(value).map(x=>new Uint8Array(x))
 const key=await vaultKey(pass,salt)
 return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv},key,data)))
}
function saved(){try{return localStorage.getItem(storageKey)}catch{return null}}
function within(p,ms){
 let timer
 return Promise.race([p,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('timeout')),ms)})]).finally(()=>clearTimeout(timer))
}
function browse($,tg,notice,invalid){
 const nav=$('#cloud'),article=$('article'),hint=$('#localInfo'),status=$('header span')
 nav.innerHTML='<input type="search" placeholder="搜尋對話" aria-label="搜尋對話"><div class="filters"></div><small id="count" role="status"></small><div id="chats"></div><button id="again" hidden>重試載入對話</button>'
 const self={key:'self',kind:'最愛',title:'我的最愛',peer:{_:'inputPeerSelf'},date:0}
 const chats=new Map([['self',self]]),urls=new Set()
 let filter='全部',selected=self,gen=0,dead=false,round=0,timer,listTimer,waiting=false,hold=0
 const elem=(tag,text)=>{const e=document.createElement(tag);e.textContent=text;return e}
 let observer,session
 const release=()=>{
   session?.abort()
   observer?.disconnect()
   article.querySelectorAll('#messages section').forEach(card=>card.dispose?.())
   for(const url of urls)URL.revokeObjectURL(url);urls.clear()
 }
 const stamp=d=>new Date(d*1000).toLocaleString('zh-TW',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false})
 const delay=()=>Math.max(0,hold-Date.now())
 function failure(e){
   if(dead)return
   if(e.code===401)return invalid()
   if(e.code===420)hold=Date.now()+Math.max(30,Number(e.seconds)||0)*1000
 }
 function draw(){
   const term=$('#cloud input').value.trim().toLowerCase()
   const rows=[...chats.values()].filter(c=>(filter==='全部'||filter===c.kind||
     (filter==='未讀'&&(c.mark||c.unread))||(filter==='封存'&&c.archived))&&c.title.toLowerCase().includes(term))
   rows.sort((a,b)=>b.date-a.date||a.title.localeCompare(b.title))
   const list=$('#chats'),pos=list.scrollTop
   const frag=document.createDocumentFragment()
   for(const c of rows){
     const button=elem('button','')
     button.classList.toggle('active',selected.key===c.key)
     button.setAttribute('aria-pressed',String(selected.key===c.key))
     const label=elem('span',c.title)
     label.title=c.title
     button.append(label)
     if(c.unread||c.mark)button.append(elem('em',c.unread>999?'999+':String(c.unread||'•')))
     button.append(elem('small',c.kind+(c.archived?' · 封存':'')+(c.date?' · '+stamp(c.date):'')))
     button.onclick=()=>choose(c)
     frag.append(button)
   }
   list.replaceChildren(frag);list.scrollTop=pos
   $('#count').textContent=rows.length+' 個對話'+(waiting?' · 更新中':'')
 }
 for(const kind of ['全部','群組','私人','頻道','未讀','封存']){
   const b=elem('button',kind)
   b.classList.toggle('active',kind===filter)
   b.onclick=()=>{filter=kind;for(const x of $('.filters').children)x.classList.toggle('active',x===b);$('#chats').scrollTop=0;draw()}
   $('.filters').append(b)
 }
 $('#cloud input').oninput=draw
 async function sync(){
   if(dead||waiting)return
   clearTimeout(listTimer)
   if(delay()){listTimer=setTimeout(sync,delay());return}
   waiting=true
   const full=round%12===0
   let skipped=0
   const found=new Set(['self'])
   try{
     for(const folder of [0,1]){
       let offset
       const seen=new Set()
       do{
         const page=await within(tg.dialogs(folder,offset),30000)
         if(dead)return
         skipped+=page.skipped
         for(const c of page.rows){chats.set(c.key,c);found.add(c.key)}
         draw()
         offset=page.next
         if(!offset||!full)break
         const cursor=offset.id+':'+offset.date+':'+page.rows.at(-1)?.key
         if(seen.has(cursor))throw Error('cursor')
         seen.add(cursor)
       }while(!dead)
     }
     if(full&&!skipped){
       for(const key of chats.keys())if(!found.has(key))chats.delete(key)
       if(!chats.has(selected.key))choose(self)
     }
     round++
     $('#again').hidden=!skipped
   }catch(e){
     if(dead)return
     failure(e)
     if(dead)return
     $('#again').hidden=false
   }finally{
     waiting=false
     if(!dead){
       draw()
       if(!$('#again').hidden)$('#count').textContent+=' · 清單可能不完整'
       listTimer=setTimeout(sync,Math.max(20000,delay()))
     }
   }
 }
 $('#again').onclick=()=>{round=0;sync()}
 function fileButton(m,card,version){
   const size=m.size>=1048576?(m.size/1048576).toFixed(1)+' MB':Math.ceil(m.size/1024)+' KB'
   const label=m.name+(m.size?' · '+size:'')
   const live=()=>!dead&&version===gen&&card.isConnected
   if(!m.load&&!m.thumb){
     const reason=m.restricted?'受保護':m.size>fileLimit?'超過 50 MB':'無法預覽'
     card.append(elem('small',label+'（'+reason+'，請在 Telegram 開啟）'));return
   }
   const controller=new AbortController(),owned=new Set()
   const preview=elem('button','載入縮圖…'),action=elem('button',(m.image?'查看原圖 · ':'下載 · ')+label)
   preview.className='preview'
   preview.setAttribute('aria-label','放大預覽 '+label)
   card.dispose=()=>{
     controller.abort();observer?.unobserve(preview)
     for(const url of owned){URL.revokeObjectURL(url);urls.delete(url)}
   }
   async function read(loader,type){
     const data=await loader(controller.signal)
     if(!live()||!data.byteLength||data.byteLength>fileLimit)throw Error('invalid')
     const url=URL.createObjectURL(new Blob([data],{type}))
     urls.add(url);owned.add(url)
     return url
   }
   async function picture(loader,type){
     const url=await read(loader,type)
     const img=elem('img','')
     img.alt=m.name;img.src=url
     try{await img.decode()}catch(e){
       URL.revokeObjectURL(url);owned.delete(url);urls.delete(url);throw e
     }
     return img
   }
   let full,small
   function original(){
     return full??=picture(m.load,m.image).catch(e=>{full=null;throw e})
   }
   async function show(){
     if(!live()||delay()||preview.disabled)return
     preview.disabled=true
     try{
       if(!small){
         small=m.thumb?await picture(m.thumb,'image/jpeg'):await original()
         if(live())preview.replaceChildren(small)
       }
     }catch(e){
       if(live()){failure(e);preview.textContent='縮圖載入失敗，點此重試'}
     }finally{preview.disabled=false}
   }
   function enlarge(img){
     if(!live())return
     const dialog=elem('dialog',''),close=elem('button','關閉')
     dialog.className='viewer'
     dialog.setAttribute('aria-label',m.name)
     dialog.append(close,img.cloneNode())
     dialog.onclick=()=>dialog.close()
     dialog.onclose=()=>dialog.remove()
     card.append(dialog);dialog.showModal()
   }
   preview.onclick=()=>!small?show():m.image&&m.load?action.click():enlarge(small)
   if(m.thumb||(m.image&&m.size<=autoImageLimit)){
     card.append(preview)
     preview.start=show
     observer.observe(preview)
   }
   if(!m.load){card.append(elem('small',label+(m.size>fileLimit?'（超過 50 MB，原檔請在 Telegram 開啟）':'（原檔請在 Telegram 開啟）')));return}
   const ext=m.name.split('.').pop().toLowerCase()
   const types=new Map([['mp4','video/mp4'],['m4v','video/mp4'],['mov','video/quicktime'],['webm','video/webm'],['ogv','video/ogg'],['mkv','video/x-matroska']])
   const video=types.get(ext)||(/^video\/[a-z0-9.+-]+$/.test(m.video)?m.video:null)
   if(!m.image&&(video||/^(pdf|txt|log|csv|tsv|md|json|xml|docx|xlsx)$/.test(ext))){
     const open=elem('button',(video?'▶ 播放影片 · ':'預覽 · ')+label)
     open.className='openFile'
     open.onclick=async()=>{
       if(!live()||delay())return
       const dialog=elem('dialog',''),bar=elem('div',''),close=elem('button','關閉')
       const content=elem('div',video?'正在載入影片…':'正在讀取附件…')
       dialog.className=video?'attachment cinema':'attachment'
       dialog.setAttribute('aria-label',m.name)
       bar.append(elem('strong',m.name),close)
       dialog.append(bar,content)
       const request=new AbortController()
       let player
       const cancel=()=>{
         if(request.signal.aborted)return
         request.abort()
         if(player){
           player.onerror=player.onplaying=null
           player.pause()
           player.removeAttribute('src')
           player.load()
         }
       }
       controller.signal.addEventListener('abort',cancel,{once:true})
       let objectUrl
       close.onclick=()=>dialog.close()
       dialog.onclose=()=>{
         cancel()
         controller.signal.removeEventListener('abort',cancel)
         if(objectUrl){URL.revokeObjectURL(objectUrl);owned.delete(objectUrl);urls.delete(objectUrl)}
         dialog.remove()
       }
       card.append(dialog);dialog.showModal()
       try{
         const [module,data]=await Promise.all([video?null:import('./attachment-preview.js?v=1'),m.load(request.signal)])
         if(!live()||!dialog.open)return
         if(!data.byteLength||data.byteLength>fileLimit)throw Error('invalid')
         content.replaceChildren()
         const makeUrl=type=>{
           objectUrl=URL.createObjectURL(new Blob([data],{type}))
           urls.add(objectUrl);owned.add(objectUrl)
           return objectUrl
         }
         if(video){
           player=elem('video','')
           player.controls=true
           player.playsInline=true
           player.setAttribute('aria-label',m.name)
           player.setAttribute('controlslist','nodownload noremoteplayback')
           player.disableRemotePlayback=true
           const info=elem('small','正在準備播放…')
           info.setAttribute('role','status')
           content.append(player,info)
           player.onplaying=()=>{info.textContent=''}
           player.onerror=()=>{
             info.textContent='此瀏覽器無法播放這部影片，請改用 Telegram 開啟。'
           }
           player.src=makeUrl(video)
           player.play().catch(e=>{
             if(!request.signal.aborted&&dialog.open&&!player.error){
               info.textContent=e.name==='NotAllowedError'?'請點播放器中的播放鍵。':'播放失敗，請改用 Telegram 開啟。'
             }
           })
           return
         }
         // Bound text decoding independently of the original download size.
         const textOnly=!['pdf','docx','xlsx'].includes(ext)
         let end=textOnly?Math.min(data.byteLength,2*1024*1024):data.byteLength
         if(end<data.byteLength&&!(data[0]===255&&data[1]===254)){
           // Avoid cutting a UTF-8 character in half.
           for(let i=0;i<3&&(data[end]&192)===128;i++)end--
         }
         const sample=end<data.byteLength?data.subarray(0,end):data
         if(sample!==data)content.append(elem('small','大型文字檔只預覽開頭部分，下載可取得完整內容。'))
         await module.render(content,sample,ext,makeUrl)
       }catch(e){
         if(live()&&dialog.open){
           failure(e)
           content.textContent='無法預覽。請確認檔案未加密、格式正確且內容未超過預覽限制，或關閉後再試。'
         }
       }
     }
     card.append(open)
     if(m.thumb)preview.onclick=()=>open.click()
   }
   action.onclick=async()=>{
     if(delay())return
     action.disabled=true;const title=(m.image?'查看原圖 · ':'下載 · ')+label
     action.textContent='正在載入…'
     try{
       if(m.image){
         enlarge(await original())
         action.textContent=title
       }else{
         const url=await read(m.load,'application/octet-stream')
         if(!live())return
         const link=elem('a','再次下載 · '+label)
         link.href=url;link.download=m.name.replace(/[\\/\u0000-\u001f]/g,'_')
         action.replaceWith(link);link.click()
         setTimeout(()=>{
           if(!owned.delete(url))return
           URL.revokeObjectURL(url);urls.delete(url)
           action.textContent=title
           link.replaceWith(action)
         },60000)
       }
     }catch(e){
       if(live()){failure(e);action.textContent='載入失敗，重試 · '+label}
     }finally{action.disabled=false}
   }
   card.append(action)
 }
 function choose(c){
   clearTimeout(timer);release()
   selected=c
   const version=++gen
   const current=()=>!dead&&gen===version
   article.innerHTML='<h3 id="chatTitle"></h3><div id="stream"><button id="older" hidden>載入較早訊息</button><div id="messages"></div></div><small id="msgInfo" role="status">載入中…</small>'
   $('#chatTitle').textContent=c.title
   const stream=$('#stream'),list=$('#messages'),info=$('#msgInfo'),older=$('#older')
   session=new AbortController()
   const savedOnly=c.key==='self'&&c.kind==='最愛'
   const actions=desk({article,panel:$('#desk'),self:savedOnly,chat:c,tg,refresh,fail:failure,signal:session.signal})
   const queue=new Set()
   let active=0
   function pump(){
     while(current()&&active<2&&queue.size){
       const button=queue.values().next().value
       queue.delete(button)
       if(!button.isConnected)continue
       observer.unobserve(button);active++
       button.start().finally(()=>{active--;pump()})
     }
   }
   observer=new IntersectionObserver(entries=>{
     if(!current())return
     for(const e of entries){
       if(e.isIntersecting)queue.add(e.target)
       else queue.delete(e.target)
     }
     pump()
   },{root:stream})
   const items=new Map()
   let busy=false,first=true
   draw()
   async function refresh(previous=false){
     if(!current()||busy)return
     clearTimeout(timer)
     if(delay()){info.textContent='Telegram 限流，稍後重試';timer=setTimeout(refresh,delay());return}
     busy=true;older.disabled=true
     try{
       const offset=previous?Number(list.firstChild?.dataset.id):0
       const rows=await within(tg.history(c,offset),25000)
       if(!current())return
       const top=stream.scrollTop,height=stream.scrollHeight,follow=first||height-top-stream.clientHeight<70
       const seen=new Set(rows.map(x=>x.id))
       if(!previous){
         for(const [id,item] of items){
           if((rows.length<40||id>=rows[0].id)&&!seen.has(id)){
             actions.remove(id);item.node.dispose?.();item.node.remove();items.delete(id)
           }
         }
       }
       for(const m of rows){
         const sign=JSON.stringify(m),old=items.get(m.id)
         if(old?.sign===sign)continue
         const card=elem('section','')
         card.dataset.id=m.id
         card.classList.toggle('op',!!m.out)
         card.append(elem('small',(m.sender?m.sender+' · ':'')+stamp(m.date)),document.createTextNode(m.text))
         if(old)actions.remove(m.id)
         actions.decorate(card,m)
         if(m.name)fileButton(m,card,version)
         if(old){old.node.dispose?.();old.node.replaceWith(card)}
         else list.insertBefore(card,[...list.children].find(n=>Number(n.dataset.id)>m.id)||null)
         items.set(m.id,{sign,node:card})
       }
       if(first||previous)older.hidden=rows.length<40
       if(previous)stream.scrollTop=top+stream.scrollHeight-height
       else if(follow)stream.scrollTop=stream.scrollHeight
       first=false
       status.textContent=savedOnly?'僅傳到我的最愛':'Telegram · 唯讀'
       info.textContent=(items.size?'更新於 '+new Date().toLocaleTimeString('zh-TW'):'沒有訊息')+' · 不發送已讀回條'
       hint.textContent=notice+'目前對話約每 8 秒更新，清單約每 20 秒更新。自動顯示可用縮圖，點圖放大。單檔上限 50 MB。超過 10 MB 的圖片需點選才載入原圖。'
     }catch(e){
       if(!current())return
       failure(e)
       if(current()){info.textContent='暫時無法讀取，請稍後重試或切換對話。';status.textContent='同步暫停'}
     }finally{
       busy=false;older.disabled=false
       if(current())timer=setTimeout(refresh,Math.max(8000,delay()))
     }
   }
   older.onclick=()=>refresh(true)
   refresh()
 }
 choose(self);sync()
 return ()=>{
   dead=true;gen++;clearTimeout(timer);clearTimeout(listTimer);release()
   chats.clear();nav.replaceChildren();article.replaceChildren()
 }
}

// Local display only. The browser owns the picker; a tab's origin cannot be verified here.
function mountTeams($){
 const panel=$('.panel'),switcher=$('#switchChat'),view=$('#teamsView')
 const video=$('#teamsVideo'),start=$('#chooseTab'),stop=$('#stopTab'),expand=$('#expandTab')
 const intro=$('#teamsIntro'),message=$('#teamsNotice'),stage=$('#teamsStage')
 const crop=$('#cropTab')
 let epoch=0,stream=null,closeReview
 crop.onclick=async()=>{
   const version=epoch
   crop.disabled=true
   try{
     const {review}=await import('./teams-review.js?v=2')
     if(version!==epoch||!stream)return
     closeReview=review(stage,video)
   }catch{message.textContent='無法載入框選工具，請重新整理。'}
   finally{crop.disabled=false}
 }
 const halt=s=>s?.getTracks().forEach(t=>t.stop())
 function reset(note=''){
   epoch++
   closeReview?.();closeReview=null;crop.hidden=true
   const old=stream
   stream=null
   video.pause()
   video.srcObject=null
   halt(old)
   if(document.fullscreenElement&&stage.matches(':fullscreen'))document.exitFullscreen().catch(()=>{})
   stop.hidden=expand.hidden=true
   intro.hidden=start.hidden=start.disabled=false
   message.textContent=note
 }
 function select(enabled){
   if(!enabled)reset()
   view.hidden=!enabled
   panel.classList.toggle('teamsMode',enabled)
   switcher.textContent=enabled?'返回 Telegram':'Teams 分頁'
   switcher.setAttribute('aria-pressed',String(enabled))
   if(enabled&&(!isSecureContext||!navigator.mediaDevices?.getDisplayMedia)){
     start.disabled=true
     message.textContent='這個瀏覽器不支援分頁分享，請用電腦版 Chrome 或 Edge 開啟。'
   }
 }
 switcher.onclick=()=>select(view.hidden)
 stop.onclick=()=>reset('已停止顯示。')
 expand.hidden=true
 expand.onclick=async()=>{
   try{
     if(stage.matches(':fullscreen'))await document.exitFullscreen()
     else await stage.requestFullscreen()
   }catch{message.textContent='無法全螢幕，請在原分頁查看。'}
 }
 document.addEventListener('fullscreenchange',()=>{
   expand.textContent=stage.matches(':fullscreen')?'退出全螢幕':'全螢幕'
 })
 start.onclick=async()=>{
   if(start.disabled||view.hidden||stream)return
   const version=++epoch
   start.disabled=true
   message.textContent='請在瀏覽器選擇 Teams 分頁，按「分享」。'
   let next
   try{
     next=await navigator.mediaDevices.getDisplayMedia({
       video:{displaySurface:'browser',frameRate:{ideal:15,max:30}},
       audio:false,monitorTypeSurfaces:'exclude',selfBrowserSurface:'exclude',
       surfaceSwitching:'exclude',preferCurrentTab:false
     })
     if(version!==epoch){halt(next);return}
     const [track]=next.getVideoTracks()
     if(!track||track.getSettings().displaySurface!=='browser'||next.getTracks().length!==1){
       halt(next);reset('只接受瀏覽器分頁。已拒絕視窗、整個螢幕或無法辨識的來源。');return
     }
     stream=next
     const ended=()=>{if(version===epoch)reset('分頁分享已結束。')}
     track.addEventListener('ended',ended,{once:true})
     stream.addEventListener('inactive',ended,{once:true})
     if(track.readyState!=='live'){ended();return}
     track.onmute=()=>{if(version===epoch){video.style.visibility='hidden';message.textContent='來源暫停，等待畫面恢復。'}}
     track.onunmute=()=>{if(version===epoch){video.style.visibility='';message.textContent='分頁顯示中 · 僅限本機'}}
     video.style.visibility=''
     video.srcObject=stream
     video.muted=true
     intro.hidden=start.hidden=true
     stop.hidden=false
     expand.hidden=!document.fullscreenEnabled
     message.textContent='正在載入分頁…'
     await video.play()
     if(version===epoch)crop.hidden=false
     if(version===epoch&&!track.muted)message.textContent='分頁顯示中 · 僅限本機'
   }catch(e){
     if(version!==epoch){halt(next);return}
     halt(next)
     if(e.name==='NotSupportedError'){reset('此瀏覽器不支援分頁分享。請使用電腦版 Chrome 或 Edge。');return}
     reset(e.name==='NotAllowedError'||e.name==='AbortError'?'未分享分頁。你可以重新選擇。':'無法顯示分頁，請確認 Teams 分頁仍開啟，再用電腦版 Chrome 或 Edge 重試。')
   }
 }
 const hidden=()=>{if(!view.hidden)reset('已停止顯示。')}
 $('#collapse').addEventListener('click',()=>{if(!panel.classList.contains('compact'))hidden()})
 const list=document.querySelector('#ragicListView')
 if(list)new MutationObserver(()=>{if(list.hidden)hidden()}).observe(list,{attributes:true,attributeFilter:['hidden']})
 window.addEventListener('pagehide',hidden)
 if(location.hash==='#teams')select(true)
}

function mount($){
 let cleanup
 const box=$('article'),state=$('header span'),exit=$('#personal'),hint=$('#localInfo')
 let client,abort,timer,expire,epoch=0,authenticated=false,locked=false
 const set=html=>{box.innerHTML=html;box.scrollTop=0}
 function clear(){
   cleanup?.();cleanup=null
   epoch++
   clearTimeout(timer);clearTimeout(expire)
   abort?.abort()
   abort=null
   const old=client
   client=null;authenticated=false
   old?.stop().catch(()=>{})
   box.replaceChildren()
 }
 function start(message=''){
   clear()
   const stored=saved()
   state.textContent='尚未登入'
   hint.textContent='登入後顯示所有雲端對話，含封存、私人聊天、群組與頻道。僅供本人使用，請留意螢幕隱私。'
   exit.disabled=false;exit.hidden=true
   set(`<div class="auth"><h3>${stored?'解鎖 Telegram':'用手機掃碼登入'}</h3>
   <small id="warning" role="status"></small>
   ${stored?'':`<label>App api_id<input id="api" inputmode="numeric" autocomplete="off" placeholder="數字 ID"></label>
   <label>App api_hash<input id="hash" type="password" autocomplete="off" placeholder="32 位英數字"></label>
   <small>使用你在 <a href="https://my.telegram.org/apps" target="_blank" rel="noopener noreferrer">Telegram 開發工具</a> 申請的資料。</small>
   <label><input id="keep" type="checkbox"> 在私人電腦加密保留登入</label>`}
   <label id="secret" ${stored?'':'hidden'}>本機解鎖密碼<input id="passcode" type="password" autocomplete="off" placeholder="${stored?'輸入你設定的本機密碼':'自訂至少 10 字，請勿重用 Telegram 密碼'}"></label>
   <button id="begin">${stored?'解鎖並開啟':'顯示 QR Code'}</button>
   ${stored?'<button id="forget">清除本機授權</button>':''}</div>`)
   const warn=$('#warning')
   warn.textContent=message
   if(stored){
     $('#forget').onclick=()=>{
       if(confirm('清除本機資料後需重新掃碼。請另至 Telegram「設定 → 裝置」終止 OP Browser 授權。')){
         localStorage.removeItem(storageKey);start()
       }
     }
   }else $('#keep').onchange=()=>{$('#secret').hidden=!$('#keep').checked}
   $('#begin').onclick=async()=>{
     const id=epoch
     const keep=stored||$('#keep')?.checked
     let pass=keep?$('#passcode').value:''
     let config
     if(keep&&pass.length<10){warn.textContent='本機密碼至少 10 個字元';return}
     $('#begin').disabled=true
     if(stored){
       try{config=await unlock(stored,pass)}catch{warn.textContent='無法解鎖，請確認本機密碼。';$('#begin').disabled=false;return}
     }else{
       config={apiId:Number($('#api').value.trim()),apiHash:$('#hash').value.trim()}
       if(!Number.isInteger(config.apiId)||config.apiId<1||config.apiId>2147483647||!/^[a-f0-9]{32}$/i.test(config.apiHash)){
         warn.textContent='請確認 API ID 和 32 位 API Hash。';$('#begin').disabled=false;return
       }
     }
     if(epoch!==id)return
     warn.textContent=''
     await connect(config,pass,id)
   }
   box.onkeydown=e=>{if(e.key==='Enter'&&e.target.tagName==='INPUT')$('#begin')?.click()}
 }
 async function scan(tg,sdk,id,signal){
   const alive=()=>{signal.throwIfAborted();if(id!==epoch)throw Error('cancelled')}
   let wake,pending=false,wrong=false
   const unwatch=tg.watch(update=>{
     const isToken=u=>u?._==='updateLoginToken'
     if(isToken(update)||isToken(update?.update)||update?.updates?.some(isToken)){
       pending=true
       wake?.('scan')
     }
   })
   const step=async(label,operation)=>{
     alive()
     state.textContent=label
     set('<div class="auth" role="status"><h3></h3><small>請保留此分頁，正在等待 Telegram 回覆。</small></div>')
     $('article h3').textContent=label
     const result=await within(operation(),25000)
     alive()
     return result
   }
   async function twoFactor(){
     for(;;){
       alive()
       state.textContent='兩步驗證'
       set('<div class="auth"><h3>Telegram 兩步驗證</h3><label>雲端密碼<input id="two" type="password" autocomplete="off"></label><small role="alert" id="warning"></small><button id="verify">確認登入</button></div>')
       if(wrong)$('#warning').textContent='密碼未通過，請重新輸入。'
       const field=$('#two')
       field.focus()
       const value=await new Promise((resolve,reject)=>{
         const cancel=()=>reject(signal.reason)
         signal.addEventListener('abort',cancel,{once:true})
         field.onkeydown=e=>{if(e.key==='Enter')$('#verify').click()}
         $('#verify').onclick=()=>{
           if(!field.value)return
           signal.removeEventListener('abort',cancel)
           resolve(field.value);field.value=''
         }
       })
       try{
         await step('驗證兩步密碼中',()=>tg.password(value,signal))
         return
       }catch(e){
         if(e.text!=='PASSWORD_HASH_INVALID')throw e
         wrong=true
       }
     }
   }
   let action='first'
   try{
     for(;;){
       alive()
       pending=false
       let res
       try{
         const label={first:'正在取得 QR Code',scan:'已收到掃碼通知，正在驗證',manual:'正在查詢手機確認結果',renew:'正在更新 QR Code'}[action]
         res=await step(label,()=>tg.token(signal))
         if(res._==='auth.loginTokenMigrateTo'){
           res=await step('正在切換 Telegram 資料中心',()=>tg.migrate(res.dcId,res.token,signal))
         }
       }catch(e){
         alive()
         if(e.text==='SESSION_PASSWORD_NEEDED')return await twoFactor()
         if(e.text==='AUTH_TOKEN_EXPIRED'&&action!=='renew'){action='renew';continue}
         throw e
       }
       if(res._==='auth.loginTokenSuccess'){
         if(res.authorization?._!=='auth.authorization'||!res.authorization.user?.self)throw Error('invalid authorization')
         await step('正在完成登入',()=>tg.authorize(res.authorization))
         return
       }
       if(res._!=='auth.loginToken')throw Error('invalid token response')
       const url='tg://login?token='+btoa(String.fromCharCode(...res.token)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'')
       state.textContent='等待手機確認'
       set('<div class="auth qr"><h3>掃描 QR Code</h3><canvas aria-label="Telegram 登入 QR Code"></canvas><small id="scanInfo" role="status"></small><button id="checkLogin">我已在手機確認</button></div>')
       $('#scanInfo').textContent=action==='first'?'Telegram → 設定 → 裝置 → 連結桌面裝置，掃描後在手機確認。':action==='renew'?'已更新 QR Code，請掃描目前的圖碼。':'尚未收到授權，請確認手機提示。若圖碼已更新，請掃描新碼。'
       hint.textContent='請勿分享 QR Code。手機已確認但畫面沒有切換時，按「我已在手機確認」查詢。'
       await sdk.renderCode($('canvas'),url)
       alive()
       const remaining=Math.min(60000,res.expires*1000-Date.now())
       if(remaining<=0&&action==='renew')throw Error('clock')
       action=await new Promise((resolve,reject)=>{
         const done=reason=>{
           clearTimeout(expire)
           signal.removeEventListener('abort',cancel)
           wake=null
           if(reason==='cancel')reject(signal.reason)
           else resolve(reason)
         }
         const cancel=()=>done('cancel')
         wake=done
         signal.addEventListener('abort',cancel,{once:true})
         $('#checkLogin').onclick=()=>done('manual')
         expire=setTimeout(()=>done('renew'),Math.max(500,remaining))
         if(pending)done('scan')
       })
     }
   }finally{unwatch()}
 }
 async function connect(config,pass,id){
   state.textContent='連線中'
   exit.hidden=false;exit.textContent='取消登入'
   set('<div class="auth" role="status">正在連接 Telegram…</div>')
   abort=new AbortController()
   const signal=abort.signal
   try{
     const sdk=await import('./tg-sdk.js?v=saved1')
     if(epoch!==id)return
     const tg=client=sdk.openClient(config.apiId,config.apiHash)
     await within(tg.prepare(),15000)
     if(epoch!==id)return
     if(config.session){
       await within(tg.restore(config.session),15000)
     }else{
       await scan(tg,sdk,id,signal)
     }
     if(epoch!==id)return
     authenticated=true
     clearTimeout(timer);clearTimeout(expire)
     exit.textContent='登出 Telegram'
     let notice=''
     exit.disabled=true
     if(pass&&!config.session){
       try{
         const session=await tg.export()
         if(epoch!==id)return
         await remember({...config,session},pass,signal)
       }catch{notice='這次無法保留登入。'}
     }
     if(epoch!==id)return
     pass='';config=null
     if(epoch!==id)return
     exit.disabled=false
     state.textContent='讀取對話中'
     box.onkeydown=null
     cleanup=browse($,tg,notice,()=>{
       if(epoch!==id)return
       try{localStorage.removeItem(storageKey)}catch{}
       start('授權已失效，請重新掃碼。')
     })
   }catch(e){
     if(epoch===id)start(e.message==='timeout'?'Telegram 驗證逾時，請檢查手機的裝置列表，再重新登入。':e.message==='clock'?'請確認電腦時間已自動同步，再重新登入。':e.text==='API_ID_INVALID'?'應用程式資料無效。':e.code===420?'Telegram 暫時限制登入，請稍後再試。':'連線失敗，請檢查網路與應用程式資料後重試。')
   }
 }
 exit.onclick=async()=>{
   if(locked)return
   if(!authenticated)return start()
   locked=true;exit.disabled=true
   cleanup?.();cleanup=null
   epoch++; clearTimeout(timer)
   set('<p>正在登出…</p>')
   let message='已登出。'
   try{await within(client.logout(),10000)}catch{message='未確認伺服器登出。請至 Telegram 設定 → 裝置，終止 OP Browser。'}
   try{localStorage.removeItem(storageKey)}catch{}
   locked=false;exit.disabled=false;start(message)
 }
 window.addEventListener('pagehide',clear)
 window.addEventListener('pageshow',e=>{if(e.persisted)start()})
 start()
}

const host = document.querySelector('#communications')
if (host) {
  const syncTheme=()=>host.dataset.theme=document.documentElement.dataset.theme||'light'
  syncTheme()
  new MutationObserver(syncTheme).observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']})
  const root = host.attachShadow({mode:'open'})
  root.innerHTML = `
  <style>
  *{box-sizing:border-box}:host{display:block;width:100%;min-width:0;flex:none;margin-bottom:16px;container-type:inline-size}.panel{overflow:hidden;width:100%;height:clamp(440px,65vh,780px);padding:0;border:0;border-radius:16px;color:#183352;font:15px/1.6 system-ui;background:white;--a:23%;--b:29%}
  header,footer{display:flex;gap:12px;align-items:center;padding:12px 18px}header{background:#122d50;color:white;height:66px}
  strong{font-size:18px;margin-right:auto}button,select,textarea{font:inherit;color:inherit;border-radius:8px;padding:7px 11px;border:1px solid #dbe4ef;background:white}
  button{cursor:pointer;color:#15507e}button:hover,button.active{background:#def2ff;color:#004a84}button:disabled{cursor:default;color:#657589;background:#eef2f6}
  main{display:grid;height:calc(100% - 66px);grid-template-columns:var(--a) 7px minmax(0,1fr) 7px var(--b)}
  main.fold{grid-template-columns:var(--a) 7px minmax(0,1fr)}.fold aside,.fold #right{display:none}
  nav,aside,article{padding:18px;overflow:auto}nav button{width:100%;text-align:left;margin-bottom:10px}
  i{cursor:col-resize;background:#edf2f8;touch-action:none}i:hover{background:#72b5dd}
  article{background:#f1f6fc;display:flex;flex-direction:column;gap:16px}
  section{background:white;border-radius:4px 16px 16px;padding:14px;width:fit-content;max-width:90%;overflow-wrap:anywhere}
  section.op{align-self:end;background:#d4f4ed}footer{margin-top:auto;justify-content:center;color:#526883}
  small[hidden]{display:none}small{display:block;color:#586f87}h3{margin:0 0 14px}p{margin:8px 0 16px}textarea,select{display:block;width:100%;margin:8px 0}li{white-space:pre-wrap;overflow-wrap:anywhere}ul{padding-left:18px}
  @container(max-width:800px){main,main.fold{display:block;overflow:auto}i{display:none}header{gap:5px;padding:8px}strong{font-size:14px}header button{font-size:13px}article{min-height:320px}}

  .panel{box-shadow:0 3px 12px #06182e15}.panel.compact{height:66px}.compact main,.compact #toggle{display:none}
  header span{background:#254469;color:#c8e8ff;padding:3px 10px;border-radius:20px;font-size:13px}
  header button{background:#ffffff13;border-color:#ffffff45;color:white}
  nav button.active{border-color:#3184cf;box-shadow:inset 4px 0 #3184cf}
  nav input{width:100%;font:inherit;background:transparent;color:inherit;padding:8px;border:1px solid #8c9fb5;border-radius:8px;margin-bottom:16px}
  nav small{margin:4px 0}article h3{padding-bottom:12px;border-bottom:1px solid #849fb52e}
  section{box-shadow:0 3px 12px #1731550b}section p{margin:6px 0}
  aside small{margin-bottom:18px}aside b{color:#207375}aside label{font-weight:600}
  aside textarea{resize:vertical}aside button{margin:3px 0}
  #log{background:#1568ab;color:white;border-color:#1568ab}
  li{padding:8px 0;border-bottom:1px solid #829ebc44;font-size:14px}
  i:focus-visible{outline:2px solid #3984dc;outline-offset:-2px}
  :host([data-theme=dark]) .panel{background:#18273a;color:#e9effb}
  :host([data-theme=dark]) article{background:#0d1b2b}
  :host([data-theme=dark]) :is(section,nav button,textarea,select,#pass){background:#24374e;color:#eff6ff;border-color:#455d79}
  :host([data-theme=dark]) :is(section.op,nav button.active){background:#115563}
  :host([data-theme=dark]) :is(small,footer,aside b){color:#b2d5e7}
  :host([data-theme=dark]) i{background:#32465e}
  @container(max-width:600px){header span{font-size:11px;padding:2px 5px}header strong{font-size:13px}header button{padding:6px}nav,aside,article{padding:14px}}

  .auth{width:min(100%,390px);margin:auto;display:grid;gap:10px}
  .auth label{display:block;font-size:14px;font-weight:600}
  .auth input:not([type=checkbox]){width:100%;font:inherit;color:inherit;border:1px solid #99aec4;background:transparent;padding:9px 12px;border-radius:8px;margin-top:3px}
  .auth a{color:#1367b4}.auth [hidden],button[hidden],#warning:empty{display:none}
  .auth h3{margin:0}.auth.qr{text-align:center}.auth canvas{margin:auto;max-width:100%;height:auto!important;aspect-ratio:1}
  .auth button:not(#forget){background:#1568ab;color:white}
  #warning{color:#a7342b;font-weight:bold}
  #messages section{margin:0 0 12px auto;white-space:pre-wrap;word-break:break-word}
  nav b{display:block;background:#1773ae19;border-radius:10px;padding:12px;margin-bottom:18px}
  :host([data-theme=dark]) .auth a{color:#80cdfa}
  :host([data-theme=dark]) #warning{color:#ffac9d}
  @container(max-width:800px){article{max-height:520px}nav{padding-bottom:0}nav b{margin-bottom:6px}}
  @container(max-width:500px){header span{display:none}}
  nav,#cloud{display:flex;flex-direction:column;min-height:0}
  nav{padding:14px;gap:8px}nav h3,nav input,nav button{margin:0}
  #cloud{flex:1;gap:7px}#cloud:empty{flex:0}
  #cloud input{min-width:0}#chats{overflow:auto;scrollbar-width:thin;overscroll-behavior:contain}
  #chats button{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:2px 6px;padding:10px 11px;border:0;border-bottom:1px solid #91a4b52e;border-radius:7px}
  #chats span{overflow:hidden;white-space:nowrap;text-overflow:ellipsis;font-weight:600}
  #chats small{grid-column:1/-1;margin:0;font-size:12px}
  #chats em{border-radius:20px;align-self:center;background:#136ab1;color:white;font:600 12px/20px system-ui;min-width:20px;padding:0 4px;text-align:center}
  .filters{display:flex;gap:4px;flex-wrap:wrap}.filters button{width:auto;padding:3px 7px;font-size:13px}
  .filters button.active{box-shadow:none;background:#1568ab;color:white}
  #desk [hidden],.composer [hidden]{display:none!important}
  .composer{flex:none;border-top:1px solid #91a4b54a;padding-top:6px}
  .composer textarea{resize:vertical;min-height:44px;max-height:100px;margin:4px 0}
  .composer>div,.msgTools{display:flex;align-items:center;gap:8px;justify-content:space-between}
  .composer input{min-width:0;flex:1}
  .composer .quote{max-width:100%;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
  .composer .send,#desk .analyze:not(:disabled){background:#14639e;color:white}
  #messages .msgTools button{margin:0;padding:2px 8px;background:transparent;color:inherit;border-color:#8099ab77}
  .msgTools{font-size:13px;margin:0 0 5px}
  .msgTools label,#desk .consent{cursor:pointer;font-size:14px;font-weight:400}
  #desk .consent{display:block;margin:10px 0}
  #desk select{max-width:100%;background:#f2f6fb;color:#17354e}
  #desk textarea{font-weight:400}
  #desk button{margin:4px 3px 8px 0}
  #desk small{margin:0 0 12px}
  .result{padding-top:10px;border-top:1px solid #8099ab55}
  article:has(.composer){gap:6px}
  #personal{margin-top:auto;text-align:center;flex:none}
  #stream{overflow:auto;min-height:0;flex:1;overflow-anchor:none;scrollbar-width:thin}
  #chatTitle{overflow-wrap:anywhere;margin:0}#messages section{margin:0 0 10px;padding:10px 14px;max-width:90%}
  #messages section.op{margin-left:auto}#messages small{margin-bottom:5px}
  #messages :is(img,a,button){display:block;max-width:100%;margin-top:6px;white-space:normal;overflow-wrap:anywhere}
  #messages .preview{width:248px;height:165px;padding:0;overflow:hidden;background:#819aba15;border:1px solid #819aba42;color:inherit;cursor:zoom-in}
  #messages .preview img{width:100%;height:100%;object-fit:contain;margin:0}
  #messages button.openFile{background:#1169aa;color:white;border:0}
  .attachment{width:min(94vw,1100px);height:86vh;max-width:96vw;max-height:92dvh;padding:0;border:0;border-radius:14px;color:#182d47;background:#fff;white-space:normal}
  .attachment[open]{display:flex;flex-direction:column}
  .attachment::backdrop{background:#061424bb}
  .attachment>div:first-child{display:flex;align-items:center;justify-content:space-between;background:#163452;color:white;gap:12px;padding:10px 16px}
  .attachment strong{overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
  #messages .attachment button{margin:0;flex:none;background:white;color:#163452}
  .attachment>div:last-child{flex:1;min-height:0;overflow:auto;padding:14px}
  .cinema>div:last-child{display:flex;flex-direction:column;justify-content:center;align-items:center;background:#09121f;color:white}
  .cinema video{width:100%;min-height:0;flex:1;object-fit:contain}
  #messages .cinema small{color:white;background:transparent;margin:8px 0 0}
  #messages .cinema small:empty{display:none}
  .attachment object{border:none;width:100%;height:100%}
  .attachment pre{font:15px/1.7 system-ui;white-space:pre-wrap;overflow-wrap:anywhere}
  .attachment table{border-collapse:collapse;min-width:100%;font-size:14px}
  .attachment td{vertical-align:top;white-space:pre-wrap;border:1px solid #d8e1eb;padding:7px;min-width:105px;max-width:360px;overflow-wrap:anywhere}
  .attachment tr:nth-child(odd){background:#f1f6fb}
  #messages .attachment :is(select,small){display:block;background:white;color:#284a6a;margin-bottom:8px}
  .viewer{padding:12px;border:0;border-radius:12px;background:#142437;max-width:96vw;max-height:96vh}
  .viewer::backdrop{background:#061424cc}
  #messages .viewer img{max-height:80vh;max-width:88vw;object-fit:contain;cursor:zoom-out}
  #messages .viewer button{margin:0 0 6px auto}
  #messages a{color:inherit}#older{margin:0 auto 12px}#msgInfo{font-size:12px}
  article:has(#stream){overflow:hidden}
  :host([data-theme=dark]) #chats button.active{background:#165a67}
  @container(max-width:800px){nav:has(#chats){height:360px}article:has(#stream){height:420px}}
  .teamsMode main,.teamsMode header span,.teamsMode #toggle,.compact #teamsView,.compact #switchChat,#teamsView [hidden],#teamsView[hidden]{display:none}
  #switchChat[aria-pressed=true]{margin-left:auto;background:#fff;color:#183352}
  #teamsView{height:calc(100% - 66px);display:flex;flex-direction:column;background:#101c30;color:#f3f7ff}
  #teamsStage{flex:1;min-height:0;display:flex;flex-direction:column;background:#101c30;overflow:auto}
  #teamsIntro{margin:auto;max-width:540px;padding:16px 22px;text-align:center}
  #teamsIntro h3{font-size:20px;margin:10px 0 6px}
  #teamsIntro p{color:#d0dceb;margin:6px auto 16px;text-wrap:pretty}
  #teamsView small{color:#bdcde1;font-size:13px}
  .tabIcon{display:inline-grid;place-items:center;width:50px;height:50px;border-radius:14px;color:white;background:#5355aa}
  .teamsActions,.teamsBar{display:flex;align-items:center;justify-content:center;gap:10px;flex-wrap:wrap}
  .teamsActions{margin-bottom:14px}
  #teamsView button,.teamsActions a{background:#263955;color:white;border:1px solid #536780;border-radius:8px;padding:8px 13px;font:inherit;text-decoration:none}
  #teamsView #chooseTab{background:#5859ba;border-color:#8b8dea;font-weight:600}
  #teamsView button:disabled{opacity:.55;cursor:wait}
  #teamsView button:not(:disabled):hover,.teamsActions a:hover{filter:brightness(1.25)}
  #teamsVideo{width:100%;flex:1;min-height:0;object-fit:contain;background:#060d18}
  #teamsIntro:not([hidden])+#teamsVideo{display:none}
  .teamsBar{font-size:14px;padding:6px 12px;background:#172940}
  .teamsBar:not(:has(button:not([hidden]))):has(output:empty){display:none}
  #teamsNotice{margin-right:auto}
  #teamsView #stopTab{background:#9d3342;border-color:#c05a69}
  .teamsFoot{padding:6px 14px;text-align:center}
  @container(max-width:520px){#switchChat{font-size:12px;padding:5px}#teamsIntro{padding:10px}.teamsBar{gap:4px}.tabIcon{display:none}#teamsView button,.teamsActions a{padding:5px 8px}}
  #teamsView #cropTab,#teamsView .teamsReview :is(.run,.importLog){background:#5556ba;color:white;border-color:#7677d6}
  .teamsReview{width:min(96vw,1680px);height:92vh;max-width:98vw;max-height:96dvh;background:#101c30;color:white;padding:0;border:0;border-radius:14px;overflow:hidden}
  .teamsReview[open]{display:flex;flex-direction:column}
  .teamsReview::backdrop{background:#050e20cb}
  .reviewTop,.commands{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
  .reviewTop{padding:10px 18px;background:#1e3351}
  .reviewBody{flex:1;min-height:0;display:grid;grid-template-columns:minmax(0,1fr) minmax(315px,30%)}
  .capture,.audit{padding:16px;overflow:auto}
  .snapshot{position:relative;overflow:hidden;margin:12px 0;border-radius:5px}
  .snapshot canvas{display:block;width:100%;touch-action:none;cursor:crosshair}
  .bounds{position:absolute;pointer-events:none;border:2px solid #41e9e8;background:#00d5ff0f;box-shadow:0 0 0 100vmax #030b1c83}
  .commands{margin-bottom:10px}
  .audit{background:#f5f7fc;color:#162947}
  .drop{border:1px dashed #6470bd;background:#edf0ff;padding:10px;text-align:center;border-radius:8px;margin-bottom:12px}
  .proof{max-height:30vh;overflow:auto;background:#152237;border-radius:6px}
  .proof canvas{display:block;width:100%;cursor:zoom-in}
  .proof.zoom canvas{width:210%;max-width:none;cursor:zoom-out}
  .checkNote{padding:8px 0;font-size:14px;color:#93450c}
  .audit label{display:block;font-weight:600;font-size:14px}
  .audit :is(input,select,textarea){display:block;font:400 15px/1.5 system-ui;color:#182b45;background:white;border:1px solid #bbc9dc;border-radius:7px;padding:8px;width:100%;margin:4px 0 12px}
  #teamsView .audit small{color:#455c76}
  .audit button{width:100%;margin:6px 0 12px}
  .reviewNote{padding:10px 18px;background:#183c53;color:#d6f6ff}
  @container(max-width:820px){.reviewBody{display:block;overflow:auto}.capture,.audit{overflow:visible}.reviewTop{padding:6px 10px}.reviewNote{font-size:13px}}
  </style>
  <div class="panel" role="region" aria-label="通訊中心"><header><strong>通訊中心</strong><span role="status">尚未登入</span><button id="switchChat" aria-pressed="false" aria-controls="teamsView">Teams 分頁</button><button id="toggle" aria-expanded="true">收合 AI</button><button id="collapse" aria-expanded="true">收合</button></header>
  <main><nav><h3>Telegram</h3><div id="cloud"></div><button id="personal" hidden>取消登入</button></nav>
  <i id="left"></i><article></article><i id="right"></i>
  <aside><h3>AI 工作面板</h3><div id="desk"></div><p id="localInfo"></p>
  <small>僅「我的最愛」可傳送。其他對話唯讀。日誌需確認後才帶入。</small>
  <b>登入與隱私</b><p>請確認網址為 kkk6328.github.io。掃碼會授權 Telegram 帳號登入，傳送範圍由本頁程式限制。</p>
  <small>共用電腦請勿保留登入。離開前請按「登出 Telegram」。關閉分頁會停止更新，無法代替登出。</small></aside></main>
  <div id="teamsView" hidden>
    <div id="teamsStage">
      <div id="teamsIntro">
        <div class="tabIcon" aria-hidden="true"><svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8m-4-4v4M3 7h18"/></svg></div>
        <h3>在這裡看 Teams 畫面</h3>
        <p>你的 Teams 已開著？按「選擇 Teams 分頁」，點選顯示自己名字的 Teams 分頁，再按「分享」。</p>
        <div class="teamsActions"><a href="https://teams.live.com/v2/" target="_blank" rel="noopener noreferrer">還沒開啟 Teams？↗</a><button id="chooseTab">選擇 Teams 分頁</button></div>
        <small>整個分頁會跟著畫面更新，無法辨識帳號或聊天對象。請勿選取登入頁或客戶對話。</small>
      </div>
      <video id="teamsVideo" muted playsinline disablepictureinpicture disableremoteplayback aria-label="所選分頁即時畫面"></video>
      <div class="teamsBar"><output id="teamsNotice" aria-live="polite"></output><button id="cropTab" hidden>框選訊息</button><button id="expandTab" hidden>全螢幕</button><button id="stopTab" hidden>停止顯示</button></div>
    </div>
    <small class="teamsFoot">分頁僅在本機顯示。按「框選訊息」辨識文字，不收音、不上傳截圖。請在 Teams 原分頁操作，切換聊天前先停止顯示。</small>
  </div>
</div>`
  const $ = s => root.querySelector(s)
  mount($)
  mountTeams($)
  for(const bar of root.querySelectorAll('i')){
    const left=bar.id==='left'
    const key=left?'--a':'--b'
    bar.tabIndex=0
    bar.setAttribute('role','separator')
    bar.setAttribute('aria-label',left?'群組欄寬':'工作面板欄寬')
    bar.setAttribute('aria-orientation','vertical')
    const min=left?16:22
    bar.setAttribute('aria-valuemin',min)
    bar.setAttribute('aria-valuemax',34)
    function resize(n){
      const value=Math.min(34,Math.max(min,Math.round(n)))
      $('.panel').style.setProperty(key,value+'%')
      bar.setAttribute('aria-valuenow',value)
    }
    resize(left?23:29)
    bar.onkeydown=e=>{
      if(!['ArrowLeft','ArrowRight'].includes(e.key)) return
      e.preventDefault()
      resize(Number(bar.getAttribute('aria-valuenow'))+((e.key==='ArrowRight')===left?1:-1))
    }
    bar.onpointerdown=e=>bar.setPointerCapture(e.pointerId)
    bar.onpointermove=e=>{
      if(!bar.hasPointerCapture(e.pointerId))return
      const box=$('main').getBoundingClientRect()
      const fraction=(left?e.clientX-box.left:box.right-e.clientX)/box.width
      resize(fraction*100)
    }
  }
  $('#toggle').onclick=()=>{
    const folded=$('main').classList.toggle('fold')
    $('#toggle').textContent=folded?'展開 AI':'收合 AI'
    $('#toggle').setAttribute('aria-expanded',String(!folded))
  }
  $('#collapse').onclick=()=>{
    const compact=$('.panel').classList.toggle('compact')
    $('#collapse').textContent=compact?'展開':'收合'
    $('#collapse').setAttribute('aria-expanded',String(!compact))
  }
}
