// Extractive, local analysis. No network calls, training on Telegram data or persistent history.
const categories=[
 ['卡單','卡單 未結算 未派彩 注單卡住 未結束 stuck pending unsettled unfinished settlement'],
 ['注單確認','注單確認 查詢注單 下注 確認局號 查單 bet round wager replay check verify'],
 ['帳務 (問題)','餘額 帳務 扣款 重複扣款 錢包 派彩 異常金額 balance debit credit wallet payout refund'],
 ['對接 (問題)','對接 串接 回調 簽名 測試環境 integration callback signature uat api'],
 ['遊戲 (問題)','遊戲無法進入 開啟失敗 遊戲黑屏 閃退 game launch loading crash black screen'],
 ['後台 (問題)','後台 登入失敗 帳號 權限 報表 backoffice login report permission'],
 ['加白','加白 白名單 allowlist whitelist'],
 ['客訴','客訴 投訴 爭議 complaint dispute'],
 ['需求','需求 新增 開通 上架 request enable release']
]
function terms(text){
 const words=text.toLowerCase().match(/[a-z]{2,}|[\u3400-\u9fff]+/g)||[]
 return new Set(words.flatMap(w=>/^[a-z]/.test(w)?[w]:Array.from(w.slice(1),(_,i)=>w.slice(i,i+2))))
}
function overlap(a,b){
 let n=0
 for(const word of a)if(b.has(word))n++
 return n/Math.sqrt(Math.max(1,a.size*b.size))
}
export function analyze(rows){
 const combined=terms(rows.map(m=>m.text+' '+(m.name||'')).join(' '))
 let category='待定(請勿濫用)',best=0
 for(const [key,examples] of categories){
   const score=overlap(terms(examples),combined)
   if(score>best){best=score;category=key}
 }
 // TextRank on message similarity, retaining original wording and attribution.
 const vectors=rows.map(m=>terms(m.text))
 const edges=vectors.map((v,i)=>vectors.map((w,j)=>i===j?0:overlap(v,w)))
 const totals=edges.map(a=>a.reduce((x,y)=>x+y,0))
 let rank=rows.map(()=>1)
 for(let step=0;step<12;step++)rank=rows.map((_,i)=>0.15+0.85*rank.reduce((n,r,j)=>n+r*edges[j][i]/(totals[j]||1),0))
 const cut=(s,n)=>s.length>n?s.slice(0,n)+'…':s
 const line=m=>(m.sender||'未標示')+'：'+cut(m.text||m.name||'',360)
 const important=rows.map((r,i)=>i).sort((a,b)=>rank[b]-rank[a]).slice(0,3).sort((a,b)=>a-b)
 const issue=rows.find(m=>!m.out&&m.text)||rows.find(m=>m.text)||rows[0]
 const follow=rows.filter(m=>/待確認|待回覆|請協助|追蹤|稍等|確認中|待處理|pending|follow up|please check|investigating/i.test(m.text)).slice(-2)
 const handled=rows.filter(m=>m.out).slice(-2)
 return {category,issue:line(issue),summary:important.map(i=>line(rows[i])).join('\n'),
  analysis:['分類建議：'+category,'問題摘錄：'+line(issue),'本帳號回覆／紀錄：'+(handled.map(line).join('\n')||'未選取'),
   '最後一則：'+line(rows.at(-1)),'待追蹤線索：'+(follow.map(line).join('\n')||'請人工確認')].join('\n\n')}
}
export function desk({article,panel,self,chat,tg,refresh,fail,signal}){
 const picked=new Map()
 let reply,editor,busy=false,revision
 panel.innerHTML=`<b>Telegram · 日誌分析</b><p class="picked"></p>
 <label class="consent"><input type="checkbox"> 我已取得本次所選內容所有相關人員的明確、知情且持續有效的同意，可在本機分析。</label>
 <button class="analyze" disabled>本機 AI 分析</button> <button class="reset">清除選取</button>
 <small>自動分類及摘錄原句，不上傳至 AI 服務。附件只列檔名。切換對話會清除選取及結果。</small>
 <div class="result" hidden><label>分類<select></select></label><label>問題描述<textarea rows="3"></textarea></label>
 <label>AI 分析<textarea rows="7"></textarea></label><label>總結<textarea rows="4"></textarea></label>
 <label>所選對話（可遮蔽個資）<textarea rows="5"></textarea></label>
 <p role="status"></p></div>`
 const q=s=>panel.querySelector(s)
 const agree=q('input'),run=q('.analyze'),result=q('.result'),status=q('[role=status]')
 for(const c of [...categories.map(x=>x[0]),'資訊','前端 (技術)','後端 (技術)','待定(請勿濫用)'])q('select').add(new Option(c,c))
 const fields=[...panel.querySelectorAll('textarea')]
 function reset(){
   revision?.abort()
   revision=new AbortController()
   q('.picked').textContent=picked.size?'已選 '+picked.size+' 則（最多 40 則）':'勾選訊息旁的「選取」開始'
   agree.checked=false;run.disabled=true;result.hidden=true;status.textContent=''
   q('select').disabled=false;fields.forEach(f=>{f.value='';f.disabled=false})
 }
 reset()
 signal.addEventListener('abort',()=>{revision.abort();panel.replaceChildren()},{once:true})
 q('.reset').onclick=()=>{picked.clear();article.querySelectorAll('.pick').forEach(el=>el.checked=false);reset()}
 agree.onchange=()=>{if(!agree.checked)reset();else run.disabled=!picked.size}
 let date
 run.onclick=()=>{
   if(!agree.checked||!picked.size||signal.aborted)return
   const rows=[...picked.values()].sort((a,b)=>a.id-b.id)
   const transcript=['Telegram · '+chat.title,...rows.map(m=>new Date(m.date*1000).toLocaleString('zh-TW',{timeZone:'Asia/Taipei'})+' '+(m.sender||'未標示')+'：'+m.text+(m.name?'〔附件：'+m.name+'〕':''))].join('\n')
   if(transcript.length>24000){q('.picked').textContent='所選內容超過 24,000 字，請減少選取。';return}
   const a=analyze(rows)
   date=rows[0].date
   q('select').value=a.category
   fields.forEach((f,i)=>f.value=[a.issue,a.analysis,a.summary,transcript][i])
   result.hidden=false
   status.textContent='僅在此分頁顯示，尚未連接正式日誌。'
 }
 if(self){
   editor=document.createElement('div')
   editor.className='composer'
   editor.innerHTML=`<button class="quote" hidden></button><textarea rows="2" maxlength="4096" placeholder="僅傳到自己的「我的最愛」" aria-label="測試訊息"></textarea><div><input aria-label="附加檔案" type="file"><button class="send">傳到我的最愛</button></div><small role="status"></small>`
   article.append(editor)
   const text=editor.querySelector('textarea'),file=editor.querySelector('input'),send=editor.querySelector('.send'),note=editor.querySelector('small')
   const quote=editor.querySelector('.quote')
   quote.onclick=()=>{reply=null;quote.hidden=true;quote.textContent=''}
   send.onclick=async()=>{
     if(busy||signal.aborted||!editor.isConnected)return
     const body=text.value.trim(),attachment=file.files[0]
     if(!body&&!attachment){note.textContent='請輸入文字或選擇附件。';return}
     if(attachment&&(!attachment.size||attachment.size>52428800||body.length>1024)){note.textContent='請選擇 50 MB 內的非空檔案，說明限 1,024 字。';return}
     if(!confirm('確認只傳送到你的 Telegram「我的最愛」？'+(attachment?'\n附件：'+attachment.name:'')))return
     busy=send.disabled=text.disabled=file.disabled=quote.disabled=true
     note.textContent='傳送中…'
     try{
       await tg.sendSaved(body,attachment,reply?.id,signal)
       if(signal.aborted)return
       text.value='';file.value='';quote.onclick()
       note.textContent='已傳到我的最愛。'
       refresh()
     }catch(e){
       if(!signal.aborted){fail(e);note.textContent='未確認送達，請先查看我的最愛，避免重複傳送。'}
     }finally{busy=send.disabled=text.disabled=file.disabled=quote.disabled=false}
   }
 }
 return {
   remove(id){
     if(picked.delete(id))reset()
     if(reply?.id===id)editor.querySelector('.quote').onclick()
   },
   decorate(card,m){
     if(m.blocked||m.restricted||chat.protected)return
     const tools=document.createElement('div')
     tools.className='msgTools'
     tools.innerHTML='<label><input type="checkbox" class="pick">選取</label>'
     const box=tools.querySelector('input')
     box.onchange=()=>{
       if(box.checked&&picked.size>=40){box.checked=false;return}
       if(box.checked)picked.set(m.id,m)
       else picked.delete(m.id)
       reset()
       if(box.checked&&panel.closest('main').classList.contains('fold'))panel.getRootNode().querySelector('#toggle').click()
     }
     if(self){
       const button=document.createElement('button')
       button.textContent='回覆'
       button.onclick=()=>{
         if(busy||signal.aborted)return
         reply=m
         const quote=editor.querySelector('.quote')
         quote.textContent='回覆：'+(m.text||m.name||'訊息').slice(0,48)+' ×'
         quote.hidden=false;editor.querySelector('textarea').focus()
       }
       tools.append(button)
     }
     card.append(tools)
   }
 }
}
