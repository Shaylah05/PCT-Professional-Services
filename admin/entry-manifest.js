import {list,text,pretty,isSecret,guides,checkResponse,checkDocument,groups,interview,splitNote,noteSources,readPage,fieldRows} from './entry-model.js';

function el(tag,cls='',value=''){
  const n=document.createElement(tag);
  if(cls)n.className=cls;
  if(value!=='')n.textContent=value;
  return n;
}
function box(cls,...nodes){const n=el('div',cls);n.append(...nodes);return n}
function btn(label,click,cls='',aria=''){
  const b=el('button',cls,label);b.type='button';b.onclick=click;
  if(aria){b.setAttribute('aria-label',aria);b.title=aria}
  return b;
}
function fold(label,expanded=false){
  const d=el('details');d.open=expanded;d.append(el('summary','',label));return d;
}
function heading(title,note){
  return box('em-heading',el('h5','',title),note?el('small','',note):'');
}
function input(label,type='text'){
  const n=el('input');n.type=type;n.autocomplete='off';n.setAttribute('aria-label',label);return n;
}
const warning=msg=>el('p','em-warn',msg);
const hint=msg=>el('p','em-hint',msg);
const label=(title,field)=>{const n=el('label','',title);n.append(field);return n};
const setValue=(node,content)=>{node.textContent=content};
const describe=msg=>{const n=el('span','em-status',msg);n.setAttribute('role','status');return n};

export function mount(ctx){
  const {scope,session,button,output,current,call}=ctx;
  let alive=true,revision=0,closeViewer=()=>{},secretTimers=new Set(),hideAll=new Set(),busy=false;
  const valid=()=>alive&&current();
  const request=async()=>{
    const data=await call('getAgentFilingIntakeWorkspace',{...scope,includeEntryManifest:true});
    if(!valid()||!checkResponse(data,scope))throw Error('Mismatched source');
    return data;
  };
  const hide=()=>{for(const callback of [...hideAll])callback();for(const t of secretTimers)clearTimeout(t);secretTimers.clear();hideAll.clear()};
  const onHidden=()=>{if(document.hidden)hide()};
  document.addEventListener('visibilitychange',onHidden);
  const cleanup=()=>{revision++;hide();closeViewer();output.replaceChildren()};
  function destroy(){
    alive=false;cleanup();document.removeEventListener('visibilitychange',onHidden);watch.disconnect();
  }
  const watch=new MutationObserver(()=>{if(!valid())destroy()});
  watch.observe(document.body,{childList:true,subtree:true});
  function expire(fn){
    hideAll.add(fn);const t=setTimeout(()=>{hideAll.delete(fn);secretTimers.delete(t);fn()},45000);
    secretTimers.add(t);
    return ()=>{hideAll.delete(fn);secretTimers.delete(t);clearTimeout(t)};
  }
  function copy(value,title,guard=()=>true){
    const b=btn('Copy',async()=>{
      if(!valid()||!b.isConnected||!guard()||!value)return;
      try{await navigator.clipboard.writeText(value);if(b.isConnected)b.textContent='Copied'}
      catch{b.textContent='Copy blocked'}
      setTimeout(()=>{if(b.isConnected)b.textContent='Copy'},1500);
    },'em-copy','Copy '+title);
    return b;
  }
  function fact(name,value,secret=false,canCopy=true,guard=()=>true){
    const row=box('em-fact'),v=el('span','em-value'),controls=box('em-actions');
    const restore=()=>{
      v.textContent=secret&&value?'••••••':value||'No value';controls.replaceChildren();
      if(secret&&value)controls.append(btn('Reveal',()=>{
        if(!valid()||!row.isConnected||!guard())return;
        v.textContent=value;const off=expire(restore);
        controls.replaceChildren(btn('Hide',()=>{off();restore()}));
        if(canCopy)controls.append(copy(value,name,guard));
      },'','Reveal '+name));
      else if(canCopy&&value)controls.append(copy(value,name,guard));
    };
    restore();row.append(el('span','em-label',name),v,controls);return row;
  }
  function protectedValues(){
    const section=box('em-private');
    for(const bank of [false,true]){
      const title=bank?'Bank instructions':'Taxpayer, spouse and dependents';
      const region=box('em-protected'),msg=describe(''),result=box('em-protected-values');
      let ticket=0,off;
      const lock=()=>{ticket++;off?.();result.replaceChildren();control.disabled=false;control.textContent='View '+title.toLowerCase();msg.textContent=''};
      const control=btn('View '+title.toLowerCase(),async()=>{
        if(!valid()||!region.isConnected)return;
        if(result.childElementCount){lock();return}
        if(bank&&!ctx.bankSelected()){msg.textContent='No bank destination selected for this return.';return}
        const token=++ticket;control.disabled=true;msg.textContent='Retrieving protected values…';
        const here=()=>valid()&&region.isConnected&&token===ticket&&!document.hidden;
        try{
          const res=await call(bank?'getAgentPhase4BankDetails':'getAssignedTaxpayerIdentity',{...scope,...(bank?{}:{reveal:true})});
          if(!here())return;
          if((res.leadId&&res.leadId!==scope.leadId)||(res.returnId&&res.returnId!==scope.returnId)||(res.taxYear&&String(res.taxYear)!==scope.taxYear))throw Error();
          function append(k,value){
            if(typeof value==='string'&&value.trim())result.append(fact(k,value.trim(),false,!/[•*]/.test(value),here));
          }
          if(bank){
            if(!ctx.bankSelected())throw Error();
            append('Account holder',res.accountHolderName);append('Account type',res.accountType);
            append('Routing number',res.routingNumber);append('Account number',res.accountNumber);
          }else{
            if(res.leadId!==scope.leadId||res.returnId!==scope.returnId||res.identity?.revealed!==true)throw Error();
            function person(prefix,x){
              if(!x)return;
              append(prefix+' · Name',x.fullName);append(prefix+' · Date of birth',x.dob);
              append(prefix+' · Relationship',x.relationship);append(prefix+' · '+(x.identificationType||'ID'),x.identificationNumber);
            }
            person('Taxpayer',res.identity.taxpayer);person('Spouse',res.identity.spouse);
            list(res.identity.dependents).forEach((v,i)=>person('Dependent '+(i+1),v));
          }
          if(!result.childElementCount)throw Error();
          msg.textContent='Hidden after 45 seconds or when leaving this tab.';control.textContent='Hide '+title.toLowerCase();off=expire(lock);
        }catch{if(here()){result.replaceChildren();msg.textContent='Protected values unavailable for this return.'}}
        finally{if(token===ticket){control.disabled=false;if(!here())lock()}}
      },'em-muted');
      region.append(control,msg,result);section.append(region);
    }
    return section;
  }
  function intake(r){
    const section=box('em-panel'),search=input('Find an intake answer','search');
    search.placeholder='Find an answer, person or field';
    section.append(heading('Intake and return details','Search the saved answers or use Copy beside a value.'),search,protectedValues());
    if(r.ownerIntakeAnswers?.source==='UNAVAILABLE')section.append(warning('This return has no verified intake snapshot. Review the original records.'));
    const body=box('em-group-list'),index=[];
    for(const group of groups(r)){
      const d=fold(group.title+' · '+group.rows.length);
      d.append(el('p','em-path',[group.from,group.guide].filter(Boolean).join('   /   ')));
      const rows=group.rows.map(x=>{
        const row=fact(x.label,x.value,x.sensitive);
        d.append(row);return {row,match:[group.title,x.label,x.sensitive?'':x.value].join(' ').toLowerCase()};
      });
      index.push({d,rows});body.append(d);
    }
    const noResults=hint('No matching intake fields.');noResults.hidden=true;body.append(noResults);
    search.oninput=()=>{
      const match=search.value.trim().toLowerCase();
      for(const {d,rows} of index){
        rows.forEach(x=>x.row.hidden=!x.match.includes(match));d.hidden=rows.every(x=>x.row.hidden);
        d.open=!!match&&!d.hidden;
      }
      noResults.hidden=!index.every(x=>x.d.hidden);
    };
    section.append(body);
    const issues=list(r.entryManifest?.exceptions).map(x=>text(x.detail||x.code));
    for(const f of list(r.entryManifest?.fields))if(!['SUPPORTED','PROTECTED_REFERENCE'].includes(f.state))issues.push(pretty(f.fieldId)+' · '+pretty(f.state));
    if(issues.length){
      const d=fold('Source exceptions · '+issues.length);
      for(const issue of issues)d.append(hint(issue));section.append(d);
    }
    return section;
  }

  function editor(r){
    const section=box('em-panel em-notes'),report=interview(r),details=fold('Interview, follow-ups and evidence');
    const source=noteSources(r),saved=r.finalDueDiligenceNote?.noteText||'';
    const extensionHold=row=>row.taxSoftwareReadiness?.reason==='EXTENSION_REVIEW_REQUIRED'&&row.filingIntent?.status!=='PROCEED_TO_FILE';
    let held=extensionHold(r);
    const guidance='This extension is under review. A final due diligence note can be saved only after the client chooses to proceed with filing. Refresh sources after that choice.';
    const stale=r.softwareEntryStatus?.finalNoteState==='SOURCE_STALE'||r.softwareEntryStatus?.finalNoteState==='INVALID';
    const addRecord=(title,items)=>{
      if(!items.length)return;details.append(heading(title));
      for(const row of items)details.append(el('p','em-record',row));
    };
    addRecord('Intake questions',list(r.questionRecords).map(x=>[text(x.subject?.label||x.subject?.name),x.questionText,text(x.answer)||'No response',x.createdAt].filter(Boolean).join(' · ')));
    addRecord('Recorded follow-ups',report.follow.map(x=>[x.question,x.answer||'No response',x.fromWhom,x.howObtained,x.whenObtained,x.createdAt].filter(Boolean).join(' · ')));
    addRecord('Provided documents',list(r.documents).map(x=>x.name||x.type));
    addRecord('Recorded reviews',report.review.map(x=>[x.documentName||x.documentType,x.note,x.createdAt].filter(Boolean).join(' · ')));
    addRecord('Preparer record',[r.resolution?.resolution,r.dueDiligence?.draftNotes,r.dueDiligence?.form8867Reference].filter(Boolean));
    if(saved)addRecord('Saved PCT note',[saved]);
    if(details.childElementCount===1)details.append(hint('No additional interview or review records.'));
    const instructions=heading('Due diligence',held?guidance:'Review and edit the draft. Save the final text before copying.');
    section.append(instructions,details);
    if(report.checks.length){
      const d=fold('Open questions and inconsistencies · '+report.checks.length,report.checks.length<=3);d.className='em-review';const ul=el('ul');
      report.checks.forEach(x=>ul.append(el('li','',x)));d.append(ul);section.append(d);
    }
    const editor=el('textarea'),count=describe(''),msg=describe(''),chunks=box('em-chunks');
    const dest=el('select');dest.setAttribute('aria-label','Note destination');
    for(const [id,name] of [['8867','Form 8867 · Add Notes'],['return','Internal Return Notes']]){
      const o=el('option','',name);o.value=id;dest.append(o);
    }
    const max=input('Copy size','number');max.min='2';max.max='50000';max.step='1';
    const where=el('p','em-path'),sizeHint=hint(''),noteState=describe('');
    const pref=()=> 'pct.entry.size.'+scope.taxYear+'.'+dest.value;
    const loadPref=()=>{
      let v;try{v=Number(localStorage.getItem(pref()))}catch{}
      max.value=Number.isInteger(v)&&v>=2&&v<=50000?v:dest.value==='8867'?300:500;
      where.textContent=dest.value==='8867'?guides.notes:'Return Notes · internal use';
      sizeHint.textContent=dest.value==='8867'?'PCT copy size only. Check the space remaining in Add Notes. Its limit is unconfirmed.':'The 2024 Return Notes update listed 500 characters. Check the current field.';
    };
    loadPref();
    editor.setAttribute('aria-label','Full due diligence note');editor.spellcheck=false;editor.rows=9;
    editor.value=session.edit??(saved||report.draft);
    editor.placeholder='Record the actual inquiry, response, source and any unresolved issue.';
    const approve=btn('Approve and save in PCT',async()=>{
      if(held||!valid()||busy||button.disabled||!section.isConnected||!editor.value.trim())return;
      const value=editor.value.trim();
      if(value.length>50000)return;
      const live=document.getElementById('pctP17FinalNote');
      if(live&&live.value!==live.defaultValue&&live.value!==saved&&live.value!==value){msg.textContent='Review the unsaved changes in Due Diligence first.';return}
      if(!window.confirm('Save this reviewed note as the final PCT note for '+scope.taxYear+'? '+(saved?'It replaces the previous final text. ':'')+'The interview records remain intact. This does not confirm entry in tax software.'))return;
      busy=true;approve.disabled=editor.disabled=button.disabled=true;msg.textContent='Checking the current record…';
      try{
        const fresh=await request();
        if(!valid()||!section.isConnected)return;
        if(extensionHold(fresh)){
          held=true;
          instructions.querySelector('small').textContent=guidance;
          msg.textContent='Note not saved. The filing choice is pending.';
          return;
        }
        if(noteSources(fresh)!==source){msg.textContent='The source or saved note changed. Refresh before saving.';return}
        const result=await call('saveAgentDueDiligenceRecord',{...scope,action:'SAVE_FINAL_NOTE',noteText:value});
        if(!valid()||!section.isConnected)return;
        const merged={...fresh,...result};
        if(!checkResponse(merged,scope)||result.finalDueDiligenceNote?.noteText!==value)throw Error();
        delete session.edit;session.data=merged;busy=false;section.replaceWith(editorPanel(merged));ctx.afterSave();
      }catch{if(valid())msg.textContent='Could not verify a saved note. Check the saved record before trying again.'}
      finally{busy=false;if(valid()){button.disabled=editor.disabled=false;update()}}
    },'em-primary');
    const approved=()=>!!saved&&editor.value===saved&&!stale&&!busy&&valid();
    function update(){
      const value=editor.value,limit=Number(max.value),ok=approved(),validSize=Number.isInteger(limit)&&limit>=2&&limit<=50000;
      count.textContent=value.length.toLocaleString('en-US')+' characters';
      approve.disabled=held||busy||ok||!value.trim()||value.length>50000;
      noteState.textContent=value.length>50000?'Over the PCT save limit. Preserve the interview and shorten this draft.':ok?'Saved in PCT':stale?'Review updated sources':'Draft · review before copying';
      chunks.replaceChildren();
      if(!validSize){chunks.append(warning('Choose a whole number between 2 and 50,000.'));return}
      if(!value.trim()||!ok)return;
      const pieces=splitNote(value,limit);
      const renderPieces=(start=0)=>{
        for(const [i,part] of pieces.entries()){
          if(i<start)continue;
          if(i===start+25){const more=btn('More sections',()=>{more.remove();renderPieces(i)});chunks.append(more);break}
          const topic=report.parts.find(x=>part.startsWith(x.topic+'\n')||part.startsWith('Tax year '+scope.taxYear+'\n'+x.topic+'\n'));
          const name=(topic?topic.topic+' · ':'')+'Part '+(i+1)+' of '+pieces.length+' · '+part.length+' characters';
          chunks.append(box('em-part',el('span','em-label',name),el('span','em-value',part),copy(part,name,()=>approved()&&Number(max.value)===limit)));
        }
      };
      renderPieces();
    }
    editor.oninput=()=>{session.edit=editor.value;msg.textContent='';update()};
    const draft=btn('Use generated draft',()=>{
      if(editor.value&&editor.value!==saved&&editor.value!==report.draft&&!confirm('Replace your unsaved draft with the generated text?'))return;
      editor.value=report.draft;editor.oninput();
    });draft.disabled=!report.draft;
    const settings=box('em-tools',label('Destination',dest),label('Copy size',max));
    max.oninput=()=>{if(max.value&&max.validity.valid)try{localStorage.setItem(pref(),max.value)}catch{}update()};
    dest.onchange=()=>{loadPref();update()};
    section.append(settings,where,sizeHint,box('em-tools',noteState,count),editor,box('em-tools',approve,draft,msg),chunks);
    if(saved)section.append(btn('Restore saved text',()=>{editor.value=saved;editor.oninput()}));
    update();return section;
  }
  const editorPanel=editor;

  function documents(r){
    const items=list(r.documents),section=box('em-panel em-docs');
    if(!items.length){section.append(heading('Documents','No source documents are attached to this return.'));return section}
    let ticket=0,closePage=()=>{},showId='',docBusy=false;
    const chooser=el('select'),notice=describe(''),stage=box('em-compare'),suspect=new Set(),hashes=new Map();
    chooser.setAttribute('aria-label','Source document');
    items.forEach((x,i)=>{
      const option=el('option','',(i+1)+' · '+(x.name||x.type||'Document'));option.value=String(i);chooser.append(option);
      if(items.some(y=>x!==y&&x.name&&x.name.trim().toLowerCase()===y.name?.trim().toLowerCase()))suspect.add(x.documentId);
    });
    const placeholder=el('option','','Select a source document');placeholder.value='';chooser.prepend(placeholder);chooser.value='';
    const banner=warning('');banner.hidden=true;
    section.append(heading('Source and extracted values',items.length+' document'+(items.length===1?'':'s')+' · Check the original before copying.'),chooser,notice,banner,stage);
    closeViewer=()=>{ticket++;closePage();hashes.clear()};
    const alertDuplicate=()=>{
      banner.hidden=!suspect.has(showId);
      banner.textContent='Possible duplicate. The file name or contents match another upload. Compare both originals.';
    };
    const select=async()=>{
      if(docBusy||busy||!valid())return;
      closePage();const nonce=++ticket;stage.replaceChildren();notice.textContent='';banner.hidden=true;
      if(chooser.value==='')return;
      const doc=items[Number(chooser.value)],id=doc?.documentId;
      const here=()=>valid()&&nonce===ticket&&stage.isConnected;
      if(!id||/[\/\\]/.test(id)||items.filter(x=>x.documentId===id).length!==1){notice.textContent='The document reference is ambiguous.';return}
      showId=id;alertDuplicate();notice.textContent='Loading private original…';
      const ref=ctx.ref(id);
      let url='',pdf,task,render,image,draw=0,page=1,total=1,zoom=1,angle=0,plain='',hash='',record,path;
      const blank=()=>{draw++;render?.cancel();render=null};
      closePage=()=>{
        blank();if(task)task.destroy().catch(()=>{});
        if(url)URL.revokeObjectURL(url);if(image)image.removeAttribute('src');
      };
      const loadRecord=async()=>{
        const snap=await ref.get({source:'server'});
        if(!here()||!snap.exists)throw Error();
        const d=snap.data(),p=checkDocument(d,scope,id);
        if(!p||(path&&path!==p))throw Error();
        path=p;return d;
      };
      try{
        record=await loadRecord();
        if(!here())return;
        url=await ctx.media(path);
        if(!here()){URL.revokeObjectURL(url);return}
        if(!url.startsWith('blob:'))throw Error();
        const response=await fetch(url,{cache:'no-store',credentials:'omit'});
        if(!response.ok)throw Error();
        const blob=await response.blob();
        if(!here())return;
        const bytes=await blob.arrayBuffer();
        hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
        if(!here())return;
        if(hashes.has(hash)&&hashes.get(hash)!==id){suspect.add(id);suspect.add(hashes.get(hash))}
        hashes.set(hash,id);alertDuplicate();
        const mime=blob.type.toLowerCase().split(';')[0];
        if(mime==='application/pdf'){
          const lib=await import('./pdfjs-6.5.438/pdf.js');
          if(!here())return;
          lib.GlobalWorkerOptions.workerSrc='/admin/pdfjs-6.5.438/pdf.worker.js';
          task=lib.getDocument({data:new Uint8Array(bytes),useWorkerFetch:false,useWasm:false,isEvalSupported:false,enableXfa:false,disableAutoFetch:true,disableStream:true,maxImageSize:16777216,canvasMaxAreaInBytes:16777216});
          pdf=await task.promise;total=pdf.numPages;
        }else if(['image/png','image/jpeg'].includes(mime)){
          image=new Image();image.src=url;await image.decode();
        }else if(['text/plain','text/csv'].includes(mime)&&bytes.byteLength<=2000000){
          plain=new TextDecoder().decode(bytes);
        }else throw Error();
        if(!here())return;
        const source=box('em-paper'),fields=box('em-fields'),sheet=box('em-sheet'),indicator=describe(''),size=describe('');
        const prev=btn('‹',()=>move(-1),'','Previous page'),next=btn('›',()=>move(1),'','Next page');
        const minus=btn('−',()=>resize(-.25),'','Zoom out'),plus=btn('+',()=>resize(.25),'','Zoom in');
        const rotate=btn('↻',()=>{angle=(angle+90)%360;paint()},'','Rotate clockwise');
        rotate.disabled=!pdf&&!image;
        source.append(box('em-toolbar',prev,indicator,next,minus,size,plus,rotate),sheet);
        stage.append(source,fields);
        const move=n=>{if(docBusy||page+n<1||page+n>total)return;page+=n;angle=0;zoom=1;paint()};
        const resize=n=>{if(docBusy)return;zoom=Math.max(.5,Math.min(4,zoom+n));paint()};
        function lock(v){
          docBusy=v;chooser.disabled=button.disabled=v;
          for(const b of stage.querySelectorAll('button,input')){if(v){b.dataset.locked=String(b.disabled);b.disabled=true}else if(b.dataset.locked){b.disabled=b.dataset.locked==='true';delete b.dataset.locked}}
        }
        const paint=async()=>{
          if(!here()||docBusy)return;
          blank();const pass=draw,showing=()=>here()&&pass===draw;
          sheet.replaceChildren();fields.replaceChildren();notice.textContent='';sheet.scrollTo(0,0);
          indicator.textContent=page+' / '+total;prev.disabled=page<=1;next.disabled=page>=total;
          size.textContent=Math.round(zoom*100)+'%';minus.disabled=zoom<=.5;plus.disabled=zoom>=4;
          try{
            let lines=[];
            if(pdf||image){
              const canvas=el('canvas'),context=canvas.getContext('2d',{alpha:false});
              canvas.setAttribute('aria-label','Original page '+page+' of '+total);
              const pdfPage=pdf?await pdf.getPage(page):null;
              if(!showing())return;
              const rotation=((pdfPage?.rotate||0)+angle)%360;
              const base=pdfPage?pdfPage.getViewport({scale:1,rotation}):{width:angle%180?image.height:image.width,height:angle%180?image.width:image.height};
              const width=(sheet.clientWidth>20?sheet.clientWidth-20:460)*zoom;
              const scale=Math.min(2*width/base.width,Math.sqrt(14000000/(base.width*base.height)),8192/Math.max(base.width,base.height));
              canvas.width=Math.ceil(base.width*scale);canvas.height=Math.ceil(base.height*scale);
              canvas.style.width=width+'px';
              if(pdfPage){
                const viewport=pdfPage.getViewport({scale,rotation});render=pdfPage.render({canvasContext:context,viewport});await render.promise;
                if(!showing())return;
                const content=await pdfPage.getTextContent().catch(()=>null);
                if(content)lines=content.items.map(i=>i.str||'');
              }else{
                context.translate(canvas.width/2,canvas.height/2);context.rotate(angle*Math.PI/180);
                context.scale(scale,scale);context.drawImage(image,-image.width/2,-image.height/2);
              }
              if(!showing())return;sheet.append(canvas);
            }else{
              const pre=el('pre','',plain);pre.style.fontSize=(zoom*14)+'px';sheet.append(pre);
            }
            const local={...readPage(lines),sourceHash:hash},model=fieldRows(record,local,page,scope.taxYear,total);
            fields.append(heading(model.form||record.selectedFormType||record.documentType||'Source values',
              model.form==='W-2'?guides.w2:model.form==='1099-NEC'?guides.income:'Verify the form and destination.'));
            model.warnings.forEach(w=>fields.append(warning(w)));
            if(!model.rows.length)fields.append(hint('No readable labeled values on this page. Use the original or existing secure analysis.'));
            const analysis=btn('Analyze securely',async()=>{
              if(!showing()||docBusy||busy||!confirm('Run PCT’s existing document analysis on this file? It may incur a provider charge.'))return;
              lock(true);let success=false;
              try{
                const before=await loadRecord();if(!showing())return;
                if(Object.keys(before.pctEntryCorrections||{}).length||Object.values(before.extractedFields||{}).some(x=>x.manuallyCorrected||x.confirmedByPreparer))throw Error();
                await call('analyzeTaxDocument',{leadId:scope.leadId,documentId:id,expectedFormType:before.selectedFormType||''});
                record=await loadRecord();success=true;
              }catch{if(showing())notice.textContent='Analysis unavailable or reviewed values exist. Check the original.'}
              finally{if(showing()){lock(false);if(success)paint()}}
            });
            if((pdf||image)&&!model.blocked&&!Object.keys(record.extractedFields||{}).length&&!Object.keys(record.pctEntryCorrections||{}).length)fields.append(analysis);
            for(const row of model.rows){
              const panel=box('em-field'),guard=()=>showing()&&!docBusy&&!model.blocked&&!row.issues.length;
              panel.append(fact(row.label,row.value,row.sensitive,guard(),showing));
              if(row.issues.length)panel.append(warning(row.issues.join(' · ')));
              if(row.corrected||row.issues.includes('Conflicting values')){
                const original=fold('Original extraction');
                row.original.forEach((v,i)=>original.append(fact('Source '+(i+1),v,row.sensitive,false,showing)));
                panel.append(original);
              }
              const change=btn('Correct',()=>{
                if(!showing()||docBusy)return;
                const entry=input('Correct '+row.label);entry.spellcheck=false;
                entry.maxLength=500;entry.value=row.sensitive?'':row.value;entry.placeholder='Value shown on the original';
                const result=describe(''),cancel=btn('Cancel',()=>{form.remove();change.disabled=false});
                const save=btn('Save correction',async()=>{
                  if(!showing()||docBusy||busy||model.blocked)return;
                  const value=entry.value.trim();
                  if(!value){result.textContent='Enter a value from the original.';return}
                  const corrected={value,by:ctx.uid,at:new Date().toISOString(),sourceHash:hash};
                  const projected={...record.extractedFields};
                  if(row.sourceKey)projected[row.sourceKey]={...projected[row.sourceKey],correctedValue:value,needsReconciliation:false};
                  const test=fieldRows({...record,extractedFields:projected,pctEntryCorrections:{['p'+page]:{[row.key]:corrected}}},local,page,scope.taxYear,total).rows.find(x=>x.key===row.key);
                  if(!test||test.issues.length){result.textContent='Check the original and enter a complete value.';return}
                  lock(true);let success=false;
                  try{
                    await ctx.transaction(async tx=>{
                      const snap=await tx.get(ref),fresh=snap.data();
                      if(!showing()||!snap.exists||checkDocument(fresh,scope,id)!==path||
                        JSON.stringify([fresh.extractedFields,fresh.pctEntryCorrections,fresh.selectedFormType,fresh.analysisVersion,fresh.generation])!==
                        JSON.stringify([record.extractedFields,record.pctEntryCorrections,record.selectedFormType,record.analysisVersion,record.generation]))throw Error();
                      const all=fresh.pctEntryCorrections||{},key='p'+page;
                      const patch={pctEntryCorrections:{...all,[key]:{...all[key],[row.key]:corrected}},updatedAt:ctx.stamp(),activityHistory:ctx.event('Corrected extracted field · page '+page)};
                      if(row.sourceKey&&!(total>1&&!record.extractedFields[row.sourceKey].sourcePage)){
                        const prev=fresh.extractedFields[row.sourceKey];
                        patch.extractedFields={...fresh.extractedFields,[row.sourceKey]:{...prev,originalDetectedValue:prev.originalDetectedValue??prev.detectedValue??null,correctedValue:value,manuallyCorrected:true,confirmedByPreparer:false,needsReconciliation:false}};
                      }
                      tx.update(ref,patch);
                    });
                    record=await loadRecord();success=true;
                  }catch{if(showing())result.textContent='Could not verify the correction. Reload the source before retrying.'}
                  finally{if(showing()){lock(false);if(success){await paint();if(here()&&fields.childElementCount)notice.textContent='Correction saved. Original preserved.'}}}
                },'em-primary');
                const form=box('em-edit',entry,save,cancel,result);panel.append(form);change.disabled=true;entry.focus();
              },'em-correct','Correct '+row.label);
              change.disabled=model.blocked||!/^[\w-]{1,80}$/.test(row.key)||['__proto__','constructor','prototype'].includes(row.key);
              panel.append(box('em-meta',el('small','',row.origin||'Check source'),change));fields.append(panel);
            }
          }catch{if(showing()){sheet.replaceChildren();fields.replaceChildren();notice.textContent='This page could not be verified. Check the original file.'}}
        };
        await paint();
      }catch{if(here()){closePage();stage.replaceChildren();notice.textContent='Private original unavailable. Verify the return, year, document and format.'}}
    };
    chooser.onchange=select;
    return section;
  }
  async function open(force=false){
    if(!valid()||busy)return;
    if(force&&session.edit!=null&&!confirm('Refresh this return and discard the unsaved note draft?'))return;
    if(force){delete session.edit;delete session.data}
    cleanup();const run=revision;
    button.disabled=true;output.append(describe('Loading the selected return…'));
    try{
      const r=session.data||await request();
      if(!valid()||run!==revision)return;
      if(!checkResponse(r,scope))throw Error();
      session.data=r;
      const hold=r.taxSoftwareReadiness;
      const tasks=['AMENDMENT_REVIEW_REQUIRED','EXTENSION_REVIEW_REQUIRED','CURRENT_DOCUMENTS_REQUIRED'].includes(hold?.reason)&&Array.isArray(hold?.missingItems)?hold.missingItems.filter(x=>typeof x==='string'):[];
      output.replaceChildren(...(tasks.length?[warning('Review required. '+tasks.join(' '))]:[]),documents(r),intake(r),editor(r));
    }catch{if(valid()&&run===revision){delete session.data;output.replaceChildren(warning('This return could not be verified. Select the correct client and year, then refresh.'))}}
    finally{if(valid()&&run===revision){button.textContent='Refresh sources';button.disabled=false}}
  }
  button.onclick=()=>open(true);
  return {open,destroy};
}
