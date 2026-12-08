(() => {
  const pairs={BTCUSDT:{decimals:1},ETHUSDT:{decimals:2},SOLUSDT:{decimals:3}};
  let pair='BTCUSDT',anchor=null,mark=null,markPrice=null,lastTrade=null,spacing=.008,active=false,hasStarted=false,sequence=0;
  let longs=[],shorts=[],closedPositions=[],events=[],lastDecision=null,socket=null,reconnectTimer=null,pingTimer=null,restTimer=null,staleTimer=null,reconnectDelay=1000,lastMarketAt=0,restInFlight=false;
  let armedLongLevels=[],armedShortLevels=[],backgroundPaperState=null,backgroundBusy=false,backgroundPollTimer=null,backgroundNotice=null,backgroundTokenValue='';
  const WS_URL='wss://fapi.bitunix.com/public/';
  const BACKGROUND_TOKEN_KEY='ccap.cloud.pushToken.v1';
  const BACKGROUND_DEFAULT_URL='https://ccap-market-engine.mohammadamin2407.workers.dev';
  const $=id=>document.getElementById(id);
  const nf=n=>n===null||n===undefined||!Number.isFinite(Number(n))?'—':Number(n).toLocaleString('en-US',{minimumFractionDigits:pairs[pair].decimals,maximumFractionDigits:pairs[pair].decimals});
  const fa=n=>Number(n).toLocaleString('fa-IR');
  const pnlText=n=>`${n>0?'+':n<0?'−':''}${Math.abs(n).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})}`;
  const pnlClass=n=>n<0?'pnl-negative':'pnl-positive';
  const positionPnl=(position,price)=>(position.direction==='LONG'?price-position.entry:position.entry-price)*position.quantity;
  const step=()=>anchor===null?0:anchor*spacing;
  const priceAt=index=>anchor===null?null:anchor*(1+spacing*index);
  const size=()=>Math.max(0,Number($('orderSize').value)||0);
  const cap=()=>Math.max(0,Number($('maxExposure').value)||0);
  const intentLabel={OPEN_LONG:'OPEN_LONG · ورود لانگ',OPEN_SHORT:'OPEN_SHORT · ورود شورت',CLOSE_LONG:'CLOSE_LONG · بستن لانگ',CLOSE_SHORT:'CLOSE_SHORT · بستن شورت',WAIT:'WAIT · انتظار سطح'};
  const intentClass=intent=>intent==='OPEN_LONG'?'open-long':intent==='OPEN_SHORT'?'open-short':'close';

  function showToast(message){const el=$('toast');el.textContent=message;el.classList.add('show');clearTimeout(showToast.timer);showToast.timer=setTimeout(()=>el.classList.remove('show'),2800)}
  function setFeed(state,label){$('feedBadge').className=`badge ${state}`;$('feedBadge').innerHTML=`<i class="dot"></i>${label}`}
  function activeAt(list,index){return list.some(p=>p.index===index)}
  function targetCount(list,index){return list.filter(p=>p.targetIndex===index).length}
  function actionMarkup(intent,count){return count?`<span class="intent ${intentClass(intent)}">${intentLabel[intent]} ×${count}</span>`:''}

  function renderLadder(){
    const root=$('ladder');
    if(anchor===null||mark===null){root.innerHTML='<div class="empty">در انتظار اولین قیمت Bitunix…</div>';return}
    const rows=[];
    for(let i=5;i>=1;i--){
      const idx=i,price=priceAt(i),entry=activeAt(shorts,idx),closeN=targetCount(shorts,idx);
      const shortState=entry?'<span class="intent open-short">SHORT · باز</span>':armedShortLevels.includes(i)?'<span class="intent armed">تارگت مسلح</span>':`<span class="muted-intent">${$('shortEnabled').checked?'تارگت خاموش':'شورت خاموش'}</span>`;
      rows.push(`<div class="level ${Math.abs(mark-price)<step()*.05?'current':''}"><div class="price">${nf(price)}<small>سطح +${i}</small></div><div class="level-actions">${shortState}</div><div class="level-actions">${actionMarkup('CLOSE_SHORT',closeN)}${closeN?'':`<span class="muted-intent">${$('shortEnabled').checked?'خروج شورت با پوزیشن باز':'—'}</span>`}</div></div>`);
    }
    const centerLong=targetCount(longs,0),centerShort=targetCount(shorts,0);
    rows.push(`<div class="current-line"><div><strong>قیمت مبنا</strong></div><b>${nf(anchor)}</b><div class="level-actions"><span class="intent ${Math.abs(mark-anchor)<step()*.05?'hit':''}">آخرین ${nf(mark)}</span>${actionMarkup('CLOSE_LONG',centerLong)}${actionMarkup('CLOSE_SHORT',centerShort)}</div></div>`);
    for(let i=1;i<=5;i++){
      const idx=-i,price=priceAt(idx),entry=activeAt(longs,idx),closeN=targetCount(longs,idx);
      const longState=entry?'<span class="intent open-long">LONG · باز</span>':armedLongLevels.includes(i)?'<span class="intent armed">تارگت مسلح</span>':`<span class="muted-intent">${$('longEnabled').checked?'تارگت خاموش':'لانگ خاموش'}</span>`;
      rows.push(`<div class="level ${Math.abs(mark-price)<step()*.05?'current':''}"><div class="price">${nf(price)}<small>سطح −${i}</small></div><div class="level-actions">${longState}</div><div class="level-actions">${actionMarkup('CLOSE_LONG',closeN)}${closeN?'':`<span class="muted-intent">${$('longEnabled').checked?'خروج لانگ با پوزیشن باز':'—'}</span>`}</div></div>`);
    }
    root.innerHTML=rows.join('');
  }

  function renderPositions(){
    const stale=mark===null||Date.now()-lastMarketAt>30000;
    const rows=list=>list.length?list.slice().sort((a,b)=>a.index-b.index).map(p=>{const floating=mark===null?0:positionPnl(p,mark);return `<div class="position-line"><span>${p.id} · ورود ${nf(p.entry)}</span><b>هدف ${nf(priceAt(p.targetIndex))}</b><small class="pnl ${pnlClass(floating)}">شناور ${pnlText(floating)} USDT</small><button class="close-position-btn" type="button" data-close-position="${p.id}" ${stale?'disabled':''}>بستن با قیمت زنده</button></div>`}).join(''):'<div class="empty">هنوز پوزیشنی باز نشده است.</div>';
    $('longPositions').innerHTML=rows(longs);$('shortPositions').innerHTML=rows(shorts);
    $('longCount').textContent=fa(longs.length);$('shortCount').textContent=fa(shorts.length);
    $('positionStat').textContent=fa(longs.length+shorts.length);$('positionSplit').textContent=`LONG ${fa(longs.length)} · SHORT ${fa(shorts.length)}`;
  }

  function renderPnl(){
    const realizedLong=closedPositions.filter(p=>p.direction==='LONG').reduce((sum,p)=>sum+p.pnl,0);
    const realizedShort=closedPositions.filter(p=>p.direction==='SHORT').reduce((sum,p)=>sum+p.pnl,0);
    const realized=realizedLong+realizedShort;
    const floatingLong=mark===null?0:longs.reduce((sum,p)=>sum+positionPnl(p,mark),0);
    const floatingShort=mark===null?0:shorts.reduce((sum,p)=>sum+positionPnl(p,mark),0);
    const floating=floatingLong+floatingShort,total=realized+floating;
    const values={pnlTotal:total,pnlRealized:realized,pnlLong:realizedLong,pnlShort:realizedShort,pnlFloating:floating};
    for(const [id,value] of Object.entries(values)){$(id).textContent=`${pnlText(value)} USDT`;$(id).classList.remove('pnl-positive','pnl-negative');$(id).classList.add(pnlClass(value))}
    $('closedCount').textContent=`${fa(closedPositions.length)} بسته‌شده`;
    $('closedRows').innerHTML=closedPositions.length?closedPositions.slice(0,20).map(p=>`<tr><td class="ltr">${p.id}</td><td class="${p.direction==='LONG'?'teal':'coral'}">${p.direction}</td><td class="ltr">${nf(p.entry)}</td><td class="ltr">${nf(p.exitPrice)}</td><td class="ltr">${p.notional.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})} USDT</td><td class="ltr ${pnlClass(p.pnl)}">${pnlText(p.pnl)} USDT</td><td>${p.exitReason}</td><td>${p.closedAt}</td></tr>`).join(''):'<tr><td class="pnl-empty" colspan="8">هنوز پوزیشنی بسته نشده است.</td></tr>';
  }

  function renderEvents(){
    $('eventCount').textContent=`${fa(events.length)} رویداد`;
    $('eventList').innerHTML=events.length?events.slice(0,8).map(e=>`<div class="event"><span class="intent ${intentClass(e.intent)}">${e.intent}</span><span>${e.positionId} · ${nf(e.price)} · ${e.note}</span><time>${e.time}</time></div>`).join(''):'<div class="empty">با شروع دموی کاغذی، عبور قیمت زنده از سطح‌ها اینجا ثبت می‌شود.</div>';
  }

  function renderDecision(){
    if(!lastDecision){
      $('decisionTitle').textContent=active?'پایش قیمت زنده · انتظار برای سطح':'در انتظار شروع دموی کاغذی';
      $('decisionReason').textContent=active?'عامل، تیک‌های آخرین قیمت Bitunix را با نردبان ثابت مقایسه می‌کند؛ ثبت‌ها فقط محلی‌اند.':'پس از شروع، مبنا روی قیمت فعلی ثابت می‌شود و عبور قیمت از سطح‌ها در شبیه‌ساز محلی بررسی خواهد شد.';
      $('decisionIntent').textContent='—';$('decisionPosition').textContent='—';return;
    }
    $('decisionTitle').textContent=intentLabel[lastDecision.intent]||lastDecision.intent;
    $('decisionReason').textContent=lastDecision.reason;$('decisionIntent').textContent=lastDecision.intent;$('decisionPosition').textContent=lastDecision.positionId;
  }

  function backgroundToken(){return backgroundTokenValue}
  function backgroundBase(){
    const raw=String($('backgroundWorkerUrl').value||BACKGROUND_DEFAULT_URL).trim(),url=new URL(raw);
    if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash)throw new Error('نشانی Worker باید یک آدرس HTTPS معتبر باشد.');
    return url.origin;
  }
  function backgroundOriginAllowed(){return ['https://mohammadamin2407-wq.github.io','http://localhost:5173','http://127.0.0.1:5173'].includes(location.origin)}
  async function backgroundRequest(path,body=null){
    if(location.protocol!=='https:'&&!['http://localhost:5173','http://127.0.0.1:5173'].includes(location.origin))throw new Error('اجرای پس‌زمینه از file:// ممکن نیست؛ سایت رسمی HTTPS را باز کن.');
    if(!backgroundOriginAllowed())throw new Error('این دامنه در CORS Worker مجاز نیست؛ نسخه‌ی رسمی HTTPS را باز کن.');
    const token=backgroundToken();if(!token)throw new Error('کلید Cloud Engine در این مرورگر ذخیره نشده است؛ صفحه را از همان مرورگری باز کن که Cloud Engine قبلاً به آن متصل شده.');
    let response;
    try{response=await fetch(backgroundBase()+path,{method:body===null?'GET':'POST',headers:{'Authorization':'Bearer '+token,'Accept':'application/json',...(body===null?{}:{'Content-Type':'application/json'})},...(body===null?{}:{body:JSON.stringify(body)}),cache:'no-store'})}
    catch(error){throw new Error('اتصال به Worker برقرار نشد؛ آدرس و انتشار Worker را بررسی کن.')}
    const payload=await response.json().catch(()=>({ok:false,error:'پاسخ Worker قابل‌خواندن نیست.'}));
    if(!response.ok||payload.ok===false)throw new Error(payload.error||`خطای Worker (${response.status})`);
    return payload;
  }
  function backgroundMessage(message,state=''){$('backgroundMessage').textContent=message;$('backgroundMessage').className=`background-message ${state}`}
  function renderBackgroundPaper(){
    const state=backgroundPaperState,summary=state?._summary||{};
    const status=$('backgroundStatus');
    if(!state?.initialized){status.className='badge';status.textContent='آماده · بدون نشست';$('backgroundOpenCount').textContent='۰'}
    else{
      status.className=`badge ${state.active?'live':'demo'}`;status.textContent=state.active?'فعال روی سرور':'متوقف روی سرور';
      const longs=(state.openPositions||[]).filter(position=>position.direction==='LONG').length,shorts=(state.openPositions||[]).filter(position=>position.direction==='SHORT').length;
      $('backgroundOpenCount').textContent=`${fa(longs+shorts)} · LONG ${fa(longs)} / SHORT ${fa(shorts)}`;
    }
    const values={backgroundRealized:Number(summary.realizedPnl||0),backgroundFloating:Number(summary.floatingPnl||0),backgroundTotal:Number(summary.totalPnl||0)};
    for(const [id,value] of Object.entries(values)){$(id).textContent=`${pnlText(value)} USDT`;$(id).classList.remove('pnl-positive','pnl-negative');$(id).classList.add(pnlClass(value))}
    $('backgroundRunBtn').textContent=state?.active?'⏸ توقف اجرای پس‌زمینه':state?.initialized?'▶ ادامه‌ی اجرای پس‌زمینه':'▶ شروع اجرای پس‌زمینه';
    $('backgroundResetBtn').disabled=!state?.initialized||state.active||backgroundBusy;
    $('backgroundRunBtn').disabled=backgroundBusy;$('backgroundRefreshBtn').disabled=backgroundBusy;
    if(state?.initialized){
      const targets=`لانگ ${state.longLevels?.join('، ')||'—'} · شورت ${state.shortLevels?.join('، ')||'—'}`;
      const checked=state.lastTickAt?new Date(state.lastTickAt).toLocaleString('fa-IR',{dateStyle:'short',timeStyle:'short'}):'—';
      const stateText=`${state.symbol} · مبنا ${nf(state.anchorPrice)} · ${targets} · آخرین کندل بررسی‌شده: ${checked}${state.active?' · هر دقیقه':''}`;
      backgroundMessage(state.lastError||backgroundNotice?.message||stateText,state.lastError?'error':backgroundNotice?.state||(state.active?'ok':''));
    }else if(backgroundNotice)backgroundMessage(backgroundNotice.message,backgroundNotice.state);
    else if(!backgroundToken())backgroundMessage('کلید دسترسی Cloud Engine در این مرورگر موجود نیست؛ اتصال باید از همان مرورگری انجام شود که قبلاً برای Cloud Engine تنظیم شده است.');
  }
  async function syncBackgroundPaper(showErrors=true){
    if(!backgroundToken()){
      if(!backgroundPaperState?.initialized)backgroundMessage('کلید دسترسی Cloud Engine در این مرورگر موجود نیست؛ صفحه را از همان مرورگری باز کن که قبلاً به Cloud Engine متصل شده است.');
      return;
    }
    try{const response=await backgroundRequest('/api/grid/paper/status');backgroundPaperState={...response.state,_summary:response.summary};backgroundNotice=null;renderBackgroundPaper()}
    catch(error){if(showErrors){backgroundNotice={message:error.message,state:'error'};renderBackgroundPaper()}}
  }
  async function toggleBackgroundPaper(){
    if(backgroundBusy)return;
    backgroundBusy=true;renderBackgroundPaper();
    try{
      let response;
      if(backgroundPaperState?.active)response=await backgroundRequest('/api/grid/paper/stop',{});
      else if(backgroundPaperState?.initialized)response=await backgroundRequest('/api/grid/paper/resume',{});
      else{
        const longLevels=$('longEnabled').checked?armedLongLevels:[],shortLevels=$('shortEnabled').checked?armedShortLevels:[];
        if(!longLevels.length&&!shortLevels.length)throw new Error('ابتدا حداقل یک تارگت لانگ یا شورت را مسلح کن.');
        response=await backgroundRequest('/api/grid/paper/start',{symbol:pair,spacing,orderSize:size(),maxExposure:cap(),longLevels,shortLevels});
      }
      backgroundPaperState={...response.state,_summary:response.summary};
      backgroundNotice={message:response.state.active?'گرید روی Worker فعال است؛ با بسته‌شدن سایت هم در سرور پایش می‌شود.':'اجرای پس‌زمینه متوقف شد؛ وضعیت و PnL روی سرور نگه داشته شد.',state:response.state.active?'ok':''};
      renderBackgroundPaper();showToast(response.state.active?'اجرای کاغذی پس‌زمینه فعال شد.':'اجرای پس‌زمینه متوقف شد.');
    }catch(error){backgroundNotice={message:error.message,state:'error'};showToast(error.message)}
    finally{backgroundBusy=false;renderBackgroundPaper()}
  }
  async function resetBackgroundPaper(){
    if(backgroundBusy||!backgroundPaperState?.initialized)return;
    if(!window.confirm('نشست سرور، تارگت‌ها، پوزیشن‌ها و تاریخچه‌ی سود و زیان پاک شود؟'))return;
    backgroundBusy=true;renderBackgroundPaper();
    try{const response=await backgroundRequest('/api/grid/paper/reset',{confirm:'RESET_PAPER_GRID'});backgroundPaperState={...response.state,_summary:response.summary};backgroundNotice={message:'نشست پس‌زمینه بازنشانی شد.',state:'ok'};renderBackgroundPaper()}
    catch(error){backgroundNotice={message:error.message,state:'error'}}
    finally{backgroundBusy=false;renderBackgroundPaper()}
  }

  function render(){
    $('priceStat').textContent=nf(mark);$('markPriceStat').textContent=nf(markPrice);
    $('priceUpdatedAt').textContent=lastMarketAt?new Date(lastMarketAt).toLocaleTimeString('fa-IR',{hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}):'در انتظار';
    $('stepLabel').textContent=`${(spacing*100).toLocaleString('fa-IR',{maximumFractionDigits:2})}٪`;$('exposureStat').textContent=fa(cap());
    $('stateDot').classList.toggle('on',active);$('agentStatus').textContent=active?'دموی کاغذی فعال':'متوقف';
    const manualReady=mark!==null&&Date.now()-lastMarketAt<=30000,armedCount=($('longEnabled').checked?armedLongLevels.length:0)+($('shortEnabled').checked?armedShortLevels.length:0);
    $('startBtn').textContent=active?'Ⅱ توقف دموی کاغذی':'▶ شروع دموی کاغذی';$('startBtn').disabled=active?false:!manualReady||size()<=0||armedCount===0;
    const manualLevel=Number($('manualLevel').value)||1;
    $('manualPriceHint').textContent=anchor===null?'پس از دریافت قیمت زنده نمایش داده می‌شود.':`تارگت لانگ ${nf(priceAt(-manualLevel))} · تارگت شورت ${nf(priceAt(manualLevel))}`;
    $('manualLongBtn').disabled=!$('longEnabled').checked;$('manualFiveLongBtn').disabled=!$('longEnabled').checked;
    $('manualShortBtn').disabled=!$('shortEnabled').checked;$('manualFiveShortBtn').disabled=!$('shortEnabled').checked;
    renderLadder();renderPositions();renderPnl();renderEvents();renderDecision();renderBackgroundPaper();
  }

  function log(intent,positionId,price,note){
    const time=new Date().toLocaleTimeString('fa-IR',{hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false});
    events.unshift({intent,positionId,price,note,time});
    lastDecision={intent,positionId,reason:`${note} این ثبت فقط در دموی محلی انجام شد؛ سفارشی به Bitunix نرفت.`};
  }

  function closeAt(list,index,intent){
    let hit=false;const kept=[];
    for(const position of list){
      if(position.targetIndex===index){settlePosition(position,position.direction,priceAt(index),'بستن خودکار در هدف گرید',intent);hit=true}
      else kept.push(position);
    }
    return {list:kept,hit};
  }

  function settlePosition(position,direction,exitPrice,exitReason,intent=`CLOSE_${direction}`){
    const pnl=positionPnl(position,exitPrice),closedAt=new Date().toLocaleTimeString('fa-IR',{hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false});
    closedPositions.unshift({...position,direction,exitPrice,pnl,exitReason,closedAt});
    log(intent,position.id,exitPrice,`${exitReason} · سود/زیان تحقق‌یافته ${pnlText(pnl)} USDT.`);
    return pnl;
  }

  function closeManualPosition(positionId){
    if(mark===null||Date.now()-lastMarketAt>30000){showToast('برای بستن دستی، قیمت زنده و تازه لازم است.');return}
    const long=longs.find(p=>p.id===positionId),short=shorts.find(p=>p.id===positionId),position=long||short;
    if(!position)return;
    if(long)longs=longs.filter(p=>p.id!==positionId);else shorts=shorts.filter(p=>p.id!==positionId);
    const direction=long?'LONG':'SHORT',pnl=settlePosition(position,direction,mark,'بستن دستی با آخرین قیمت زنده');
    render();showToast(`پوزیشن ${direction} بسته شد · ${pnlText(pnl)} USDT`);
  }

  function openAt(direction,index){
    const isLong=direction==='LONG',list=isLong?longs:shorts;
    const enabled=$(isLong?'longEnabled':'shortEnabled').checked,intent=isLong?'OPEN_LONG':'OPEN_SHORT';
    const armed=isLong?armedLongLevels:armedShortLevels;
    if(!enabled||!armed.includes(Math.abs(index))||activeAt(list,index))return false;
    const usedExposure=[...longs,...shorts].reduce((sum,position)=>sum+position.notional,0);
    if(usedExposure+size()>cap()||list.length>=5){lastDecision={intent:'WAIT',positionId:'—',reason:`ورود ${direction} رد شد: سقف تعداد یا سقف اسمی دموی محلی پر است.`};return true}
    const id=`${isLong?'L':'S'}-${++sequence}`,entry=priceAt(index),targetIndex=isLong?index+1:index-1,notional=size(),quantity=notional/entry;
    list.push({id,direction:isLong?'LONG':'SHORT',index,entry,targetIndex,notional,quantity});
    if(isLong)longs=list;else shorts=list;
    log(intent,id,entry,`تارگت ${isLong?'خرید لانگ':'فروش شورت'} در پله‌ی ${fa(Math.abs(index))} لمس شد؛ ورود فقط در مدل کاغذی فرض شد.`);
    return true;
  }

  async function armManual(direction,allFive=false){
    const isLong=direction==='LONG',enabled=$(isLong?'longEnabled':'shortEnabled').checked;
    if(!enabled){showToast(`ورودی‌های ${isLong?'لانگ':'شورت'} خاموش‌اند.`);return}
    const levels=allFive?[1,2,3,4,5]:[Number($('manualLevel').value)||1];
    const armed=isLong?armedLongLevels:armedShortLevels;
    const next=[...new Set([...armed,...levels])].sort((a,b)=>a-b);
    if(isLong)armedLongLevels=next;else armedShortLevels=next;
    if(backgroundPaperState?.initialized&&backgroundPaperState.symbol===pair&&Number(backgroundPaperState.spacing)===spacing){
      try{await backgroundRequest('/api/grid/paper/arm',{direction,levels})}
      catch(error){showToast(`در اجرای محلی مسلح شد؛ پس‌زمینه همگام نشد: ${error.message}`)}
      await syncBackgroundPaper(false);
    }else if(backgroundPaperState?.initialized){
      showToast('تارگت محلی مسلح شد؛ نماد یا فاصله‌ی گرید با نشست پس‌زمینه یکی نیست، پس آنجا تغییر نکرد.');
    }
    render();
    showToast(`${fa(levels.length)} تارگت ${isLong?'لانگ پایین':'شورت بالا'} مسلح شد؛ ورود بعد از لمس قیمت انجام می‌شود.`);
  }

  function processCrossings(oldPrice,newPrice){
    if(anchor===null||step()<=0||oldPrice===newPrice)return;
    lastDecision=null;let hits=0;const indices=[];
    for(let index=-5;index<=5;index++){
      const level=priceAt(index);
      if(oldPrice<newPrice?oldPrice<level&&newPrice>=level:oldPrice>level&&newPrice<=level)indices.push(index);
    }
    if(newPrice<oldPrice)indices.reverse();
    for(const index of indices){
      if(newPrice>oldPrice){const closed=closeAt(longs,index,'CLOSE_LONG');longs=closed.list;if(closed.hit)hits++;if(index>0&&openAt('SHORT',index))hits++}
      else{const closed=closeAt(shorts,index,'CLOSE_SHORT');shorts=closed.list;if(closed.hit)hits++;if(index<0&&openAt('LONG',index))hits++}
    }
    if(!hits&&!lastDecision)lastDecision={intent:'WAIT',positionId:'—',reason:'قیمت تغییر کرد اما هیچ سطح ورودی یا هدف خروجی لمس نشد.'};
    render();
  }

  function applyMarketData(last,markValue,source){
    const parsedLast=Number(last),parsedMark=Number(markValue);
    if(Number.isFinite(parsedLast)&&parsedLast>0)lastTrade=parsedLast;
    if(Number.isFinite(parsedMark)&&parsedMark>0)markPrice=parsedMark;
    const next=lastTrade||markPrice;if(!Number.isFinite(next)||next<=0)return;
    const previous=mark;lastMarketAt=Date.now();if(!hasStarted)anchor=next;mark=next;
    if(active&&previous!==null)processCrossings(previous,next);
    setFeed('live',source==='REST'?'Bitunix زنده · REST':'Bitunix زنده · WS');
    if(!active||previous===null)render();
  }

  function decodeTickerMessage(message){
    let payload;try{payload=typeof message==='string'?JSON.parse(message):message}catch{return}
    const data=Array.isArray(payload?.data)?payload.data[0]:payload?.data;
    if(payload?.ch==='price')applyMarketData(null,data?.mp,'WS');
    else if(payload?.ch==='ticker')applyMarketData(data?.la??data?.lastPrice,data?.mp??data?.markPrice,'WS');
  }

  async function fetchSnapshot(requestedPair=pair){
    if(restInFlight)return;restInFlight=true;
    try{
      const response=await fetch(`https://fapi.bitunix.com/api/v1/futures/market/tickers?symbols=${encodeURIComponent(requestedPair)}`,{cache:'no-store'});
      if(!response.ok)throw new Error(`Bitunix ${response.status}`);
      const payload=await response.json();
      if(Number(payload?.code)!==0||!Array.isArray(payload?.data))throw new Error(payload?.msg||'پاسخ بازار نامعتبر');
      if(requestedPair!==pair)return;
      const ticker=payload.data.find(row=>row.symbol===pair)||payload.data[0];
      if(ticker)applyMarketData(ticker.lastPrice??ticker.last,ticker.markPrice,'REST');
    }catch{if(mark===null)setFeed('reconnecting','اتصال به Bitunix برقرار نشد؛ تلاش مجدد')}
    finally{restInFlight=false}
  }

  function scheduleReconnect(){
    if(reconnectTimer||!navigator.onLine)return;
    setFeed('reconnecting','اتصال قطع شد · تلاش مجدد');
    reconnectTimer=setTimeout(()=>{reconnectTimer=null;connectRealtime()},reconnectDelay);
    reconnectDelay=Math.min(30000,reconnectDelay*2);
  }

  function connectRealtime(){
    if(socket)return;
    if(!navigator.onLine){setFeed('stale','اینترنت قطع است · آخرین قیمت ممکن است کهنه باشد');return}
    clearTimeout(reconnectTimer);reconnectTimer=null;setFeed('reconnecting','در حال اتصال به Bitunix');
    let current;try{current=new WebSocket(WS_URL)}catch{scheduleReconnect();return}
    socket=current;
    current.onopen=()=>{
      if(socket!==current)return;reconnectDelay=1000;
      current.send(JSON.stringify({op:'subscribe',args:[{symbol:pair,ch:'price'},{symbol:pair,ch:'ticker'}]}));
      clearInterval(pingTimer);pingTimer=setInterval(()=>{if(current.readyState===WebSocket.OPEN)current.send(JSON.stringify({op:'ping',ping:Math.floor(Date.now()/1000)}))},25000);
    };
    current.onmessage=event=>{if(socket===current)decodeTickerMessage(event.data)};
    current.onerror=()=>current.close();
    current.onclose=()=>{if(socket!==current)return;socket=null;clearInterval(pingTimer);scheduleReconnect()};
  }

  function stopSocket(){
    clearTimeout(reconnectTimer);reconnectTimer=null;clearInterval(pingTimer);
    if(socket){const old=socket;socket=null;old.onclose=null;old.onerror=null;old.close()}
  }

  function clearDemo(nextPair=pair,nextSpacing=spacing,clearPrice=false){
    pair=nextPair;spacing=nextSpacing;active=false;hasStarted=false;sequence=0;longs=[];shorts=[];closedPositions=[];events=[];armedLongLevels=[];armedShortLevels=[];lastDecision=null;
    if(clearPrice){anchor=null;mark=null;markPrice=null;lastTrade=null;lastMarketAt=0}else anchor=mark;
    render();
  }

  $('pairSelect').addEventListener('change',event=>{stopSocket();clearDemo(event.target.value,spacing,true);fetchSnapshot();connectRealtime()});
  $('spacingSelect').addEventListener('change',event=>{clearDemo(pair,Number(event.target.value));showToast('گرید با قیمت زنده‌ی فعلی بازتنظیم شد.')});
  $('orderSize').addEventListener('input',render);$('maxExposure').addEventListener('input',render);
  $('manualLevel').addEventListener('change',render);
  $('longEnabled').addEventListener('change',render);$('shortEnabled').addEventListener('change',render);
  $('accountMode').addEventListener('change',event=>{if(event.target.value==='oneway'){active=false;$('longEnabled').checked=false;$('shortEnabled').checked=false;showToast('دموی دوطرفه متوقف شد؛ One-Way دو سمت مستقل را نگه نمی‌دارد.')}else showToast('این انتخاب فقط برای نمایش دمو است؛ وضعیت حساب Bitunix بررسی نشده.');render()});
  $('startBtn').addEventListener('click',()=>{
    if(mark===null||Date.now()-lastMarketAt>30000){showToast('برای شروع یا ادامه، ابتدا قیمت زنده و تازه‌ی Bitunix لازم است.');return}
    if(!active&&!$('longEnabled').checked&&!$('shortEnabled').checked){showToast('حداقل ورودی لانگ یا شورت را فعال کن.');return}
    if(!active&&!($('longEnabled').checked&&armedLongLevels.length)&&!($('shortEnabled').checked&&armedShortLevels.length)){showToast('ابتدا تارگت فعال لانگ یا شورت را در بخش ورود دستی مسلح کن.');return}
    if(!active&&size()<=0){showToast('اندازه‌ی هر ورود باید بیشتر از صفر باشد.');return}
    if(!active&&!hasStarted){anchor=mark;hasStarted=true}
    active=!active;lastDecision=null;render();
    showToast(active?'دموی کاغذی شروع شد؛ تارگت‌ها پس از عبور قیمت فعال می‌شوند و سفارش واقعی ارسال نمی‌شود.':'دموی کاغذی محلی متوقف شد.');
  });
  $('manualLongBtn').addEventListener('click',()=>armManual('LONG'));
  $('manualShortBtn').addEventListener('click',()=>armManual('SHORT'));
  $('manualFiveLongBtn').addEventListener('click',()=>armManual('LONG',true));
  $('manualFiveShortBtn').addEventListener('click',()=>armManual('SHORT',true));
  $('backgroundRunBtn').addEventListener('click',toggleBackgroundPaper);
  $('backgroundRefreshBtn').addEventListener('click',()=>syncBackgroundPaper(true));
  $('backgroundResetBtn').addEventListener('click',resetBackgroundPaper);
  const closePositionHandler=event=>{const button=event.target.closest('[data-close-position]');if(button)closeManualPosition(button.dataset.closePosition)};
  $('longPositions').addEventListener('click',closePositionHandler);$('shortPositions').addEventListener('click',closePositionHandler);
  $('resetBtn').addEventListener('click',()=>{clearDemo(pair,spacing);showToast('گرید و دفتر دموی محلی بازنشانی شد.')});
  window.addEventListener('online',connectRealtime);
  window.addEventListener('offline',()=>setFeed('stale','اینترنت قطع است · آخرین قیمت ممکن است کهنه باشد'));
  staleTimer=setInterval(()=>{if(lastMarketAt&&Date.now()-lastMarketAt>30000){setFeed('stale','قیمت کهنه · تلاش برای اتصال مجدد');if(active){active=false;lastDecision={intent:'WAIT',positionId:'—',reason:'دموی کاغذی به‌علت قطع تازگی فید متوقف شد؛ پس از برگشت قیمت زنده آن را دوباره شروع کن.'}}render();if(socket)socket.close();else scheduleReconnect()}},5000);
  restTimer=setInterval(()=>{if(!socket||socket.readyState!==WebSocket.OPEN||Date.now()-lastMarketAt>8000)fetchSnapshot()},5000);
  window.addEventListener('beforeunload',()=>{stopSocket();clearInterval(restTimer);clearInterval(staleTimer);clearInterval(backgroundPollTimer)});
  try{backgroundTokenValue=localStorage.getItem(BACKGROUND_TOKEN_KEY)||''}catch{}
  render();fetchSnapshot();connectRealtime();syncBackgroundPaper(false);
  backgroundPollTimer=setInterval(()=>syncBackgroundPaper(false),30000);
})();
