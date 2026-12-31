// Personal mode uses an isolated loopback frame. The parent never receives chat data.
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
  #personal{border-color:#178173;color:#136457;margin:0 0 12px}
  .personal article{padding:0;overflow:hidden}
  .personal iframe{height:100%;width:100%;border:0;min-height:300px}
  .personal nav div,.personal nav input,.personal nav #none,.personal aside>*:not(h3):not(.privacy){display:none}
  .privacy{display:none}.personal .privacy{display:block}
  @container(max-width:800px){.personal article{height:420px}}
  </style>
  <div class="panel" role="region" aria-label="通訊中心"><header><strong>通訊中心</strong><span>模擬資料</span><button id="toggle" aria-expanded="true">收合 AI</button><button id="collapse" aria-expanded="true">收合</button></header>
  <main><nav><h3>Telegram</h3><button id="personal" type="button">連接我的 Telegram</button><small class="privacy">我的最愛 · 唯讀</small><input type="search" aria-label="搜尋群組" placeholder="搜尋群組"><small id="none" hidden>沒有符合的群組</small><div></div><small>Teams 尚未串接</small></nav>
  <i id="left"></i><article></article><i id="right"></i>
  <aside><h3>AI 工作面板</h3><div class="privacy"><b>個人唯讀模式</b><p>不傳送訊息，未啟用 AI 或日誌匯入。</p><p><span id="localInfo" role="status"></span></p><button id="retry">重新載入配對欄</button><p>關閉網頁後，工具仍在運作。請在工具按 Q 登出。</p></div><small>翻譯與分析為範例，未呼叫 AI</small>
  <b>翻譯</b><p id="translation"></p><b>分析與待辦</b><p id="analysis"></p>
  <label>案件狀態<select><option>待追蹤</option><option>待回覆</option><option>處理中</option><option>已解決</option></select></label>
  <textarea maxlength="500" rows="3" placeholder="請勿輸入真實客戶資料"></textarea>
  <button id="log">建立測試日誌</button> <button id="pass">記錄交接</button>
  <ul aria-live="polite"></ul><small>僅供測試，重新整理即清除</small></aside></main></div>`
  const $ = s => root.querySelector(s)
  const groups = [
    ['01　遊戲開啟異常','The game freezes on launch.','遊戲啟動時畫面卡住。','確認裝置、發生時間與遊戲編號。','截圖.png'],
    ['02　測試環境對接','Can you check the UAT response?','能協助確認測試環境的回應嗎？','核對請求時間與錯誤碼。','測試紀錄.txt']
  ].map(([name,en,zh,task,file])=>({name,en,zh,task,file,status:'待追蹤',events:[],note:''}))
  let current
  function renderEvents(){
    $('ul').replaceChildren(...current.events.map(text=>{
      const li=document.createElement('li')
      li.textContent=text
      return li
    }))
  }
  function record(action){
    current.events.unshift(new Date().toLocaleTimeString('zh-TW')+' · 模擬 OP A · '+action)
    renderEvents()
  }
  groups.forEach(group=>{
    const button=$('nav div').appendChild(document.createElement('button'))
    button.textContent=group.name
    button.onclick=()=>{
      $('nav .active')?.classList.remove('active')
      button.classList.add('active')
      current=group
      $('article').innerHTML='<h3></h3><section><small>測試客戶　10:20</small><p></p><small id="file"></small></section><section class="op"><small>模擬 OP A　10:21</small>We’ll check and get back to you.</section><footer>唯讀模擬 · 無法傳送訊息</footer>'
      $('article h3').textContent=group.name
      $('article p').textContent=group.en
      $('#file').textContent='附件範例 · '+group.file
      $('#translation').textContent=group.zh
      $('#analysis').textContent=group.task
      $('select').value=group.status
      $('textarea').value=group.note
      renderEvents()
    }
  })
  $('nav div button').click()
  const personal=$('#personal')
  let pending
  window.addEventListener('message',event=>{
    const frame=$('article iframe')
    if(!frame || event.source!==frame.contentWindow || event.origin!=='http://127.0.0.1:17683' || event.data!=='op-viewer-ready')return
    clearTimeout(pending)
    $('#localInfo').textContent='本機工具已回應。配對後可查看最近 20 筆，約每 8 秒更新。'
  })
  function connectLocal(){
    clearTimeout(pending)
    $('.panel').classList.add('personal')
    $('header span').textContent='本機唯讀'
    personal.textContent='返回模擬資料'
    const frame=document.createElement('iframe')
    frame.title='Telegram 我的最愛'
    frame.referrerPolicy='no-referrer'
    frame.allow='local-network-access http://127.0.0.1:17683; loopback-network http://127.0.0.1:17683'
    frame.src='http://127.0.0.1:17683/viewer'
    $('#localInfo').textContent='請開啟 OP Telegram Live，並允許此頁存取本機網路。'
    $('article').replaceChildren(frame)
    pending=setTimeout(async()=>{
      let denied=false
      try{
        const result=await navigator.permissions.query({name:'local-network-access'})
        denied=result.state==='denied'
      }catch{}
      if($('article iframe')!==frame)return
      $('#localInfo').textContent=denied?'瀏覽器拒絕了本機網路存取。請檢查網站權限，再按下方按鈕。':'未收到回應。請確認工具已登入，且此網站有本機網路權限，再重新載入配對欄。'
    },7000)
  }
  personal.onclick=()=>{
    if(!$('.panel').classList.contains('personal'))return connectLocal()
    clearTimeout(pending)
    $('.panel').classList.remove('personal')
    $('header span').textContent='模擬資料'
    personal.textContent='連接我的 Telegram'
    $('nav .active').click()
  }
  $('#retry').onclick=connectLocal
  if(location.hash==='#telegram-local')connectLocal()
  window.addEventListener('hashchange',()=>{
    if(location.hash==='#telegram-local'&&!$('.panel').classList.contains('personal'))connectLocal()
  })
  $('nav input').oninput=e=>{
    const keyword=e.target.value.trim().toLowerCase()
    for(const button of root.querySelectorAll('nav div button')){
      button.hidden=!button.textContent.toLowerCase().includes(keyword)
    }
    $('#none').hidden=!!$('nav div button:not([hidden])')
  }
  $('textarea').oninput=e=>{current.note=e.target.value}
  $('select').onchange=e=>{
    record(current.status+' → '+e.target.value)
    current.status=e.target.value
  }
  $('#log').onclick=()=>record('日誌 · '+current.zh+' '+current.status)
  $('#pass').onclick=()=>{
    if(!current.note.trim()) return $('textarea').focus()
    record('交接 · '+current.note.trim())
    current.note=$('textarea').value=''
  }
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
