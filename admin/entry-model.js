// Pure transforms for the authenticated Owner Entry Manifest. No network or storage.
export const list = value => Array.isArray(value) ? value : [];
export const text = x => x == null ? '' : typeof x === 'boolean' ? (x?'Yes':'No') :
  Array.isArray(x) ? x.map(text).filter(Boolean).join(', ') :
  typeof x === 'object' ? Object.entries(x).map(([k,v])=>pretty(k)+' = '+text(v)).join(' · ') : String(x).trim();
export const pretty = s => String(s||'').replace(/([a-z])([A-Z])/g,'$1 $2').replace(/[._/]+/g,' ').replace(/\s+/g,' ').trim().replace(/^./,x=>x.toUpperCase());
export const isSecret = label => /(?:ssn|itin|ein\b|tax id|tin\b|routing|account (?:no|number)|identification number|birth|dob\b|security number|pin\b|state id|control number)/i.test(pretty(label));
const norm = s => text(s).toLowerCase().replace(/[^a-z0-9]/g,'');
const affirmative = s => /^(yes|true|y|1)$/i.test(text(s));
const negative = s => /^(no|false|n|0)$/i.test(text(s));
const unknown = s => !text(s)||/^(?:unknown|unsure|not sure|missing|unreadable|illegible|n\/a|none provided|null|undefined|[?*•–—-]+)$/i.test(text(s));
export const guides = {
  basics:'Basic Information',
  dependents:'Basic Information → Dependents / Qualifying Person',
  w2:'Federal Section → Income → Form W-2',
  income:'Federal Section → Income',
  business:'Federal Section → Income → Schedule C',
  credits:'Federal Section → Deductions → Credits',
  education:'Federal Section → Deductions → Credits → Education Credits',
  notes:'Federal Section → Deductions → Credits → EIC Check List → Exit → Form 8867 → Add Notes'
};

export function checkResponse(r,s){
  const same = x => x && ['leadId','returnId','taxYear'].every(k=>String(x[k]||'')===s[k]);
  if(!same(r)||(!r.ownerIntakeAnswers&&!r.entryManifest)||(r.entryManifest&&!same(r.entryManifest.scope)))return false;
  const rows=[r.ownerIntakeAnswers,r.intakeSummary,...list(r.questionRecords),...list(r.followUps),...list(r.documentReviews),...list(r.documents),r.resolution,r.finalDueDiligenceNote];
  return rows.every(x=>!x||['leadId','returnId','taxYear'].every(k=>!x[k]||String(x[k])===s[k]));
}
export function checkDocument(d,s,id){
  const path=String(d?.originalStoragePath||d?.storagePath||''),parts=path.split('/');
  const agrees = (fields,v,required=true) => {
    const vals=fields.map(k=>d?.[k]).filter(x=>x!=null&&x!=='');
    return (!required||vals.length>0)&&vals.every(x=>String(x)===v);
  };
  return Boolean(id&&!/[\\\/]/.test(id)&&agrees(['documentId','id'],id,false)&&agrees(['leadId'],s.leadId,false)&&
    agrees(['taxYear','workflowTaxYear'],s.taxYear)&&agrees(['returnId','completedReturnId','workspaceReturnId'],s.returnId)&&
    parts[0]==='taxDocuments'&&parts[1]===s.leadId&&parts[2]===s.taxYear&&parts.length>=4&&
    parts.every(k=>k&&k!=='.'&&k!=='..'&&!/[\\\x00-\x1f]/.test(k)))?path:'';
}
// The saved answer section named "estimate" also contains ordinary intake
// responses. Only a completed estimate on this return establishes its source.
function entryAnswers(r){
  const summary=r.intakeSummary||{}, estimated=summary.estimateUsed===true;
  const money=new Set(['Wages','Federal withholding','State withholding','Childcare amount',
    'Self-employment receipts','Self-employment expenses','Other income','Estimated itemized expenses']);
  const sections=list(r.ownerIntakeAnswers?.sections).map(section=>{
    if(section.id==='organizer'&&summary.skippedWorksheet)
      return {...section,answers:list(section.answers).filter(x=>x.label!=='Business organizer complete')};
    if(section.id!=='estimate'||estimated)return section;
    const answers=list(section.answers).filter(x=>!(summary.legacyBlankAmounts&&x.value===0&&money.has(x.label)));
    return {...section,id:'incomeAnswers',title:'Income and household answers',answers};
  });
  return {sections,estimated};
}

export function groups(r){
  const result=[], manifest=r.entryManifest, fields=list(manifest?.fields);
  const labelFor=id=>({client:'Taxpayer',filing:'Filing status',household:'Household',business:'Schedule C',credits:'Credits and deductions',income:'Income',healthcare:'Health coverage',investments:'Investments',notes:'Client notes',documents:'Document inventory'})[id]||pretty(id);
  const add=(id,title,rows,from)=>{
    const rows2=list(rows).filter(x=>x&&x.label&&text(x.value)!=='').map(x=>({label:x.label,value:text(x.value),sensitive:x.sensitive||isSecret(x.label)}));
    if(!rows2.length)return;
    const tag=(id+' '+title).toLowerCase();
    const [order,guide]=/dependent|^person\d/.test(tag)?[2,guides.dependents]:
      /^(?:client |filing|joint|taxpayer|spouse|return |household)/.test(tag)?[1,guides.basics]:
      /business|schedule c/.test(tag)?[4,guides.business]:
      /education|1098.?t/.test(tag)?[5,guides.education]:
      /credit|deduction/.test(tag)?[5,guides.credits]:
      /income|investment/.test(tag)?[3,guides.income]:[6,''];
    result.push({id,title,rows:rows2,from,order,guide});
  };
  const grouped=new Map();
  for(const f of fields){
    if(f.state!=='SUPPORTED'||f.value==null||/password|token|signature|credential|destinationreference/i.test(f.fieldId))continue;
    const [type,...path]=String(f.fieldId).split('.');
    if(!grouped.has(type))grouped.set(type,[]);
    grouped.get(type).push({label:pretty(path.join('.')||type),value:f.value,sensitive:isSecret(f.fieldId)});
  }
  for(const [type,rows] of grouped)add(type,pretty(type),rows,'Return record');
  for(const g of list(r.intakeSummary?.sections))add(g.id,labelFor(g.id),g.items,'Intake summary');
  for(const g of entryAnswers(r).sections)add(g.id,g.title,g.answers,g.id==='estimate'?'Estimate only':'Client intake');
  for(const [idx,g] of list(r.interview?.dependentFacts).entries()){
    if(!result.some(x=>x.id==='dependentFacts'+idx))add('dependentFacts'+idx,'Dependent interview '+(idx+1)+' · Confirm which dependent',Object.entries(g).filter(([k])=>!/(?:^id|subjectid|token|signature)/i.test(k)).map(([k,value])=>({label:pretty(k),value})),'Interview');
  }
  for(const [id,title,src] of [['general','Household interview',r.interview?.general],['credits','Credits interview',r.interview?.credits],['business','Schedule C interview',r.interview?.scheduleC]]){
    const rows=[];
    function visit(x,key){
      if(x&&typeof x==='object'){for(const [k,v] of Object.entries(x))if(!/token|credential|signature|password|version|subjectId|bankAccount|routingNumber/i.test(k))visit(v,(key?key+' · ':'')+pretty(k));}
      else if(key&&text(x))rows.push({label:key,value:x});
    }
    visit(src,'');
    if(id==='business'&&rows.length===1&&negative(src?.selfEmploymentInterest)){
      if(!result.some(g=>g.rows.some(x=>x.label==='Self-employment response'&&negative(x.value))))
        add('filingInterview','Filing interview',rows,'Interview');
    }else add(id,title,rows,'Interview');
  }
  const answers=new Map();
  for(const q of list(r.questionRecords)){
    if(!q.questionText||!text(q.answer)||/password|token|credential|signature/i.test(q.questionText))continue;
    const topic=q.questionId==='SCHEDULE_C.selfEmploymentInterest'&&negative(q.answer)?
      'Filing Status / Household':q.group||pretty(q.category)||'Other questions';
    if(!answers.has(topic))answers.set(topic,[]);
    answers.get(topic).push({label:[q.subject?.label||q.subject?.name,q.questionText].filter(Boolean).join(' · '),value:q.answer});
  }
  for(const [topic,rows] of answers)add('questionRecords',topic,rows,'Recorded answers');
  return result.sort((a,b)=>a.order-b.order);
}

// A destination size affects only clipboard pieces. The approved PCT string is untouched.
export function splitNote(value,limit){
  if(!Number.isInteger(limit)||limit<2||limit>50000)throw Error('Invalid copy size');
  const out=[];
  for(let offset=0;offset<value.length;){
    let end=Math.min(offset+limit,value.length);
    if(end<value.length||offset>0){
      const part=value.slice(offset,end);
      const topic=part.indexOf('\n\n'),sentence=part.lastIndexOf('. '),space=Math.max(part.lastIndexOf('\n'),part.lastIndexOf(' '));
      if(topic>0)end=offset+topic+2;
      else if(end<value.length&&sentence>limit*.55)end=offset+sentence+2;
      else if(end<value.length&&space>limit*.55)end=offset+space+1;
      if(/[\uD800-\uDBFF]/.test(value[end-1]))end--;
    }
    out.push(value.slice(offset,end));offset=end;
  }
  return out;
}
export function noteSources(r){
  return JSON.stringify([r.ownerIntakeAnswers,r.intakeSummary,r.interview,r.questionRecords,r.followUps,r.documentReviews,r.dueDiligence,r.resolution,r.finalDueDiligenceNote,r.documents,r.softwareEntryStatus]);
}
export function interview(r){
  const {sections,estimated}=entryAnswers(r),flags=list(r.interview?.flags),checks=new Set(),parts=[];
  const ask=t=>checks.add(t);
  const facts=new Map();
  for(const g of sections)for(const a of list(g.answers)){
    if(!text(a.value)||/^person|^dependentFacts|^checklist/.test(g.id))continue;
    if(facts.has(a.label)&&facts.get(a.label)!==text(a.value))ask('Conflicting answers for '+a.label+'. Compare the originals.');
    else facts.set(a.label,text(a.value));
  }
  const f=(name,fallback='')=>facts.get(name)??text(fallback);
  const q=list(r.questionRecords),follow=[...list(r.dueDiligence?.followUps),...list(r.followUps)];
  const docs=list(r.documents),review=list(r.documentReviews).filter(row=>docs.some(d=>d.documentId===row.documentId));
  const rel=new Set(list(r.dueDiligence?.documentsReliedUpon));
  const linked=docs.filter(d=>rel.has(d.documentId));
  // Unsupported references and unchecked uploads are never evidence of review.
  if(review.length!==list(r.documentReviews).length||linked.length!==rel.size)ask('Confirm the evidence references against this return.');
  const safe=s=>text(s).replace(/\b\d{3}[- ]?\d{2}[- ]?\d{4}\b|\b\d{9,}\b|[\w.+-]+@[\w.-]+\.[a-z]+/gi,'[private detail]').replace(/\s+/g,' ');
  const add=(topic,rows)=>{
    const detail=[...new Set(rows.filter(Boolean))].join(' ');
    if(detail)parts.push({topic,body:detail});
  };
  const say=(key,v)=>unknown(v)?'':key+' '+safe(v).replace(/[.]+$/,'')+'.';
  const reported=(label,v)=>{
    if(unknown(v))return '';
    const value=safe(v).replace(/[.]+$/,'');
    if(label==='household circumstances')return 'The client stated “'+value+'.”';
    if(label==='household costs and residents')return 'On household costs and residents, the client reported “'+value+'.”';
    if(label==='education facts')return 'The client described the education expenses or enrollment as follows — “'+value+'.”';
    if(label==='filing status')return 'The client reported '+value+' filing status.';
    if(label==='dependent count'&&/^\d+$/.test(value))return 'The client listed '+value+' dependent'+(value==='1'?'':'s')+'.';
    if(label==='dependent ages')return 'Reported dependent age'+(value.includes(',')?'s':'')+' · '+value+'.';
    if(label==='business activity')return 'The client described the work as “'+value+'.”';
    if(label==='income sources')return 'Reported income sources included “'+value+'.”';
    if(/^(yes|no|true|false)$/i.test(value)){
      const status=affirmative(value);
      if(['a potential competing claim or custody issue','a competing claim','prior disallowance or notice','claim by another person'].includes(label))
        return 'The client reported '+(status?label:'no '+label.replace(/^a (potential )?/,''))+'.';
      if(label==='self-employment response')return 'The client reported '+(status?'':'no ')+'self-employment.';
      return 'The client answered “'+(status?'Yes':'No')+'” to the '+label.replace(/ response$/,'')+' question.';
    }
    if(/^(wage estimate|estimated receipts|estimated expenses)$/.test(label)&&/^\d+(\.\d{1,2})?$/.test(value))return 'The client estimated '+(label==='wage estimate'?'wages':label.replace(/^estimated /,''))+' at $'+value+'.';
    return 'Client report for '+label+' — “'+value+'.”';
  };
  const g=r.interview?.general||{},c=r.interview?.credits||{},biz=r.interview?.scheduleC||{};
  const filing=f('Filing status reported'),hoh=f('Possible Head of Household',c.headOfHousehold);
  const household=f('Household facts',g.householdFacts),costs=f('Household costs and residents',c.hohHouseholdCosts);
  const dep=sections.filter(g=>/^dependentFacts\d+$/.test(g.id)),people=sections.filter(g=>/^person\d+$/.test(g.id));
  const count=f('Dependent count');
  const valuesFor=label=>list(r.intakeSummary?.sections).flatMap(section=>list(section.items)).filter(x=>x.label===label).map(x=>text(x.value));
  for(const key of ['Wages','Federal withholding','Dependent count','W-2 count']){
    if(f(key)&&valuesFor(key).some(v=>v&&v!==f(key)&&Number(v)!==Number(f(key))))ask('Compare '+key.toLowerCase()+' in the intake and return summary.');
  }
  const requested=(re)=>flags.some(x=>re.test(x))||q.some(x=>re.test(x.questionId+' '+x.questionText)&&!negative(x.answer)&&!unknown(x.answer))||re.test(f('Reported situations'));
  const familyLink=()=>dep.some(x=>!(/confirm which dependent/i.test(x.title)))&&people.length;
  const yesHOH=affirmative(hoh)||/^(hoh|head of household)$/i.test(filing)||requested(/\bhoh\b|head.of.household/i);
  const competing=f('Competing claim or custody issue',g.competingClaimant), prior=f('Prior disallowance or notice',g.priorCreditDisallowance);
  if(affirmative(competing))ask('Identify the competing claimant and record the custody facts.');
  if(affirmative(prior))ask('Review the prior notice and record the outcome.');
  if(affirmative(f('Can be claimed by someone else'))&&negative(f('Claim by another person',g.claimedByAnother)))ask('Clarify dependent status and who intends to claim the taxpayer.');
  if(/^mfj$/i.test(filing)&&!f('Spouse name'))ask('Confirm missing spouse information for the joint return.');
  if(yesHOH){
    if(negative(hoh))ask('Head of Household answers differ. Clarify the filing status.');
    if(!costs)ask('Ask who paid the household expenses and how much each person paid.');
    if(!household)ask('Marital and household circumstances are missing.');
    if(!familyLink())ask('Confirm the qualifying person and residency for Head of Household.');
  }
  add(yesHOH?'Head of Household':'Filing and household',[
    reported('filing status',filing),reported('household circumstances',household),
    reported('household costs and residents',costs),reported('a potential competing claim or custody issue',competing),
    reported('prior disallowance or notice',prior),reported('claim by another person',f('Claim by another person',g.claimedByAnother))]);
  if(people.length!==dep.length||(count!==''&&Number(count)!==people.length))ask('Reconcile the dependent count, people and interview records.');
  const dependents=[];
  for(const group of dep){
    const map=new Map(list(group.answers).map(a=>[a.label,text(a.value)]));
    if(/confirm which dependent/i.test(group.title)){ask('Match the unassigned dependent interview to the correct person.');continue}
    const tag='Dependent interview '+(1+Number(group.id.replace(/\D/g,'')));
    const lines=[];
    for(const key of ['Relationship','Months in home','Support','Student','Disability','Temporary absence','Married filing jointly','Competing claimant','Custody']){
      const val=map.get(key);
      if(!unknown(val))lines.push(key.toLowerCase()+' '+safe(val));
      else if(['Relationship','Months in home','Support'].includes(key))ask(tag+' needs '+key.toLowerCase()+'.');
    }
    if(affirmative(map.get('Competing claimant')))ask(tag+' has a competing claim. Check custody and the other claimant.');
    if(Number(map.get('Months in home'))>12||Number(map.get('Months in home'))<0)ask(tag+' has an inconsistent residency duration.');
    if(lines.length){
      const phrases=[];
      if(!unknown(map.get('Relationship')))phrases.push('the relationship as “'+safe(map.get('Relationship'))+'”');
      if(!unknown(map.get('Months in home')))phrases.push(safe(map.get('Months in home'))+' months in the home');
      const more=[...map].filter(([k,v])=>!['Relationship','Months in home'].includes(k)&&!unknown(v)&&!isSecret(k)).map(([k,v])=>k.toLowerCase()+' — '+safe(v));
      dependents.push(tag+' · '+(phrases.length?'The client reported '+phrases.join(' and ')+'. ':'')+
        (more.length?'Other responses included '+more.map(s=>'“'+s+'”').join(', ')+'.':''));
    }
  }
  const family=people.length||dep.length||Number(count)>0;
  if(dependents.length)add('Dependent facts',dependents);
  if(family||requested(/eitc|earned.income|\beic\b/i)){
    add('EITC · review only',[reported(estimated?'wage estimate':'wages',f('Wages')),reported('dependent ages',f('Dependent ages')),reported('dependent residency',f('Dependent residency answer')),
      ...q.filter(x=>/earned.income|\beitc?\b/i.test(x.questionText)&&!isSecret(x.questionText)).map(x=>say('Intake “'+safe(x.questionText)+'” —',x.answer))]);
    if(!f('Wages')&&!f('Self-employment receipts'))ask('Earned income is missing from the intake.');
    if(family&&!f('Dependent ages'))ask('No dependent ages recorded. Compare birth dates with the identity record.');
  }
  if(family||requested(/ctc|odc|child.tax.credit|other.dependent/i)){
    add('CTC / ACTC / ODC · review only',[reported('dependent count',count),reported('a competing claim',competing),
      ...q.filter(x=>/child.tax.credit|other.dependent|\b(?:ctc|actc|odc)\b/i.test(x.questionText)&&!isSecret(x.questionText)).map(x=>say('Intake “'+safe(x.questionText)+'” —',x.answer))]);
    if(!familyLink())ask('Confirm dependency, support, identification and residency for each potential child or dependent credit.');
  }
  const ed=f('Education credit response',c.educationCredit), edFacts=f('Education facts',c.educationFacts);
  if(affirmative(ed)||edFacts||requested(/aotc|education.credit|1098.?t/i)){
    add('AOTC · review only',[reported('education credit response',ed),reported('education facts',edFacts)]);
    if(!edFacts||/unknown|uncertain|not sure|missing/i.test(edFacts))ask('Education facts are incomplete. Check enrollment, qualified expenses, aid and prior claims.');
    if(negative(ed)&&edFacts)ask('Clarify inconsistent education responses.');
  }
  const interest=f('Self-employment response',biz.selfEmploymentInterest),receipts=f('Self-employment receipts'),expenses=f('Self-employment expenses');
  const businesses=list(r.intakeSummary?.sections).filter(s=>s.id==='business').flatMap(s=>list(s.items));
  const activity=Object.entries(biz).some(([key,value])=>key!=='selfEmploymentInterest'&&text(value))||
    r.compliance?.applicability?.scheduleC===true||Number(receipts)!==0||Number(expenses)!==0||
    businesses.length>0||requested(/schedule.?c|self.employment|business.income/i);
  if(affirmative(interest)||/^unsure$/i.test(interest)||activity){
    const details=businesses.filter(x=>!isSecret(x.label)&&/business|activity|receipts|income|expense|records|payment|discrepanc|method/i.test(x.label));
    add('Schedule C',[reported('self-employment response',interest),reported('business activity',biz.businessDescription),
      reported(estimated?'estimated receipts':'self-employment receipts',receipts),reported(estimated?'estimated expenses':'self-employment expenses',expenses),...details.map(x=>reported(x.label.toLowerCase(),x.value))]);
    if(!receipts||!expenses||!businesses.some(x=>/records/i.test(x.label)))ask('Reconcile business amounts and recordkeeping with the available evidence.');
    if(negative(interest)&&activity)ask('Business information conflicts with the self-employment response.');
  }
  const questions=negative(interest)&&!activity?[reported('self-employment response',interest)]:[];
  const included=new Set([...facts.values()].map(safe));
  for(const row of dep)for(const a of list(row.answers))included.add(safe(a.value));
  for(const row of q){
    if(!row.questionText||isSecret(row.questionText))continue;
    if(row.source==='PHASE17_V1'&&row.questionId==='SCHEDULE_C.selfEmploymentInterest'&&
      negative(row.answer)&&negative(interest))continue;
    if(unknown(row.answer)){ask('Missing answer · '+safe(row.questionText));continue}
    const pair='Intake “'+safe(row.questionText)+'” — '+safe(row.answer)+'.';
    const potentialDuplicate=parts.some(p=>p.body.includes(pair));
    // Condense duplicate legacy projections only for keys already described above.
    if(!potentialDuplicate&&!(row.source==='PHASE17_V1'&&included.has(safe(row.answer))&&
      /^(general\.)?(competingClaimant|priorCreditDisallowance|claimedByAnother|householdFacts)$|^(credits\.)?(educationFacts|hohHouseholdCosts)$/.test(row.questionId)))questions.push(pair);
  }
  add('Intake responses',questions);
  const inquiries=[];
  for(const row of follow){
    if(unknown(row.answer))ask('Follow-up still needs a response · '+safe(row.question));
    if(row.question&&!unknown(row.answer))inquiries.push('Recorded follow-up “'+safe(row.question)+'” — '+safe(row.answer)+'.'+
      ([row.fromWhom,row.howObtained,row.whenObtained].filter(Boolean).length?' Source · '+[row.fromWhom,row.howObtained,row.whenObtained].filter(Boolean).map(safe).join(', ')+'.':''));
  }
  add('Additional inquiries',inquiries);
  add('Documented evidence',[
    ...review.map(x=>'Review recorded for '+safe(x.documentName||x.documentType||'document')+(x.note?' — '+safe(x.note):'')+'.'),
    ...linked.map(x=>'Listed as relied upon · '+safe(x.name||x.type||'document')+'.'),
    say('Recorded preparer assessment —',r.resolution?.resolution)]);
  if(docs.some(d=>!review.some(x=>x.documentId===d.documentId)))ask('Some uploaded documents have no recorded review.');
  if(!r.interview?.clientCompleted)ask('Interview completion has not been recorded.');
  if(sections.some(g=>g.id==='checklistDetails'&&list(g.answers).some(x=>/client note/i.test(x.label)||!/^(PROVIDED|UPLOADED|COMPLETE|NOT_APPLICABLE)$/i.test(String(x.value)))))ask('Resolve outstanding document responses and client notes.');
  flags.forEach(x=>ask('Interview flag · '+pretty(String(x).toLowerCase())));
  const draft=parts.length?'Tax year '+r.taxYear+'\n'+parts.map(x=>x.topic+'\n'+x.body).join('\n\n'):'';
  return {parts,draft,checks:[...checks],follow,review};
}

// Exact label and box matching. No positional guessing or cross-page field merging.
const W2={
  employeeSsn:'a · Employee SSN',employerEin:'b · Employer EIN',employerName:'c · Employer name',
  employerAddress:'c · Employer address',employeeName:'e · Employee name',employeeAddress:'f · Employee address',
  box1:'1 · Wages, tips and compensation',box2:'2 · Federal income tax withheld',box3:'3 · Social Security wages',
  box4:'4 · Social Security tax withheld',box5:'5 · Medicare wages and tips',box6:'6 · Medicare tax withheld',
  box7:'7 · Social Security tips',box8:'8 · Allocated tips',box10:'10 · Dependent care benefits',
  box11:'11 · Nonqualified plans',box12:'12 · Codes and amounts',box13:'13 · Indicators',
  statutoryEmployee:'13 · Statutory employee',retirementPlan:'13 · Retirement plan',thirdPartySickPay:'13 · Third-party sick pay',
  box14:'14 · Other',box14a:'14a · Other',box14b:'14b · Treasury tipped occupation codes',
  box15:'15 · State and employer state ID',box16:'16 · State wages',box17:'17 · State income tax',
  box18:'18 · Local wages',box19:'19 · Local income tax',box20:'20 · Locality'
};
const NEC={payerName:'Payer name',payerTin:'Payer TIN',recipientName:'Recipient name',recipientTin:'Recipient TIN',
  box1:'1 · Nonemployee compensation',box1a:'1a · Nonemployee compensation',box1b:'1b · Cash tips',
  box1c:'1c · Treasury tipped occupation code',box1d:'1d · Overtime compensation',
  box2:'2 · Direct sales indicator',box3:'3 · Excess golden parachute payments',box4:'4 · Federal income tax withheld',
  box5:'5 · State tax withheld',box6:'6 · State and payer state number',box7:'7 · State income'};
export function formName(s){
  const v=norm(s).replace(/^form/,'');
  return v==='w2'?'W-2':['1099nec','nec1099'].includes(v)?'1099-NEC':'';
}
const formLabel=(map,k)=>Object.hasOwn(map,k)?(map[k].includes(' · ')?'Box '+map[k]:map[k]):pretty(k);
const aliases={employer:'employerName',employersname:'employerName',employeridentificationnumber:'employerEin',ein:'employerEin',payer:'payerName',payersname:'payerName',payerstin:'payerTin',recipient:'recipientName',employeessocialsecuritynumber:'employeeSsn'};
const canonical=(s,map)=>{
  const k=norm(s);
  if(Object.hasOwn(aliases,k)&&Object.hasOwn(map,aliases[k]))return aliases[k];
  return Object.keys(map).find(x=>norm(x)===k||norm(formLabel(map,x))===k)||'';
};
const amount=(form,k)=>form==='W-2'?/^box(?:[1-8]|10|11|1[6-9])$/.test(k):form==='1099-NEC'&&/^box(?:1[abd]?|[3457])$/.test(k);
const money=/^(?:-?\$?|\(\$?)(?:(?:\d{1,3}(?:,\d{3})+)|\d+)(?:\.\d{1,2})?\)?$/;
export function cleanValue(v,isAmount=false){
  const value=text(v);
  if(isAmount&&money.test(value)&&value.startsWith('(')===value.endsWith(')'))return value.replace(/[,$)]/g,'').replace(/^\(/,'-');
  return value;
}
export function readPage(lines){
  const marked=new Set(),years=new Set(),matches=[];
  for(const line of lines){
    const h=line.trim().match(/^(?:form\s+)?(W-?2|1099[- ]?NEC)(?:\s*[·|–—-]?\s*(20\d\d))?$/i);
    if(h){marked.add(formName(h[1]));if(h[2])years.add(h[2]);}
    const year=line.match(/^\s*(?:tax year|year)\s*[:=]\s*(\d{4})\s*$/i);
    if(year)years.add(year[1]);
  }
  const form=marked.size===1?[...marked][0]:'',map=form==='W-2'?W2:form==='1099-NEC'?NEC:{};
  for(const line of lines){
    const m=line.match(/^\s*([^:=]{1,82})\s*[:=]\s*(.{1,280})\s*$/);
    if(!m)continue;
    const box=m[1].match(/^box\s+(\d{1,2}[a-z]?)(?:\s+(.+))?$/i);
    const key=box?'box'+box[1].toLowerCase():canonical(m[1],map);
    if(!key||!Object.hasOwn(map,key))continue;
    const desc=norm(box?.[2]);
    const official=norm(map[key].split(' · ').at(-1));
    const known={wages:'box1',federalwithholding:'box2',medicarewages:'box5',medicaretax:'box6',socialsecuritytax:'box4'};
    const mismatch=!!desc&&desc!==official&&!(form==='W-2'&&known[desc]===key);
    matches.push({key,value:m[2].trim(),mismatch});
  }
  return {form,years:[...years],matches,ambiguous:marked.size>1};
}
export function fieldRows(record,local,page,year,pageCount=1){
  const hints=[record.selectedFormType,record.suggestedFormType,record.documentType].map(formName).filter(Boolean);
  const forms=new Set([local.form,...hints].filter(Boolean));
  const form=local.form||hints[0]||'',map=form==='W-2'?W2:form==='1099-NEC'?NEC:{};
  const warnings=list(record.analysisWarnings).map(text),items=new Map();
  const badYear=[...local.years,record.extractedTaxYear,record.detectedTaxYear,record.extractedFields?.taxYear?.detectedValue,record.extractedFields?.tax_year?.detectedValue].filter(Boolean).some(x=>String(x)!==year);
  const mismatch=forms.size>1||local.ambiguous;
  if(badYear)warnings.push('Source year differs from this return. Check the original.');
  if(mismatch)warnings.push('Conflicting form types. Check the original before transfer.');
  if(record.formConfidence!=null&&Number(record.formConfidence)<.85)warnings.push('Form identification has low confidence.');
  const add=(key,entry)=>{if(!items.has(key))items.set(key,[]);items.get(key).push(entry)};
  for(const [key,f] of Object.entries(record.extractedFields||{})){
    if(!f||typeof f!=='object'||!Object.hasOwn(f,'detectedValue')&&f.correctedValue==null)continue;
    const assigned=Number(f.sourcePage||0);
    if(assigned>0&&assigned!==page)continue;
    if(!assigned&&page>1)continue;
    const match=canonical(key,map);
    const k=match||key;
    add(k,{key,field:f,value:f.correctedValue??f.detectedValue,origin:'Saved extraction',unbound:!assigned&&pageCount>1,unknownBox:!match&&/^box/.test(norm(key))&&!!form});
  }
  for(const match of local.matches)add(match.key,{...match,origin:'PDF text'});
  const corrections=record.pctEntryCorrections?.['p'+page]||{};
  if(Object.values(corrections).some(c=>local.sourceHash&&c?.sourceHash!==local.sourceHash))warnings.push('The original file changed after a correction. Compare each affected value.');
  for(const k of Object.keys(corrections))if(!items.has(k))items.set(k,[]);
  const required=form==='W-2'?['employerName','employerEin','box1','box2','box3','box4','box5','box6']:
    form==='1099-NEC'?['payerName',Number(year)>=2026?'box1a':'box1','box4']:[];
  if(!local.form&&pageCount>1&&!items.size)return {form:'',warnings,rows:[],blocked:mismatch||badYear};
  const keys=[...new Set([...Object.keys(map).filter(k=>required.includes(k)||items.has(k)),...items.keys()])];
  const rows=keys.map(key=>{
    const values=items.get(key)||[],isMoney=amount(form,key);
    const saved=values.find(x=>x.field),field=saved?.field,override=Object.hasOwn(corrections,key)?corrections[key]:null;
    const raw=values.map(x=>cleanValue(x.value,isMoney)).filter(Boolean);
    const unique=new Set(raw.map(v=>isMoney&&/^-?\d+(\.\d+)?$/.test(v)?String(Number(v)):v));
    const label=formLabel(map,key),sensitive=!!field?.sensitive||isSecret(key)||isSecret(label)||/^(?:employerEin|employeeSsn|payerTin|recipientTin)$/.test(key);
    const value=cleanValue(override?.value??raw[0],isMoney);
    const issues=[];
    if(unknown(value)||/^(?:undefined|null|\[object Object\])$/i.test(value))issues.push(value?'Unreadable':'Missing');
    if(override&&local.sourceHash&&override.sourceHash!==local.sourceHash)issues.push('Original file changed');
    if(override&&field?.correctedValue!=null&&cleanValue(field.correctedValue,isMoney)!==value)issues.push('Correction differs from the workbench');
    if(override&&field?.needsReconciliation)issues.push('New extraction requires review');
    if(!override&&record.formConfidence!=null&&Number(record.formConfidence)<.85)issues.push('Check form type');
    if(isMoney&&!unknown(value)&&!/^[-]?\d+(?:\.\d{1,2})?$/.test(value))issues.push('Unclear amount');
    if(sensitive&&(/[*•]/.test(value)||typeof (override?.value??saved?.value)==='number'))issues.push('Incomplete identifier');
    if(/^(?:employerEin|employeeSsn|payerTin|recipientTin)$/.test(key)&&value&&!/^\d{9}$/.test(value.replace(/[\s-]/g,'')))issues.push('Check identifier');
    if(!override){
      if(unique.size>1||field?.needsReconciliation)issues.push('Conflicting values');
      if(values.some(x=>x.mismatch||x.unknownBox))issues.push('Verify box label');
      if(values.some(x=>x.unbound))issues.push('Page not confirmed');
      if(values.length>1&&values.filter(x=>x.origin==='PDF text').length>1)issues.push('Repeated box');
      if(field&&!field.manuallyCorrected&&!field.confirmedByPreparer){
        if(typeof field.confidence!=='number')issues.push('Confidence unknown');
        else if(field.confidence<.85)issues.push('Low confidence');
      }
      if(field?.reviewWarning)issues.push(text(field.reviewWarning));
      if(typeof field?.detectedValue==='object'&&field.detectedValue!=null&&!field.manuallyCorrected)issues.push('Multiple entries. Verify each value.');
      const revised=Number(year)>=2026;
      if(form==='1099-NEC'&&(revised?key==='box1':/^box1[a-d]$/.test(key)))issues.push('Check form revision');
      if(form==='W-2'&&(revised?key==='box14':/^box14[ab]$/.test(key)))issues.push('Check form revision');
    }
    const original=[...new Set([field?.originalDetectedValue,field?.detectedValue,...values.map(x=>x.value)].map(text).filter(Boolean))];
    return {key,label,sensitive,original,value,issues,isMoney,sourceKey:saved?.key,corrected:!!override||!!field?.manuallyCorrected,origin:override?'Owner correction':values.map(x=>x.origin).join(' + ')};
  });
  return {form,warnings,rows,blocked:badYear||mismatch};
}
