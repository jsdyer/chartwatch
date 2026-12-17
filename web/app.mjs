import {archiveFor, formats, shelfFile, shelfURL} from './borrowed.mjs';
import {checkedRPM, singles, rpmURL} from './rpm.mjs';
import {charts, markets, saved, apple, source, options, gateway, state, query, selectWeek, positions, searchWeeks,
  movement, historyFor, change, validList, musicArchive, periods, editions, availablePeriods,
  periodLabel, identity, otherPeriods, creditRank} from './model.mjs';
import {connections} from './connections.mjs';

const $ = id=>document.getElementById(id);
function el(tag,text,cls) {
  const node=document.createElement(tag);
  if(text!==undefined) node.textContent=text;
  if(cls) node.className=cls;
  return node;
}
function link(text,url) {
  const a=el('a',text);
  if(/^https:\/\//.test(url)) a.href=url;
  a.referrerPolicy='no-referrer';
  return a;
}
const fmtTime = iso => new Date(iso).toLocaleString('en-US',{
  month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit',timeZone:'UTC',
})+' UTC';
const sections=new Map();
for(const [key,[family]] of Object.entries(charts)) {
  if(sections.has(family)) continue;
  const a=el('a',family);
  a.href=query(state('?chart='+key));
  a.addEventListener('click',e=>{
    if(e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    go(state(a.search));
  });
  $('sections').append(a);
  sections.set(family,a);
}
const archive=new Map();
let borrowedShelf;
const small=matchMedia('(max-width: 760px)');
let view, weeks, index, rows, previous, other, job, hits;
const panel=el('section',undefined,'card');
panel.id='detail';
panel.setAttribute('aria-label','Selected entry');
const current = () => weeks?.[index];
const unit = () => periods[view.period].toLowerCase();
const label = edition => periodLabel(edition,view.period);
function go(next) {
  history.pushState(null,'',query(next));
  load();
}
function openWeek(i) {
  if(weeks?.[i]) go({...view, week:weeks[i].start,rank:1,book:''});
}
$('format').onchange=()=>go({...view,format:$('format').value,book:'',rank:1});
$('type').onchange=()=>go({...view,chart:$('type').value,rank:1,country:markets[view.country]?view.country:'ca'});
$('country').onchange=()=>go({...view,country:$('country').value,compare:view.compare===$('country').value?view.country:view.compare});
$('compare').onchange=()=>go({...view,compare:$('compare').value});
$('period').onchange=()=>go({...view,period:$('period').value,week:'',rank:1});
$('week').onchange=()=>openWeek(+$('week').value);
$('older').onclick=()=>openWeek(index-1);
$('newer').onclick=()=>openWeek(index+1);
$('latest').onclick=()=>openWeek(weeks.length-1);
function showRank(rank) {
  const button=$('rows').children[rank-1].firstElementChild;
  button.focus({preventScroll:true});
  button.scrollIntoView({block:small.matches?'start':'center'});
}
$('jump').onsubmit=e=>{
  e.preventDefault();
  const rank=$('rankInput').valueAsNumber;
  if(!Number.isInteger(rank) || !rows[rank-1]) return;
  $('filter').value='';
  $('searchResults').hidden=true;
  filter();
  select(rank);
  showRank(rank);
};
$('back').onclick=()=>{
  $('filter').focus({preventScroll:true});
  $('sections').scrollIntoView();
};
$('filter').oninput=()=>{ $('searchResults').hidden=true; filter(); };
$('scope').onclick=()=>{
  if(!$('searchResults').hidden) { $('searchResults').hidden=true; filter(); return; }
  hits=searchWeeks(weeks,$('filter').value);
  $('layout').hidden=true;
  $('searchResults').hidden=false;
  $('scope').textContent='Back to this '+unit();
  $('matchCount').textContent=hits.length+' matching '+(hits.length===1?'entry':'entries')+' across '+weeks.length+' saved '+unit()+'s';
  $('matches').replaceChildren();
  $('moreMatches').textContent='Show more '+unit()+'s';
  moreHits();
};
$('moreMatches').onclick=moreHits;
function moreHits() {
  const start=$('matches').children.length;
  for(const {week,row,rank} of hits.slice(start,start+25)) {
    const li=el('li'), a=el('a');
    a.href=query({...view,week:week.start,rank,book:row.id});
    a.append(el('span',label(week)),el('strong','#'+rank+' · '+row.title+(row.subtitle?' · '+row.subtitle:'')));
    li.append(a);
    $('matches').append(li);
  }
  $('moreMatches').hidden=$('matches').children.length>=hits.length;
}
$('clear').onclick=()=>{ $('filter').value=''; filter(); $('filter').focus(); };
$('retry').onclick=load;
window.addEventListener('popstate',load);
small.addEventListener('change',()=>{if(!$('results').hidden) placePanel();});
$('share').onclick=async()=>{
  const url=new URL(query(view),location.href).href;
  try {
    await navigator.clipboard.writeText(url);
    $('copied').textContent='Copied';
    setTimeout(()=>{$('copied').textContent='';},2500);
  } catch { window.prompt('Copy this chart link',url); }
};

// This separate index is optional. It must never block the selected chart.
let rpmRequest, rpmRows, rpmGroups=[], rpmExact=false;
const rpmDay=new Intl.DateTimeFormat('en-US',{timeZone:'UTC',month:'short',day:'numeric',year:'numeric'});
function rpmDate(date) {
  return link(rpmDay.format(new Date(date)),rpmURL(date));
}
function moreRPM() {
  const start=$('rpmHits').children.length;
  for(const {title,artist,dates} of rpmGroups.slice(start,start+6)) {
    const li=el('li'), main=el('div'), name=el('span');
    name.append(el('strong',title),' · ',artist);
    main.append(name,rpmDate(dates[0]));
    li.append(main);
    if(dates.length>1) {
      const all=el('details');
      all.append(el('summary',dates.length-1===1?'1 earlier date':(dates.length-1)+' earlier dates'));
      for(const date of dates.slice(1)) all.append(rpmDate(date));
      li.append(all);
    }
    $('rpmHits').append(li);
  }
  $('rpmNext').hidden=$('rpmHits').children.length>=rpmGroups.length;
}
function findRPM(exact=false) {
  if(!rpmRows) return;
  const q=$('rpmFind').value.trim();
  rpmExact=exact;
  rpmGroups=singles(rpmRows,q,exact);
  const total=rpmGroups.reduce((n,g)=>n+g.dates.length,0);
  $('rpmCount').textContent=total?
    rpmGroups.length.toLocaleString('en-CA')+(rpmGroups.length===1?' single':' singles')+
    (exact?' credited to '+q:'')+' · '+total.toLocaleString('en-CA')+(total===1?' listed date':' listed dates'):
    'No matching #1 singles. Try a different name or year.';
  $('rpmReset').hidden=!q;
  $('rpmHits').replaceChildren();
  moreRPM();
}
$('rpmNext').onclick=moreRPM;
$('rpmFind').oninput=()=>findRPM();
$('rpmReset').onclick=()=>{ $('rpmFind').value='';findRPM();$('rpmFind').focus(); };
function loadRPM(show) {
  $('rpm').hidden=!show;
  $('rpm').open=show && location.hash==='#rpm';
  if(!show) return;
  if(rpmExact) { $('rpmFind').value=''; findRPM(); }
  if(!rpmRequest) {
    $('rpmCount').textContent='Loading chart dates…';
    rpmRequest=fetch('../charttimemachine/data/charts.json',{
      credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout?.(15000)
    }).then(r=>{
      if(!r.ok) throw Error('Unavailable RPM index');
      return r.json();
    }).then(checkedRPM).then(rows=>{
      rpmRows=rows;
      $('rpmFind').disabled=false;
      findRPM();
      return rows;
    }).catch(()=>{
      rpmRequest=null;
      $('rpmCount').textContent='We couldn’t check the archive. Open Chart Time Machine above to browse it directly.';
      return null;
    });
  }
}
function rpmButton(links,artist) {
  if(!artist || !rpmRequest) return;
  rpmRequest.then(data=>{
    if(!data || !links.isConnected || !singles(data,artist,true).length) return;
    const jump=el('button','Canadian #1s credited to '+artist+' →','rpmJump');
    jump.onclick=()=>{
      $('rpm').open=true;
      $('rpmFind').value=artist;
      findRPM(true);
      $('rpmFind').focus({preventScroll:true});
      $('rpm').scrollIntoView({block:'start'});
    };
    links.append(jump);
  });
}

function controls() {
  const {chart,country,compare}=view;
  const [family,title,provider]=charts[chart];
  for(const [name,a] of sections) {
    if(name===family) a.setAttribute('aria-current','page');
    else a.removeAttribute('aria-current');
  }
  $('weekly').hidden=$('periodBox').hidden=true;
  $('scope').hidden=true;
  $('formatBox').hidden=chart!=='borrowed';
  if(chart==='borrowed') {
    $('format').replaceChildren(...Object.entries(formats).map(([key,name])=>new Option(name,key,false,view.format===key)));
  }
  $('typeBox').hidden=options(chart).length===1;
  $('type').replaceChildren(...options(chart).map(k=>new Option(charts[k][1],k,false,chart===k)));
  $('marketBox').hidden=$('compareBox').hidden=!apple(chart);
  $('country').replaceChildren(...Object.entries(markets).map(([k,v])=>new Option(v,k,false,k===country)));
  $('compare').replaceChildren(new Option('Off',''),...Object.entries(markets).filter(([k])=>k!==country)
    .map(([k,v])=>new Option(v,k,false,k===compare)));
  const past=musicArchive(chart);
  loadRPM(past || provider==='Apple Music');
  $('switchMusic').hidden=!past && provider!=='Apple Music';
  $('switchMusic').textContent=past ? 'See today’s Apple Music charts →' : 'Explore past ListenBrainz charts →';
  const alternate=past ? (chart==='releases'?'albums':'songs') : (chart==='albums'?'releases':'recordings');
  $('switchMusic').href=query(state('?chart='+alternate));
  $('tag').textContent=past?'ListenBrainz · Global archive':chart==='canada'?'Weekly archive · Canada':
    provider+' · '+(apple(chart)?'Current':'Global · This week');
  $('heading').textContent=chart==='canada'?'What Canada reads on Wikipedia':
    past?'Most played '+title.toLowerCase():
    apple(chart)?title+' in '+markets[country] : 'Trending '+title.toLowerCase().replace('trending ','').replace('tv ','TV ');
  $('intro').textContent=chart==='canada'?'Each day, the top article earns 10 points, the second earns 9, down to 1 for tenth. Select a title for its daily ranks.':
    past?'Ranked by plays from ListenBrainz listeners worldwide. '+
      (chart==='artists'?'The same artist can appear under different credits.':
       chart==='recordings'?'A song can rank separately on different releases.':
       'Releases include albums, singles and EPs. Different editions can rank separately.'):
    apple(chart)?'Current Apple storefront rankings. Compare the same item in two countries. These lists change throughout the day.':
    provider==='TMDB'?'TMDB’s weekly trending list measures interest in titles. It doesn’t count streams or ticket sales.':
    'Books trending worldwide on Open Library this week. Select a title to look it up in Book Graveyard.';
  $('explanation').textContent=chart==='canada'?
    'We add up points for each Wikipedia article from Canada Pulse’s daily lists of pages read in Canada. A perfect week earns 70 points. These are chart points, not pageviews. We skip utility pages, count language editions separately and use source order for tied daily positions. Weekly ties go to more days listed, then the highest daily placement, then article ID. Only complete Monday to Sunday weeks in UTC are included. “New” means a first appearance in our saved charts. “Back” marks a return after a week away.':
    past?'ListenBrainz counts plays reported by its community and may cap counts. We keep its published order, including separate credits, editions and repeated entries with different cover art. We only compare consecutive periods of the same type, such as one calendar month and the next. Weeks run Monday to Sunday in UTC. “New” means a first saved appearance. “Back” marks a return. We skip comparisons when a credit has multiple possible matches.':
    apple(chart)?'We show Apple’s published order for the chosen store. Country refers to the storefront, not the artist’s or creator’s nationality. We match by Apple ID, so distinct editions can differ. A dash means that ID was absent from the other list. We don’t archive these lists. © Apple Inc. All rights reserved.':
    'This list follows '+provider+'’s own order for the week. It can change between visits. CoolCode keeps a temporary copy for 15 minutes and does not build a historical archive.';
  if(chart==='borrowed'){
    $('tag').textContent='Seattle Public Library · Monthly archive';
    $('heading').textContent='Borrowed Pages';
    $('intro').textContent='A handpicked shelf ranked by monthly checkouts. Choose a book for its past ranks or compare it with the same month last year.';
    $('explanation').textContent='We count matched catalogue rows once per format and break ties by title. Positions cover a small selection of books at Seattle Public Library. Available titles may change. A missing record can reflect no borrowing, availability or incomplete reporting. We compare adjacent months only. “New” is a first record on this shelf. “Back” marks a return after a gap.';
  }
  $('credits').hidden=provider!=='TMDB';
  $('method').open=false;
}
async function fetchList(chart,country,signal) {
  const url=chart==='borrowed'?shelfFile:saved(chart)?'./data/'+chart+'.json':gateway+'?'+new URLSearchParams({chart,country});
  const request=await fetch(url,{signal,credentials:'omit',referrerPolicy:'no-referrer'});
  if(!request.ok) throw Error(String(request.status));
  const data=await request.json();
  if(!saved(chart) && !validList(data,chart,country)) throw Error('Invalid list');
  return data;
}
async function load() {
  job?.abort();
  job=new AbortController();
  const {signal}=job;
  view=state(location.search);
  const {chart,country,compare}=view;
  controls();
  $('results').hidden=$('retry').hidden=true;
  $('message').textContent='Loading chart…';
  $('filter').value='';
  $('searchResults').hidden=true;
  $('copied').textContent='';
  weeks=previous=other=null;
  const activeJob=job;
  const timer=setTimeout(()=>activeJob.abort('timeout'),24000);
  try {
    const [payload,second]=await Promise.all([
      (chart==='borrowed'?borrowedShelf:archive.get(chart)) || fetchList(chart,country,signal),
      compare && fetchList(chart,compare,signal).catch(()=>null)
    ]);
    if(signal!==job.signal) return;
    const notices=[];
    const data=chart==='borrowed'?archiveFor(payload,view.format):payload;
    if(chart==='borrowed') borrowedShelf=payload;
    if(saved(chart)) {
      const credit=chart==='artists' && new URLSearchParams(location.hash.slice(1)).get('credit');
      const requested={...view};
      const choices=availablePeriods(data);
      if(!choices.includes(view.period)) {
        view.period=choices[0];
        view.week='';
        view.rank=1;
        notices.push('That period isn’t available. Showing the latest saved chart.');
      }
      weeks=editions(data,view.period);
      index=selectWeek(weeks,view.week);
      if(view.week && view.week!==current().start) {
        notices.push(chart==='borrowed'?'No records for that month and format. Showing the latest available month.':'That '+unit()+' isn’t available. Showing the latest complete '+unit()+'.');
        view.rank=1;
      }
      view.week=current().start;
      rows=current().rows;
      if(chart==='borrowed' && view.book) {
        const index=rows.findIndex(row=>row.id===view.book);
        if(index<0 || (requested.week && requested.week!==view.week)) {
          notices.push('We couldn’t match the requested book and month. Showing #1.');
        } else view.rank=index+1;
      }
      if(credit) {
        const rank=requested.week===view.week && requested.period===view.period && creditRank(rows,credit);
        if(!rank) {
          $('message').replaceChildren('No unique artist credit on the requested chart. ');
          const browse=el('a','Browse the artist charts');
          browse.href='?chart=artists';
          $('message').append(browse);
          return;
        }
        view.rank=rank;
      }
      previous=movement(weeks,index);
      if(rows.some(row=>row.ambiguous)) {
        $('intro').append(' “Repeated credit” marks separate positions with different cover art.');
      }
      if(index>0 && !previous) notices.push('We have no chart for the previous '+unit()+', so changes are unavailable.');
      $('periodBox').hidden=choices.length<2;
      $('period').replaceChildren(...choices.map(k=>{
        const dates=editions(data,k);
        const caption=periods[k]+(dates.length===1?' · '+periodLabel(dates[0],k):'');
        return new Option(caption,k,false,k===view.period);
      }));
      $('weekly').hidden=weeks.length===1;
      $('week').setAttribute('aria-label','Choose a '+unit());
      $('older').setAttribute('aria-label','Previous available '+unit());
      $('newer').setAttribute('aria-label','Next available '+unit());
      $('week').replaceChildren(...weeks.map((w,i)=>new Option(label(w),i,false,index===i)).reverse());
      $('older').disabled=!index;
      $('latest').disabled=$('newer').disabled=index===weeks.length-1;
      $('coverage').textContent='Top '+rows.length+' · '+(weeks.length===1?label(current()):
        weeks.length+' saved '+unit()+'s · '+new Date(weeks[0].start).toLocaleDateString('en-US',{month:'short',year:'numeric',timeZone:'UTC'})+' onward');
      if(view.period==='week' && Date.now()-Date.parse(weeks.at(-1).end)>14*86400000) notices.push('These saved weeks may be out of date.');
      if(chart==='borrowed') {
        $('coverage').textContent=rows.length+' of '+data.size+' titles · '+label(current())+' · '+weeks.length+' saved months';
      } else archive.set(chart,data);
    } else {
      rows=data.rows;
      if(compare && !second) {
        notices.push('The '+markets[compare]+' comparison is unavailable. Showing '+markets[country]+' only.');
        $('retry').hidden=false;
      } else if(second) {
        other=positions(second.rows);
        const matches=rows.filter(row=>other.has(row.id)).length;
        $('coverage').textContent=matches+' of '+rows.length+' also in the '+markets[compare]+' top '+second.rows.length;
      }
      if(!other) $('coverage').textContent='Top '+rows.length+' · Current list';
      if(source(chart)==='Apple Music') {
        for(const list of [data,second]) {
          if(list && list.rows.length<100) notices.push('Apple returned a shorter list for '+markets[list.country]+' (Top '+list.rows.length+').');
        }
      }
    }
    const src=chart==='canada'?'https://coolcode.ca/canadapulse/':musicArchive(chart)?
      current().source || 'https://api.listenbrainz.org/1/stats/sitewide/'+chart+'?range='+view.period+'&count='+rows.length : data.source;
    const sourceTitle=chart==='canada'?'Canada Pulse · Wikimedia':musicArchive(chart)?'Latest ListenBrainz feed':source(chart);
    $('stamp').replaceChildren(link(sourceTitle+' ↗',src),
      ' · '+(apple(chart)?markets[country]+' · ':'')+'Checked '+fmtTime(current()?.checked || data.checked));
    if(musicArchive(chart)) {
      const file=el('a','Saved charts (JSON)');
      file.href='./data/'+chart+'.json';
      $('stamp').append(' · ',file);
    }
    if(second) $('stamp').append(' · ',link(markets[compare]+' ↗',second.source),' · Checked '+fmtTime(second.checked));
    if(!saved(chart)) $('stamp').append(' · Links reopen the current chart.');
    if(!rows[view.rank-1]) {
      notices.push('That rank isn’t available in this chart. Showing #1.');
      view.rank=1;
    }
    $('message').textContent=notices.join(' ');
    $('jump').hidden=rows.length<=20;
    $('rankInput').max=String(rows.length);
    $('rankInput').value='';
    render();
    $('results').hidden=false;
    if(view.rank>1) showRank(view.rank);
  } catch(e) {
    if(signal!==job.signal) return;
    $('message').textContent=e.message==='429'?'Please wait a few minutes before loading another chart.':
      'This chart is unavailable right now. Try again or choose another chart.';
    $('retry').hidden=false;
  } finally {clearTimeout(timer);}
}

function render() {
  const {chart,country,compare}=view;
  const metric=chart==='borrowed'?'Checkouts':chart==='canada'?'Points':'Plays';
  const cols=document.querySelector('.columns');
  const heading=chart==='borrowed'?'Book':chart==='canada'?'Article':charts[chart][1];
  const labels=[other?country.toUpperCase():'Rank',heading];
  if(previous) labels.push('Change');
  if(saved(chart)) labels.push(metric);
  if(other) labels.push(compare.toUpperCase());
  cols.replaceChildren(...labels.map(t=>el('span',t)));
  $('list').className='cols'+labels.length;
  $('rows').replaceChildren();
  const earlier=new Set();
  if(previous) for(const w of weeks.slice(0,index)) for(const r of w.rows) if(!r.ambiguous) earlier.add(identity(r));
  rows.forEach((row,i)=>{
    const rank=i+1;
    const li=el('li');
    const button=el('button',undefined,'entry');
    const text=el('span',undefined,'name');
    const title=el('bdi',row.title);
    text.append(title);
    if(row.subtitle && (chart!=='canada' || row.subtitle!=='English Wikipedia')) text.append(el('small',row.subtitle));
    if(row.release) text.append(el('small',row.release,'release'));
    if(row.ambiguous) text.append(el('small','Repeated credit','duplicate'));
    button.append(el('span',rank,'rank'),text);
    let note='';
    if(previous) {
      const [symbol,description,colour]=change(rank,row.ambiguous?null:previous.get(identity(row)),earlier.has(identity(row)));
      const delta=el('span',symbol,'delta '+colour);
      delta.title=note=description;
      button.append(delta);
    }
    if(saved(chart)) {
      const value=row.value.toLocaleString('en-CA');
      button.append(el('span',value,'value'));
      note+=' '+value+' '+metric.toLowerCase();
    }
    if(other) {
      const position=other.get(row.id);
      button.append(el('span',position?'#'+position:'—','value'));
      note=markets[compare]+' '+(position?'rank '+position:'outside this list');
    }
    button.setAttribute('aria-label',[markets[country], 'Rank '+rank,row.title,row.subtitle,row.release,row.ambiguous && 'Repeated credit',note].filter(Boolean).join(', '));
    button.setAttribute('aria-controls','detail');
    button.onclick=()=>{
      const before=button.getBoundingClientRect().top;
      select(rank);
      if(small.matches) window.scrollBy(0,button.getBoundingClientRect().top-Math.max(54,Math.min(before,90)));
    };
    li.append(button);
    $('rows').append(li);
  });
  select(view.rank);
  filter();
}
function placePanel() {
  const target=small.matches?$('rows').children[view.rank-1]:$('side');
  if(target) target.append(panel);
}
function filter() {
  const search=$('filter').value.trim().toLocaleLowerCase();
  $('layout').hidden=false;
  $('scope').hidden=!search || !weeks || weeks.length<2;
  $('scope').textContent='Search all '+unit()+'s';
  const items=Array.from($('rows').children);
  let first;
  items.forEach((li,i)=>{
    li.hidden=![rows[i].title,rows[i].subtitle,rows[i].release].join(' ').toLocaleLowerCase().includes(search);
    if(!li.hidden && !first) first=i+1;
  });
  $('back').hidden=rows.length<=20 || !!search;
  panel.hidden=!first;
  $('empty').hidden=!!first;
  if(first && items[view.rank-1].hidden) select(first);
}
function select(rank) {
  view.rank=rank;
  const {chart,compare}=view;
  const row=rows[rank-1];
  if(chart==='borrowed') view.book=row.id;
  if(chart==='borrowed' || saved(chart) && (new URLSearchParams(location.search).has('week') || rank>1)) history.replaceState(null,'',query(view));
  Array.from($('rows').children).forEach((li,i)=>li.firstElementChild.setAttribute('aria-pressed',String(i+1===rank)));
  panel.replaceChildren();
  panel.scrollTop=0;
  const kicker=el('p',undefined,'kicker');
  kicker.append(el('strong','#'+rank), current()?label(current()):markets[view.country] || source(chart));
  panel.append(kicker);
  const name=el('h3');
  name.append(el('bdi',row.title));
  panel.append(name);
  if(row.subtitle) panel.append(el('p',row.subtitle,'credit'));
  if(row.release) panel.append(el('p','From '+row.release,'credit'));
  if(current()) {
    const {matches,peak,run}=historyFor(weeks,index,identity(row));
    const old=previous?.get(identity(row));
    if(row.creditNote && !row.ambiguous) panel.append(el('p',row.creditNote,'credit'));
    if(row.ambiguous || old===null) {
      panel.append(el('p',(row.ambiguous && row.creditNote ? row.creditNote : 'Multiple entries share this credit.')+' We can’t reliably compare ranks.','movement'));
    } else if(previous) {
      panel.append(el('p',old?'Last '+unit()+' at #'+old+'.':chart==='borrowed'?'No matching record last month.':'Outside the previous top '+weeks[index-1].rows.length+'.','movement'));
    }
    if(row.days) {
      const daily=el('div',undefined,'daily');
      panel.append(el('h4','Daily ranking'),daily);
      row.days.forEach((score,i)=>{
        const label=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'][i];
        const col=el('div');
        const bar=el('span',undefined,'bar');
        bar.style.height=(score*5+2)+'px';
        col.append(el('strong',score?'#'+(11-score):'–'),bar,el('small',label));
        daily.append(col);
      });
      const caption=row.value+' of 70 points'+(row.days.includes(0)?' · Dash = outside the daily top 10':'');
      panel.append(el('p',caption,'caption'));
    } else panel.append(el('p',row.value.toLocaleString('en-CA')+(chart==='borrowed'?(row.value===1?' checkout':' checkouts'):' community plays')));
    if(index>0 && !row.ambiguous && old!==null) {
      const stats=el('p',undefined,'stats');
      const appearances=matches.length+' '+unit()+(matches.length===1?'':'s')+' listed';
      stats.append('Peak #'+peak+' · '+appearances);
      if(run>1) stats.append(' · '+run+' '+unit()+'s straight at #1');
      stats.append(el('small','Across saved '+unit()+'s through '+current().end));
      panel.append(stats);
      if(matches.length>1) {
        const more=el('details');
        more.append(el('summary','Other '+unit()+'s on this chart'));
        for(const m of matches.slice(1)) {
          const a=el('a',label(m)+' · #'+m.rank);
          a.href=query({...view,week:m.start,rank:m.rank});
          more.append(a);
        }
        panel.append(more);
      }
    }
    if(musicArchive(chart)) {
      const related=otherPeriods(archive.get(chart),view.period,row);
      if(related.length) {
        const dates=el('div',undefined,'also');
        dates.append(el('h4','Also charted'));
        for(const {period,edition,rank} of related) {
          const a=el('a',periodLabel(edition,period)+' · #'+rank);
          a.href=query({chart,period,week:edition.start,rank});
          dates.append(a);
        }
        panel.append(dates);
      }
    }
  } else if(other) {
    panel.append(el('p',other.has(row.id)?'#'+other.get(row.id)+' in '+markets[compare]:'Outside the '+markets[compare]+' top '+other.size));
  }
  const links=el('div',undefined,'links');
  if(chart==='borrowed') {
    links.append(link('Compare with last year →',shelfURL(row.id,view.week.slice(0,7),view.format)),
      link('Monthly history in Borrow Waves →',row.url));
  } else links.append(link('Open on '+(chart==='canada'?'Wikipedia':musicArchive(chart)?'MusicBrainz':source(chart))+' ↗',row.url));
  for(const l of connections(chart,row,current()?.end,view.country)) links.append(link(l.label+' →',l.url));
  if(other) {
    const swap=el('a','View the '+markets[compare]+' chart →');
    swap.href=query({...view,country:compare,compare:view.country});
    links.append(swap);
  }
  if(musicArchive(chart) || source(chart)==='Apple Music') rpmButton(links,chart==='artists'?row.title:row.subtitle);
  panel.append(links);
  placePanel();
}
load();
