const KNOWN_TYPOS=[
 ['以经','已经','表示动作完成或情况变化的副词写作“已经”，“已”不写成“以”。'],
 ['因该','应该','表示应当或情理上如此，规范写法是“应该”。'],
 ['按装','安装','表示装配、设置，规范写法是“安装”。'],
 ['防碍','妨碍','表示阻碍、干扰，用“妨碍”的“妨”。'],
 ['迫不急待','迫不及待','固定成语写作“迫不及待”，“及”表示来得及。'],
 ['再接再励','再接再厉','固定成语写作“再接再厉”，最后一字是“厉”。'],
 ['一愁莫展','一筹莫展','“筹”指计策、办法，成语写作“一筹莫展”。'],
 ['穿流不息','川流不息','“川流”像河水不断流动，成语用“川”。'],
 ['谈笑风声','谈笑风生','成语写作“谈笑风生”，“风生”形容兴致高。'],
 ['明辩是非','明辨是非','这里表示分辨是非，用“辨”。'],
 ['默守成规','墨守成规','“墨守成规”的“墨”来自墨翟守城的典故。'],
 ['呕心历血','呕心沥血','“沥”表示液体一滴滴落下，成语写作“呕心沥血”。'],
 ['甘败下风','甘拜下风','成语用表示敬服的“拜”，写作“甘拜下风”。'],
];

export function approvedCorrections(text, records=[]) {
  if(!Array.isArray(records))return [];
  const clean=[];
  for(const value of records.slice(0,500)){
    const start=Number(value?.start),end=Number(value?.end),replacement=String(value?.replacement||'').trim(),reason=String(value?.reason||'').trim();
    if(value?.approved!==true||!Number.isInteger(start)||!Number.isInteger(end)||start<0||end>text.length||end<=start)continue;
    const original=text.slice(start,end);
    if(original!==value.original||!original.trim()||replacement===original||!replacement||!reason||reason.length>160)continue;
    if(/[\r\n\t]/.test(original+replacement)||Array.from(original).length>12||Array.from(replacement).length>12)continue;
    const originalChars=Array.from(original),replacementChars=Array.from(replacement);
    if(originalChars.length!==replacementChars.length||originalChars.some((ch,i)=>ch===replacementChars[i]))continue;
    if(clean.some(item=>start<item.end&&end>item.start))continue;
    clean.push({start,end,original,replacement,reason,approved:true});
  }
  return clean.sort((a,b)=>a.start-b.start);
}

export function confirmCorrection(text, records, proposal) {
  const original=text.slice(proposal.start,proposal.end),replacement=String(proposal.replacement||'').trim(),reason=String(proposal.reason||'').trim();
  if(proposal.original!==undefined&&proposal.original!==original)throw new Error('原文已发生变化，请重新选字。');
  if(replacement===original)throw new Error('原字和正确字相同，不会划掉它。');
  if(!reason)throw new Error('请填写修改原因，说明为什么要改这个字。');
  const before=Array.from(original),after=Array.from(replacement);
  if(before.length!==after.length)throw new Error('增加或删除文字请直接编辑原文；划改只标记真正写错的字，保留其中没错的字。');
  if(!before.length||before.length>12||reason.length>160||/[\r\n\t]/.test(original+replacement))throw new Error('请选择连续的 1～12 个字，并填写正确写法和原因（160 字以内）。');
  const changes=[];let offset=proposal.start;
  for(let i=0;i<before.length;){
    if(before[i]===after[i]){offset+=before[i].length;i++;continue;}
    const start=offset;let old='',correct='';
    while(i<before.length&&before[i]!==after[i]){old+=before[i];correct+=after[i];offset+=before[i].length;i++;}
    changes.push({start,end:offset,original:old,replacement:correct,reason,approved:true});
  }
  const remaining=records.filter(item=>item.end<=proposal.start||item.start>=proposal.end);
  if(remaining.length+changes.length>500)throw new Error('每篇最多保存 500 处划改，请拆分文稿后继续。');
  return approvedCorrections(text,[...remaining,...changes]);
}

export function withCorrections(edits, records) {
  const next={...edits};if(records.length)next.corrections=records;else delete next.corrections;return next;
}

export function findCommonTypos(text, records=[]) {
  const proposals=[];
  for(const [original,replacement,reason] of KNOWN_TYPOS){let from=0,index;while((index=text.indexOf(original,from))>=0){
    const end=index+original.length;
    if(!records.some(item=>index<item.end&&end>item.start))proposals.push({start:index,end,original,replacement,reason,context:text.slice(Math.max(0,index-14),Math.min(text.length,end+14))});
    from=end;if(proposals.length>=200)return proposals.sort((a,b)=>a.start-b.start);
  }}
  return proposals.sort((a,b)=>a.start-b.start);
}

// Only approved, source-matching ranges may create crossed-out glyphs.
export function correctionUnits(text,units,records=[]) {
  const valid=approvedCorrections(text,records),result=[];let at=0;
  for(let i=0;i<units.length;){
    const unit=units[i];while(valid[at]&&valid[at].end<=unit.start)at++;
    const record=valid[at];
    if(!record||record.start!==unit.start){result.push(unit);i++;continue;}
    const group=[];
    while(i<units.length&&units[i].start<record.end){group.push({...units[i],struck:true,correctionId:record.start});i++;}
    for(const ch of record.replacement)group.push({ch,start:record.start,end:record.end,replacement:true,correctionId:record.start});
    group[0].groupStart=true;group[0].groupChars=group.map(g=>g.ch);result.push(...group);at++;
  }
  return result;
}
