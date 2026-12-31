// Only encrypted credentials and an optional session are persisted, never chat history.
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
function mount($){
 const box=$('article'),state=$('header span'),exit=$('#personal'),hint=$('#localInfo')
 let client,abort,timer,expire,epoch=0,authenticated=false,locked=false
 const set=html=>{box.innerHTML=html;box.scrollTop=0}
 function clear(){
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
   hint.textContent='僅讀取「我的最愛」最近 20 筆，不發送訊息，不將內容交給 AI。'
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
     const sdk=await import('./tg-sdk.js?v=qr2')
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
     state.textContent='正在讀取我的最愛'
     hint.textContent='正在向 Telegram 要求最近 20 筆訊息。'
     set('<div id="messages">正在讀取我的最愛…</div>')
     let last=''
     async function refresh(){
       if(epoch!==id)return
       try{
         const rows=await within(tg.history(),25000)
         if(epoch!==id)return
         state.textContent='我的最愛 · 唯讀'
         hint.textContent=notice+'更新於 '+new Date().toLocaleTimeString('zh-TW')+'。網頁開啟時約每 8 秒更新。'
         const next=JSON.stringify(rows)
         if(last!==next){
           const follow=!last||box.scrollHeight-box.scrollTop-box.clientHeight<70
           last=next
           const list=$('#messages')
           list.replaceChildren()
           for(const [date,text] of rows){
             const section=document.createElement('section'),stamp=document.createElement('small')
             stamp.textContent=new Date(date*1000).toLocaleString('zh-TW')
             section.append(stamp,document.createTextNode(text));list.append(section)
           }
           if(!rows.length)list.textContent='我的最愛目前沒有文字訊息。'
           if(follow)box.scrollTop=box.scrollHeight
         }
         timer=setTimeout(refresh,8000)
       }catch(e){
         if(epoch!==id)return
         if(e.code===401){try{localStorage.removeItem(storageKey)}catch{}start('授權已失效，請重新掃碼。');return}
         if(!last)$('#messages').textContent='尚未取得訊息，稍後會自動重試。'
         state.textContent='同步暫停'
         hint.textContent='無法更新，稍後會重新嘗試。'
         timer=setTimeout(refresh,Math.max(30000,(Number(e.seconds)||0)*1000))
       }
     }
     refresh()
   }catch(e){
     if(epoch===id)start(e.message==='timeout'?'Telegram 驗證逾時，請檢查手機的裝置列表，再重新登入。':e.message==='clock'?'請確認電腦時間已自動同步，再重新登入。':e.text==='API_ID_INVALID'?'應用程式資料無效。':e.code===420?'Telegram 暫時限制登入，請稍後再試。':'連線失敗，請檢查網路與應用程式資料後重試。')
   }
 }
 exit.onclick=async()=>{
   if(locked)return
   if(!authenticated)return start()
   locked=true;exit.disabled=true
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
  </style>
  <div class="panel" role="region" aria-label="通訊中心"><header><strong>通訊中心</strong><span role="status">尚未登入</span><button id="toggle" aria-expanded="true">收合 AI</button><button id="collapse" aria-expanded="true">收合</button></header>
  <main><nav><h3>Telegram</h3><b>我的最愛</b><button id="personal" hidden>取消登入</button><small>Teams 尚未串接</small></nav>
  <i id="left"></i><article></article><i id="right"></i>
  <aside><h3>AI 工作面板</h3><b>個人唯讀測試</b><p id="localInfo"></p>
  <small>AI 翻譯、日誌匯入與客戶群組均未啟用。</small>
  <b>登入與隱私</b><p>請確認網址為 kkk6328.github.io。掃碼會授權 Telegram 帳號登入，唯讀範圍由本頁程式限制。</p>
  <small>共用電腦請勿保留登入。離開前請按「登出 Telegram」。關閉分頁會停止更新，無法代替登出。</small></aside></main></div>`
  const $ = s => root.querySelector(s)
  mount($)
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
