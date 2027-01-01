// Read only selected Office XML parts. Never load relationships, external resources or macros.
const node=(tag,text='')=>{const e=document.createElement(tag);e.textContent=text;return e}
const all=(el,name)=>Array.from(el.getElementsByTagNameNS('*',name))
const plain=data=>{
  let text
  try{text=new TextDecoder(data[0]===255&&data[1]===254?'utf-16le':'utf-8',{fatal:true}).decode(data)}
  catch{text=new TextDecoder('big5').decode(data)}
  if(text.includes('\0'))throw Error('binary')
  return text
}
function showText(box,text){
  box.append(node('pre',text.slice(0,100000)+(text.length>100000?'\n…僅顯示前 10 萬字':'')))
}
function showTable(box,rows){
  const table=node('table')
  for(const row of rows){
    const tr=table.insertRow()
    for(const cell of row)tr.insertCell().textContent=(cell??'').slice(0,500)
  }
  box.append(node('small','預覽最多 200 列、30 欄，每格 500 字。日期與公式可能顯示為原始值。'),table)
}
function csv(text,sep){
  const rows=[]
  let quoted=false,row=[],value=''
  for(let i=0;i<=text.length&&rows.length<200;i++){
    const ch=text[i]
    if(ch==='"'){
      if(quoted&&text[i+1]==='"'){if(value.length<500)value+='"';i++}
      else quoted=!quoted
    }else if(ch===undefined||(!quoted&&(ch===sep||ch==='\r'||ch==='\n'))){
      if(row.length<30)row.push(value)
      value=''
      if(ch!==sep){
        if(ch==='\r'&&text[i+1]==='\n')i++
        if(ch!==undefined||row.length>1||row[0])rows.push(row)
        row=[]
      }
    }else if(value.length<500)value+=ch
  }
  return rows
}
async function office(box,data,ext){
  const {unzipSync}=await import('./office-unzip.js?v=1')
  let size=0,entries=0
  const files=unzipSync(data,{filter:f=>{
    if(++entries>3000)throw Error('limit')
    if(!(ext==='docx'?f.name==='word/document.xml':/^xl\/(sharedStrings|workbook|worksheets\/sheet\d+)\.xml$/.test(f.name)||f.name==='xl/_rels/workbook.xml.rels'))return false
    size+=Math.max(f.originalSize,f.size)
    if(!Number.isSafeInteger(size)||size>12582912||f.originalSize>6291456)throw Error('limit')
    return true
  }})
  function xml(path){
    if(!Object.hasOwn(files,path))throw Error('missing')
    const str=new TextDecoder('utf-8',{fatal:true}).decode(files[path])
    if(/<!DOCTYPE|<!ENTITY/i.test(str))throw Error('invalid')
    const doc=new DOMParser().parseFromString(str,'application/xml')
    if(doc.querySelector('parsererror'))throw Error('invalid')
    return doc
  }
  if(ext==='docx'){
    box.append(node('small','Word 文字預覽，不包含圖片及原始排版。'))
    return showText(box,all(xml('word/document.xml'),'p').map(p=>all(p,'t').map(t=>t.textContent).join('')).join('\n'))
  }
  const shared=files['xl/sharedStrings.xml']?all(xml('xl/sharedStrings.xml'),'si').map(s=>s.textContent):[]
  const paths=new Map(all(xml('xl/_rels/workbook.xml.rels'),'Relationship').map(r=>[r.getAttribute('Id'),r.getAttribute('Target')]))
  const select=node('select'),content=node('div')
  select.setAttribute('aria-label','工作表')
  for(const s of all(xml('xl/workbook.xml'),'sheet')){
    if(['hidden','veryHidden'].includes(s.getAttribute('state')))continue
    const target=paths.get(s.getAttribute('r:id'))||''
    const file=target.startsWith('/')?target.slice(1):'xl/'+target
    if(/^xl\/worksheets\/sheet\d+\.xml$/.test(file)&&Object.hasOwn(files,file))
      select.add(new Option(s.getAttribute('name'),file))
  }
  if(!select.length)throw Error('no sheets')
  box.append(select,content)
  select.onchange=()=>{
    content.replaceChildren()
    try{
      const rows=all(xml(select.value),'row').slice(0,200).map(r=>{
        const row=[]
        for(const c of all(r,'c')){
          const col=c.getAttribute('r')?.match(/^[A-Z]+/)?.[0]
          const i=col?[...col].reduce((n,a)=>n*26+a.charCodeAt(0)-64,0)-1:row.length
          if(i>=30)continue
          const type=c.getAttribute('t'),v=all(c,'v')[0]?.textContent??''
          row[i]=type==='s'?shared[Number(v)]:type==='inlineStr'?all(c,'is')[0]?.textContent:v
        }
        return row
      })
      showTable(content,rows)
    }catch{content.textContent='無法預覽此工作表。'}
  }
  select.onchange()
}
export async function render(box,data,ext,url){
  if(ext==='pdf'){
    if(!navigator.pdfViewerEnabled){box.textContent='此瀏覽器未啟用 PDF 閱讀器，請改用支援 PDF 預覽的瀏覽器。';return}
    if(new TextDecoder().decode(data.slice(0,5))!=='%PDF-')throw Error('invalid')
    const frame=node('object','此瀏覽器無法顯示 PDF，請確認已啟用內建閱讀器。')
    frame.type='application/pdf'
    frame.title='PDF 預覽'
    frame.data=url('application/pdf')
    box.append(frame)
  }else if(ext==='xlsx'||ext==='docx')await office(box,data,ext)
  else if(ext==='csv'||ext==='tsv')showTable(box,csv(plain(data),ext==='tsv'?'\t':','))
  else showText(box,plain(data))
}
