(()=>{
'use strict';
const api='https://us-central1-pct-tax-return-review.cloudfunctions.net/pctComplianceCenter';
const trigger=document.getElementById('pctComplianceOpen'),brief=document.getElementById('pctComplianceDue');
if(!trigger)return;
const node=(tag,cls='',text='')=>{const v=document.createElement(tag);v.className=cls;v.textContent=text;return v};
const build=(n,...kids)=>{n.append(...kids);return n};
const box=(cls,...kids)=>build(node('div',cls),...kids),bar=(...kids)=>box('vbar',...kids),tiny=t=>node('div','vtiny',t),title=t=>node('div','vtitle',t),tag=(t,warn=false)=>node('span','vtag'+(warn?' warn':''),t);
const dialog=node('dialog');dialog.id='pctVault';dialog.setAttribute('aria-label','PCT Compliance Center');
const main=node('div','vscroll'),msg=node('div','vnotice'),tools=node('div','vstrip');msg.setAttribute('role','status');
let current=null,rows=[],cats=[],selection=new Map(),objectUrl=null,busy=false,epoch=0,filter={term:'',season:'2027',category:''};
const summary=r=>({id:r.id,versionId:r.versionId});
const nameFor=r=>r.name.replace(/[^\w. &()-]/g,'_')+' - v'+r.version+'.'+r.ext;
const textDate=d=>new Date(d).toLocaleString('en-US',{dateStyle:'medium',timeStyle:'short'});
const notify=(s='',bad=false)=>{msg.textContent=s;msg.classList.toggle('bad',bad)};
let cancelDocument=null;
function dispose(){
 if(cancelDocument)cancelDocument();
 cancelDocument=null;
 if(objectUrl)URL.revokeObjectURL(objectUrl);
 objectUrl=null
}
function invalidate(){epoch++;dispose();main.replaceChildren();tools.replaceChildren();notify();rows=[];selection.clear();current=null;busy=false}
dialog.addEventListener('close',invalidate);
function exit(){if(dialog.open)dialog.close();invalidate()}
async function request(action,fields={},silent=false){
 const uid=fb.auth?.currentUser?.uid,stamp=epoch;
 if(!uid||(!silent&&(!fb.isMasterAdmin||uid!==current)))throw Error('Sign in again with your owner authenticator.');
 const token=await fb.auth.currentUser.getIdToken();
 const reply=await fetch(api,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify({action,...fields}),cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer'});
 const data=await reply.json();
 if(!reply.ok)throw Error(data.error||'Private operation could not be confirmed.');
 if(!silent&&(stamp!==epoch||!dialog.open||fb.auth?.currentUser?.uid!==uid))throw Error('Session closed.');
 return data;
}
async function run(fn){
 if(busy)return;busy=true;notify('Working…');const stamp=epoch;
 try{await fn();if(msg.textContent==='Working…')notify()}
 catch(e){if(dialog.open&&stamp===epoch)notify(e.message||'Please refresh and try again.',true)}
 finally{if(stamp===epoch)busy=false}
}
function button(label,fn,primary=false){
 const b=node('button',primary?'vprimary':'',label);b.type='button';b.onclick=()=>run(fn);return b
}
const close=node('button','','Close');close.type='button';close.onclick=exit;
dialog.append(box('vbody',box('vhead',box('',node('div','vk','PCT PROFESSIONAL SERVICES    /    OWNER ONLY'),node('h2','','Compliance & Security')),close),tools,msg,main));document.body.append(dialog);
function start(...content){
 dispose();main.replaceChildren(...content);main.scrollTop=0;notify();
 tools.replaceChildren(bar(button('Documents',library),button('Upload',()=>edit(),true),button('Activity',activity)),tiny('Compliance Center  •  MFA protected'))
}
function field(t,v){v.setAttribute('aria-label',t);return build(node('label','',t),v)}
function input(type='text',val=''){const el=node('input');el.type=type;el.value=val;el.autocomplete='off';return el}
function select(list){const el=node('select');for(const [k,t] of list){const opt=node('option','',t);opt.value=k;el.append(opt)}return el}
function check(text){const el=input('checkbox');return [el,build(node('label'),el,document.createTextNode(text))]}
function limitRecord(v){return v.restricted||[2,10,11].includes(v.category)}
function flags(v){
 const block=node('div');
 if(v.approval)block.append(tag('Signed & adopted  ·  '+v.approval));
 if(v.effective)block.append(tag('Effective '+v.effective));
 if(limitRecord(v))block.append(tag('Restricted  ·  No export',true));
 for(const k of ['review','expires'])if(v[k])block.append(tag((k==='review'?'Review ':'Expires ')+v[k],Date.parse(v[k])<Date.now()+30*86400000));
 return block
}
function details(v){return box('vinfo',title(v.name),tiny(v.year+' filing season  ·  '+cats[v.category]+'  ·  v'+v.version+'  ·  '+v.ext.toUpperCase()+'  ·  '+Math.ceil(v.bytes/1024)+' KB'),flags(v))}
function from64(s){return Uint8Array.from(atob(s),c=>c.charCodeAt(0))}
function download(bytes,type,name){const a=node('a');const url=URL.createObjectURL(new Blob([bytes],{type}));a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000)}
async function privatePdf(host,bytes,print){
 const stamp=epoch,uid=current;
 let cancelled=false,task=null,painting=null,frame=null;
 const valid=()=>!cancelled&&host.isConnected&&dialog.open&&stamp===epoch&&uid===current&&uid===fb.auth?.currentUser?.uid&&fb.isMasterAdmin;
 const wipe=()=>{for(const c of host.querySelectorAll('canvas'))c.width=c.height=0;frame?.remove();frame=null};
 cancelDocument=()=>{
  cancelled=true;painting?.cancel();wipe();
  if(task)task.destroy().catch(()=>{});
 };
 const info=tiny('Opening private PDF…');info.setAttribute('role','status');host.append(info);
 const failed=()=>{if(valid()){wipe();info.textContent='Preview unavailable. Use Download to open the verified PDF on a protected device.'}};
 try{
  const pdf=await import('/admin/pdfjs-6.5.438/pdf.js');
  if(!valid())return;
  pdf.GlobalWorkerOptions.workerSrc='/admin/pdfjs-6.5.438/pdf.worker.js';
  task=pdf.getDocument({data:bytes,useWorkerFetch:false,useWasm:false,isEvalSupported:false,enableXfa:false,disableAutoFetch:true,disableStream:true,maxImageSize:16777216,canvasMaxAreaInBytes:16777216});
  const doc=await task.promise;
  if(!valid())return;
  async function paint(n,canvas,scale){
   const sheet=await doc.getPage(n);
   if(!valid())return;
   const normal=sheet.getViewport({scale:1});
   const fit=Math.min(scale,1900/normal.width,2400/normal.height);
   const view=sheet.getViewport({scale:fit});
   canvas.width=Math.ceil(view.width);canvas.height=Math.ceil(view.height);
   canvas.setAttribute('aria-label','Page '+n+' of '+doc.numPages);
   painting=sheet.render({canvasContext:canvas.getContext('2d'),viewport:view,intent:print?'print':'display'});
   await painting.promise;painting=null;sheet.cleanup()
  }
  if(print){
   if(doc.numPages>30){info.textContent='Download this longer PDF to print it from a protected device.';return}
   frame=node('iframe','vprint');frame.title='Private print view';host.append(frame);
   const docOut=frame.contentDocument,style=docOut.createElement('style');
   style.textContent='@page{margin:8mm}body{margin:0}canvas{display:block;margin:auto;max-width:100%;max-height:95vh;break-inside:avoid}canvas+canvas{break-before:page}';
   docOut.head.append(style);
   for(let n=1;n<=doc.numPages;n++){
    if(!valid())return;
    info.textContent='Preparing page '+n+' of '+doc.numPages;
    const canvas=docOut.createElement('canvas');docOut.body.append(canvas);
    await paint(n,canvas,Math.min(1.8,Math.sqrt(24000000/(doc.numPages*540000))))
   }
   if(!valid())return;
   info.textContent='If a print dialog does not open, download the PDF and print it privately.';
   frame.contentWindow.focus();frame.contentWindow.print();return
  }
  const screen=node('div','vpages'),canvas=node('canvas');
  let page=1,zoomed=false;
  const show=async num=>{
   if(!valid()||num<1||num>doc.numPages)return;
   prev.disabled=next.disabled=true;info.textContent='Opening page '+num+'…';
   try{
    await paint(num,canvas,2);
    if(!valid())return;
    page=num;prev.disabled=page===1;next.disabled=page===doc.numPages;
    info.textContent='Page '+page+' of '+doc.numPages;
    screen.scrollTop=screen.scrollLeft=0
   }catch{failed()}
  };
  const prev=button('Previous',()=>show(page-1)),next=button('Next',()=>show(page+1));
  const zoom=button('Zoom in',()=>{zoomed=!zoomed;screen.classList.toggle('vzoom',zoomed);zoom.textContent=zoomed?'Fit page':'Zoom in'});
  screen.append(canvas);host.append(bar(prev,next,zoom),screen);
  await show(1)
 }catch{failed()}
}
async function get(v,action){
 const result=await request(action,summary(v)),bytes=from64(result.data);
 const fp=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(n=>n.toString(16).padStart(2,'0')).join('');
 if(fp!==v.sha256||!dialog.open||fb.auth.currentUser?.uid!==current)throw Error('Verification failed. Reopen the library.');
 if(action==='download'){download(bytes,result.mime,nameFor(v));return}
 const host=node('div','vfile');
 start(host);
 host.append(bar(button('‹ Library',library),button('Versions',()=>historyFor(v)),button('Download',()=>get(v,'download')),button('Print',()=>get(v,'print'))),details(v),tiny('SHA-256   '+fp));
 let src,iframe;
 if(result.mime==='application/pdf')return privatePdf(host,bytes,action==='print');
 if(action==='print'){
  iframe=node('iframe');iframe.title='Private document';iframe.referrerPolicy='no-referrer';
  if(result.mime.startsWith('image/')){
   objectUrl=URL.createObjectURL(new Blob([bytes],{type:result.mime}));src='<img style="max-width:100%" src="'+objectUrl+'">';
  }else{
   const pre=node('pre','',new TextDecoder().decode(bytes));pre.style.whiteSpace='pre-wrap';pre.style.overflowWrap='anywhere';src=pre.outerHTML;
  }
  if(action==='print'){notify('Print privately. If no print dialog opens, use the document viewer’s print control.');iframe.onload=()=>{try{iframe.contentWindow.focus();iframe.contentWindow.print()}catch{}}}
  iframe.srcdoc=src;host.append(iframe)
 }else if(result.mime.startsWith('image/')){
  const img=node('img');img.alt=v.name;objectUrl=URL.createObjectURL(new Blob([bytes],{type:result.mime}));img.src=objectUrl;host.append(img)
 }else host.append(node('pre','',new TextDecoder().decode(bytes)))
}
async function historyFor(v){
 const {versions}=await request('history',{id:v.id}),top=rows.find(x=>x.id===v.id);
 start(bar(button('‹ Library',library),button('Add version',()=>edit(top)),button('Review dates',()=>dates(top))),node('h3','',v.name));
 for(const item of versions)main.append(box('vrow',box('vinfo',title('Version '+item.version),tiny(textDate(item.at)),flags(item),tiny(item.sha256)),bar(button('Preview',()=>get(item,'preview')),button('Download',()=>get(item,'download')))))
}
async function activity(){
 const {rows:logs}=await request('activity');start(node('h3','','Recent compliance activity'),tiny('Last 120 actions. Times shown on this device.'));
 for(const e of logs){
  const v=rows.find(v=>v.id===e.id);
  const context=[v?.name,e.version?'v'+e.version:'',e.email,e.selection?.length?e.selection.length+' document(s)':''].filter(Boolean).join('  ·  ');
  main.append(box('vrow',box('vinfo',title(e.action),tiny(context),tiny(e.actor+'  ·  '+textDate(e.at)))))
 }
}
function dates(v){
 const review=input('date',v.review||''),expires=input('date',v.expires||'');
 start(box('vpanel',title('Review schedule'),details(v),field('Review date',review),field('Expiration date',expires),button('Save dates',async()=>{
  await request('dates',{...summary(v),review:review.value,expires:expires.value});await refresh();notify('Dates saved. Tiffany flags dates within 30 days.')
 },true)))
}
function edit(v=null){
 const year=input('number',String(v?.year||filter.season||2027)),name=input('text',v?.name||''),cat=select(cats.map((t,i)=>[i,t])),file=input('file'),review=input('date',v?.review||''),expiry=input('date',v?.expires||'');
 cat.value=String(v?.category??1);for(const el of [year,name,cat])el.disabled=!!v;
 file.accept='.pdf,.txt,.md,.json,.png,.jpg,.jpeg';
 const [sensitive,label]=check('Restricted material • exclude from all audit packages');
 const reclass=()=>{sensitive.disabled=!!v?.restricted||[2,10,11].includes(+cat.value);if(sensitive.disabled)sensitive.checked=true};
 cat.onchange=reclass;reclass();
 const [approved,ack]=check('I reviewed this file and marked any incident, credential or taxpayer information as restricted.');
 const upload=button(v?'Preserve as new version':'Upload privately',async()=>{
  const f=file.files[0];
  if(!approved.checked||!name.value.trim()||!f||!f.size||f.size>5242880)throw Error('Enter a title, choose a file up to 5 MB and confirm the classification.');
  const data=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result.split(',')[1]);r.onerror=()=>reject(Error('Unable to read file.'));r.readAsDataURL(f)});
  await request('upload',{id:v?.id,year:+year.value,name:name.value.trim(),category:+cat.value,restricted:sensitive.checked,classified:true,review:review.value,expires:expiry.value,ext:f.name.split('.').at(-1).toLowerCase(),data});
  selection.clear();filter={term:'',season:year.value,category:''};await refresh();notify('Saved privately. Prior versions are preserved.')
 },true);
 start(box('vpanel',title(v?'Add a version':'Upload a document'),tiny('PDF, TXT, MD, JSON, PNG or JPEG up to 5 MB. Use neutral titles. Never upload passwords, private keys or authentication codes.'),field('Title',name),field('Filing season',year),field('Category',cat),field('File',file),field('Review date',review),field('Expiration date',expiry),label,ack,bar(upload,button('Cancel',library))))
}
function share(){
 if(!selection.size)throw Error('Select the documents for this recipient first.');
 const email=input('email'),selected=[...selection.values()];
 start(box('vpanel',title('Review an encrypted share'),tiny('Verify the recipient independently. This step prepares a private review and sends nothing.'),...selected.map(details),field('Authorized auditor email',email),button('Review recipient and files',async()=>{
  const q=await request('reviewShare',{email:email.value,items:selected.map(summary)});
  const [approve,approval]=check('I authorize this exact recipient and have checked every file for sensitive content.');
  const [kept,separate]=check('I saved the one-time package password and will provide it over a separate verified channel.');
  const send=button('Send encrypted package',async()=>{
   if(!approve.checked||!kept.checked)throw Error('Confirm both checks before sending.');
   if(!confirm('Email an encrypted ZIP containing '+q.items.length+' selected document(s) to '+q.email+'? Delivery cannot be recalled.'))return;
   send.disabled=true;
   await request('sendShare',{email:q.email,review:q.review,secret:q.secret,approved:true,separateChannel:true});
   selection.clear();library();notify('Encrypted package accepted by the mail provider. Confirm receipt separately.');
  },true);
  start(box('vpanel',title('Final approval • '+q.email),tiny('This review expires in ten minutes. Use a fresh owner sign-in. Encrypted attachments cannot be revoked after delivery.'),...q.items.map(details),title('Package password'),tiny('Record privately now. The password is excluded from the email. The recipient needs an AES-compatible ZIP reader.'),node('div','vsecret',q.secret),approval,separate,bar(send,button('Cancel',library))))
 },true),button('Cancel',library)))
}
function reminders(n){brief.textContent=n?'Tiffany • '+n+' review or expiration date(s) due within 30 days':'Compliance Center · Policies, audits & records'}
function library(){
 const boxList=node('div'),search=input('search',filter.term),season=select([['','All seasons'],...[...new Set([2027,...rows.map(x=>x.year)])].sort((a,b)=>b-a).map(x=>[x,x+' filing season'])]),category=select([['','All categories'],...cats.map((n,i)=>[i,n])]);
 search.setAttribute('aria-label','Search documents');search.placeholder='Search records';season.setAttribute('aria-label','Filing season');category.setAttribute('aria-label','Document category');
 season.value=filter.season;category.value=filter.category;
 const count=tiny(''),exportBtn=button('Download selected ZIP',async()=>{
  if(!selection.size||!confirm('Save an unencrypted audit package with the selected documents and index to this device? Store it privately.'))return;
  const r=await request('package',{items:[...selection.values()].map(summary)});download(from64(r.data),'application/zip','PCT-audit-'+new Date().toISOString().slice(0,10)+'.zip')
 }),shareBtn=button('Securely share',share,true);
 const refreshCount=()=>{count.textContent=selection.size+' selected';exportBtn.disabled=shareBtn.disabled=!selection.size};
 function render(){
  filter={term:search.value,season:season.value,category:category.value};boxList.replaceChildren();
  const matches=rows.filter(r=>(!filter.season||String(r.year)===filter.season)&&(!filter.category||String(r.category)===filter.category)&&(r.name+' '+cats[r.category]).toLowerCase().includes(search.value.toLowerCase().trim())).sort((a,b)=>Number(!!b.approval)-Number(!!a.approval));
  if(!matches.length)boxList.append(tiny('No matching documents.'));
  for(const v of matches){
   const pick=input('checkbox');pick.setAttribute('aria-label','Select '+v.name);pick.disabled=limitRecord(v);pick.checked=selection.has(v.id);pick.onchange=()=>{if(pick.checked)selection.set(v.id,v);else selection.delete(v.id);refreshCount()};
   boxList.append(box(v.approval?'vhero':'vrow',pick,details(v),bar(button('Preview',()=>get(v,'preview'),true),button('Download',()=>get(v,'download')),button('History & dates',()=>historyFor(v)))))
  }
  refreshCount()
 }
 search.oninput=render;category.onchange=season.onchange=()=>{selection.clear();render()};
 const due=rows.reduce((n,v)=>n+['review','expires'].filter(k=>v[k]&&Date.parse(v[k])<=Date.now()+30*86400000).length,0);
 reminders(due);start(box('vbar vfilter',search,season,category,button('Refresh',refresh)),bar(count,exportBtn,shareBtn,button('Clear selection',()=>{selection.clear();render()})),tiny('Tiffany reminders  ·  '+(due?due+' past or upcoming deadline(s) within 30 days.':'No deadlines in the next 30 days.')+'  Restricted records are excluded from audit packages.'),boxList);
 render();
}
async function refresh(){const d=await request('list');rows=d.records;cats=d.categories;selection.clear();library()}
trigger.addEventListener('click',()=>{
 if(!fb.isMasterAdmin||!fb.auth?.currentUser)return;
 current=fb.auth.currentUser.uid;dialog.showModal();run(refresh)
});
let subscribed=false;
function listen(){
 if(subscribed)return;
 if(typeof fb==='undefined'||!fb.auth){setTimeout(listen,600);return}
 subscribed=true;fb.auth.onAuthStateChanged(user=>{
  if(!user||current&&current!==user.uid){exit();reminders(0)}
  if(user)setTimeout(async()=>{if(!fb.isMasterAdmin||user.uid!==fb.auth?.currentUser?.uid)return;try{const d=await request('reminders',{},true);if(user.uid===fb.auth?.currentUser?.uid)reminders(d.count)}catch{}},2200)
 })
}
window.addEventListener('pagehide',exit);listen()
})();
