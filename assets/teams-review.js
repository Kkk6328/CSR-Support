import {analyze,transfer,categories} from './telegram-desk.js?v=3'
import {recognize} from './teams-ocr.js?v=1'

function parseRows(raw){
 const rows=[]
 for(const line of raw.split(/\r?\n/).map(s=>s.trim()).filter(Boolean)){
   const header=line.match(/^(.{1,48}?)\s+((?:(?:上午|下午)\s*)?\d{1,2}[:：]\d{2}(?:\s*[ap]m)?)\s*[:：-]?\s*(.*)$/i)
   const named=!header&&line.match(/^([^:：]{1,32})[:：]\s+(.+)$/)
   const last=rows.at(-1)
   if(!header&&!named&&last?.header){last.text+=(last.text?'\n':'')+line;continue}
   const sender=header?.[1]||named?.[1]||''
   rows.push({sender:header?sender+' '+header[2]:sender,text:header?header[3]:named?.[2]||line,
     out:/^(我|您|你|客服|me|you|igaming-op)$/i.test(sender),header:!!header})
 }
 return rows.filter(r=>r.text)
}
export function review(stage,video){
 const dialog=document.createElement('dialog')
 dialog.className='teamsReview'
 dialog.setAttribute('aria-label','Teams 框選分析')
 dialog.innerHTML=`
 <div class="reviewTop"><strong>Teams · 框選訊息</strong><button class="done">關閉並清除</button></div>
 <div class="reviewBody">
  <div class="capture">
   <div class="guide">在左側畫面拖曳框選一段對話，放開後自動辨識。</div>
   <div class="snapshot"><canvas></canvas><div class="bounds" hidden></div></div>
   <div class="commands"><button class="retake">更新畫面</button><label><input type="checkbox" class="append"> 接續上一段</label></div>
   <small>只辨識框內內容。首次會下載約 8 MB 的辨識程式和語言檔，截圖留在本機。請勿框選密碼、驗證碼或未授權資料。</small>
  </div>
  <div class="audit">
   <label>核對文字、發言者與時間<textarea class="transcript" rows="6" maxlength="23500" placeholder="框選後會顯示辨識結果，可直接修正"></textarea></label>
   <label>群組名稱（選填）<input class="group" maxlength="100" placeholder="自聊測試可留空"></label>
   <label>日誌時間（預設為框選時的本機時間）<input class="when" type="datetime-local" required></label>
   <button class="run" disabled>本機 AI 分析</button>
   <div class="results" hidden>
    <label>分類<select></select></label>
    <label>問題描述<textarea class="issue" rows="2"></textarea></label>
    <label>分析及處理進度<textarea class="analysis" rows="6"></textarea></label>
    <label>總結<textarea class="summary" rows="3"></textarea></label>
    <small>只將核對後的文字、群組名稱、時間、分類及分析結果帶入 workspace.pworker168.com 的新增日誌。截圖不傳送，需自行按儲存。</small>
    <button class="importLog">帶入客服日誌</button>
   </div>
  </div>
 </div>
 <output role="status" class="reviewNote" aria-live="polite"></output>`
 stage.append(dialog)
 const q=s=>dialog.querySelector(s)
 const canvas=q('canvas'),bounds=q('.bounds'),note=q('output'),text=q('textarea'),run=q('.run'),result=q('.results')
 const when=q('.when'),group=q('.group'),send=q('.importLog'),category=q('select')
 const fields=['issue','analysis','summary']
 for(const label of [...categories.map(c=>c[0]),'資訊','前端 (技術)','後端 (技術)','待定(請勿濫用)'])category.add(new Option(label,label))
 let job,link,drag,waiting=false
 function status(value){note.textContent=value}
 function invalidate(){
   result.hidden=true
   for(const k of fields)q('.'+k).value=''
   run.disabled=!text.value.trim()||!!job
 }
 function freeze(){
   if(waiting||job||!video.videoWidth||!video.videoHeight||video.readyState<2||video.srcObject?.getVideoTracks()[0]?.muted){
     status('畫面尚未就緒，請稍後再試。');return
   }
   drag=null;bounds.hidden=true
   canvas.width=video.videoWidth;canvas.height=video.videoHeight
   canvas.getContext('2d').drawImage(video,0,0)
   if(text.value)q('.append').checked=true
   status('拖曳框選訊息，包含發言者和時間。')
 }
 function clear(){
   link?.abort();job?.abort();job=null;drag=null
   canvas.width=canvas.height=0
   text.value='';group.value='';when.value=''
   invalidate()
   dialog.remove()
 }
 dialog.addEventListener('close',clear,{once:true})
 const close=()=>{dialog.close();clear()}
 q('.done').onclick=close
 q('.retake').onclick=freeze
 function point(e){
   const r=canvas.getBoundingClientRect()
   return {x:Math.min(1,Math.max(0,(e.clientX-r.left)/r.width)),y:Math.min(1,Math.max(0,(e.clientY-r.top)/r.height))}
 }
 function box(e){
   const p=point(e)
   const x=Math.min(p.x,drag.x),y=Math.min(p.y,drag.y),w=Math.abs(p.x-drag.x),h=Math.abs(p.y-drag.y)
   bounds.hidden=false
   Object.assign(bounds.style,{left:x*100+'%',top:y*100+'%',width:w*100+'%',height:h*100+'%'})
   return {x:Math.floor(x*canvas.width),y:Math.floor(y*canvas.height),w:Math.round(w*canvas.width),h:Math.round(h*canvas.height)}
 }
 canvas.onpointerdown=e=>{
   if(job||waiting||!e.isPrimary||e.button!==0)return
   canvas.setPointerCapture(e.pointerId);drag={...point(e),id:e.pointerId};bounds.hidden=true
 }
 canvas.onpointermove=e=>{if(drag?.id===e.pointerId)box(e)}
 canvas.onpointercancel=()=>{drag=null;bounds.hidden=true}
 canvas.onpointerup=async e=>{
   if(drag?.id!==e.pointerId)return
   const area=box(e);drag=null
   if(area.w<28||area.h<12){status('範圍太小，請重新拖曳框選。');return}
   const append=q('.append').checked&&text.value.trim()
   const task=job=new AbortController()
   const timer=setTimeout(()=>task.abort(),90000)
   invalidate()
   text.readOnly=q('.append').disabled=q('.retake').disabled=true
   status('載入本機辨識工具…')
   try{
     const value=await recognize(canvas,area,task.signal,status)
     if(!dialog.open||job!==task)return
     if(!value){status('未讀到文字，請放大 Teams 後再框選。原文字已保留。');return}
     const combined=append?text.value.trim()+'\n'+value:value
     if(combined.length>23500){status('文字過長，請縮小範圍或分次建立日誌。');return}
     text.value=combined
     status('請核對發言者、時間和數字，再按「本機 AI 分析」。')
   }catch{
     if(dialog.open)status('辨識失敗，請檢查網路或縮小範圍重試。原文字已保留。')
   }finally{
     clearTimeout(timer)
     if(job===task){
       job=null;text.readOnly=q('.append').disabled=q('.retake').disabled=false
       invalidate()
     }
   }
 }
 text.oninput=()=>{invalidate();status('核對完成後請重新分析。')}
 run.onclick=()=>{
   if(job||waiting)return
   const rows=parseRows(text.value)
   if(!rows.length||rows.length>80){status('請選取 1 至 80 則訊息。');return}
   const a=analyze(rows)
   category.value=a.category
   for(const k of fields)q('.'+k).value=a[k]
   result.hidden=false
   status('已在本機分類並摘錄原句。請核對內容，尤其是說話者與案件進度。')
   result.scrollIntoView({block:'nearest'})
 }
 send.onclick=()=>{
   if(!dialog.open||waiting||job||result.hidden||!when.reportValidity())return
   const customer=group.value.trim()
   const draft={source:'teams',customer,conversation:'Teams'+(customer?' · '+customer:'')+'\n'+text.value.trim(),
     category:category.value,date:Math.floor(new Date(when.value).getTime()/1000)}
   for(const k of fields)draft[k]=q('.'+k).value.trim()
   if(fields.some(k=>!draft[k]||draft[k].length>24000)||!(draft.date>0&&draft.date<=4102444800)){status('請確認日誌時間與分析欄位。');return}
   link=new AbortController()
   transfer(draft,link.signal,(msg,pending=false)=>{
     waiting=pending
     for(const control of dialog.querySelectorAll('textarea,select,input,button:not(.done)'))control.disabled=waiting
     status(msg)
   })
 }
 dialog.showModal()
 const now=new Date()
 when.value=new Date(+now-now.getTimezoneOffset()*60000).toISOString().slice(0,16)
 freeze()
 return close
}
