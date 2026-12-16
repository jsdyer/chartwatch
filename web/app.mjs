import {charts, markets, saved, apple, source, options, gateway, state, query, selectWeek, positions, searchWeeks,
  movement, historyFor, change, weekLabel, validList} from './model.mjs';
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
const small=matchMedia('(max-width: 760px)');
let view, weeks, index, rows, previous, other, job, hits;
const panel=el('section',undefined,'card');
panel.id='detail';
panel.setAttribute('aria-label','Selected entry');
const current = () => weeks?.[index];
function go(next) {
  history.pushState(null,'',query(next));
  load();
}
function openWeek(i) {
  if(weeks?.[i]) go({...view, week:weeks[i].start,rank:1});
}
$('type').onchange=()=>go({...view,chart:$('type').value, country:markets[view.country]?view.country:'ca'});
$('country').onchange=()=>go({...view,country:$('country').value,compare:view.compare===$('country').value?view.country:view.compare});
$('compare').onchange=()=>go({...view,compare:$('compare').value});
$('week').onchange=()=>openWeek(+$('week').value);
$('older').onclick=()=>openWeek(index-1);
$('newer').onclick=()=>openWeek(index+1);
$('latest').onclick=()=>openWeek(weeks.length-1);
$('filter').oninput=()=>{ $('searchResults').hidden=true; filter(); };
$('scope').onclick=()=>{
  if(!$('searchResults').hidden) { $('searchResults').hidden=true; filter(); return; }
  hits=searchWeeks(weeks,$('filter').value);
  $('layout').hidden=true;
  $('searchResults').hidden=false;
  $('scope').textContent='Back to this week';
  $('matchCount').textContent=hits.length+' matching '+(hits.length===1?'entry':'entries')+' across '+weeks.length+' saved weeks';
  $('matches').replaceChildren();
  moreHits();
};
$('moreMatches').onclick=moreHits;
function moreHits() {
  const start=$('matches').children.length;
  for(const {week,row,rank} of hits.slice(start,start+25)) {
    const li=el('li'), a=el('a');
    a.href=query({chart:view.chart,week:week.start,rank});
    a.append(el('span',weekLabel(week)),el('strong','#'+rank+' · '+row.title));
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

function controls() {
  const {chart,country,compare}=view;
  const [family,title,provider]=charts[chart];
  for(const [name,a] of sections) {
    if(name===family) a.setAttribute('aria-current','page');
    else a.removeAttribute('aria-current');
  }
  $('weekly').hidden=true;
  $('scope').hidden=true;
  $('typeBox').hidden=options(chart).length===1;
  $('type').replaceChildren(...options(chart).map(k=>new Option(charts[k][1],k,false,chart===k)));
  $('marketBox').hidden=$('compareBox').hidden=!apple(chart);
  $('country').replaceChildren(...Object.entries(markets).map(([k,v])=>new Option(v,k,false,k===country)));
  $('compare').replaceChildren(new Option('Off',''),...Object.entries(markets).filter(([k])=>k!==country)
    .map(([k,v])=>new Option(v,k,false,k===compare)));
  $('tag').textContent=saved(chart)?'Weekly archive · '+(chart==='canada'?'Canada':'Global') :
    provider+' · '+(apple(chart)?'Current':'Global · This week');
  $('heading').textContent=chart==='canada'?'What Canada reads on Wikipedia':
    chart==='artists'?'Most played on ListenBrainz':
    apple(chart)?title+' in '+markets[country] : 'Trending '+title.toLowerCase().replace('trending ','').replace('tv ','TV ');
  $('intro').textContent=chart==='canada'?'Each day, the top article earns 10 points, the second earns 9, down to 1 for tenth. Select a title for its daily ranks.':
    chart==='artists'?'Plays reported by the worldwide ListenBrainz community. Each row is an artist credit. The same name can appear under more than one credit.':
    apple(chart)?'Current Apple storefront rankings. Compare the same item in two countries. These lists change throughout the day.':
    provider==='TMDB'?'TMDB’s weekly trending list measures interest in titles. It doesn’t count streams or ticket sales.':
    'Books trending worldwide on Open Library this week. Select a title to look it up in Book Graveyard.';
  $('explanation').textContent=chart==='canada'?
    'We add up points for each Wikipedia article from Canada Pulse’s daily lists of pages read in Canada. A perfect week earns 70 points. These are chart points, not pageviews. We skip utility pages, count language editions separately and use source order for tied daily positions. Weekly ties go to more days listed, then the highest daily placement, then article ID. Only complete Monday to Sunday weeks in UTC are included. “New” means a first appearance in our saved charts. “Back” marks a return after a week away.':
    chart==='artists'?'Each play is a listen submitted to ListenBrainz. We preserve its order and keep artist credits without a MusicBrainz ID separate from linked credits. This chart describes one listening community. We compare adjacent Monday to Sunday weeks in UTC. “New” marks the first time a credit appears in our archive. “Back” marks a return.':
    apple(chart)?'We show Apple’s published order for the chosen store. Country refers to the storefront, not the artist’s or creator’s nationality. We match by Apple ID, so distinct editions can differ. A dash means that ID was absent from the other list. We don’t archive these lists. © Apple Inc. All rights reserved.':
    'This list follows '+provider+'’s own order for the week. It can change between visits. CoolCode keeps a temporary copy for 15 minutes and does not build a historical archive.';
  $('credits').hidden=provider!=='TMDB';
  $('method').open=false;
}
async function fetchList(chart,country,signal) {
  const url=saved(chart)?'./data/'+chart+'.json':gateway+'?'+new URLSearchParams({chart,country});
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
    const [data,second]=await Promise.all([
      archive.get(chart) || fetchList(chart,country,signal),
      compare && fetchList(chart,compare,signal).catch(()=>null)
    ]);
    if(signal!==job.signal) return;
    const notices=[];
    if(saved(chart)) {
      weeks=data.weeks;
      index=selectWeek(weeks,view.week);
      if(view.week && view.week!==current().start) notices.push('That week isn’t available. Showing the latest complete week.');
      view.week=current().start;
      rows=current().rows;
      previous=movement(weeks,index);
      if(!previous) notices.push(index===0?'First saved week. Changes will appear with the next weekly chart.':'The previous week is missing, so changes are unavailable.');
      $('weekly').hidden=false;
      $('week').replaceChildren(...weeks.map((w,i)=>new Option(weekLabel(w),i,false,index===i)).reverse());
      $('older').disabled=!index;
      $('latest').disabled=$('newer').disabled=index===weeks.length-1;
      $('coverage').textContent=weeks.length+' saved week'+(weeks.length===1?'':'s')+' · '+new Date(weeks[0].start).toLocaleDateString('en-US',{month:'short',year:'numeric',timeZone:'UTC'})+' onward';
      if(weeks.length===1) $('coverage').textContent='1 saved week';
      if(Date.now()-Date.parse(weeks.at(-1).end)>14*86400000) notices.push('These saved weeks may be out of date.');
      archive.set(chart,data);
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
    }
    const src=chart==='canada'?'https://coolcode.ca/canadapulse/':chart==='artists'?
      'https://api.listenbrainz.org/1/stats/sitewide/artists?range=week&count=100':data.source;
    $('stamp').replaceChildren(link(chart==='canada'?'Canada Pulse · Wikimedia ↗':source(chart)+' ↗',src),
      ' · '+(apple(chart)?markets[country]+' · ':'')+'Checked '+fmtTime(data.checked));
    if(second) $('stamp').append(' · ',link(markets[compare]+' ↗',second.source),' · Checked '+fmtTime(second.checked));
    if(!saved(chart)) $('stamp').append(' · Links reopen the current chart.');
    $('message').textContent=notices.join(' ');
    if(!rows[view.rank-1]) view.rank=1;
    render();
    $('results').hidden=false;
  } catch(e) {
    if(signal!==job.signal) return;
    $('message').textContent=e.message==='429'?'Please wait a few minutes before loading another chart.':
      'This chart is unavailable right now. Try again or choose another chart.';
    $('retry').hidden=false;
  } finally {clearTimeout(timer);}
}

function render() {
  const {chart,country,compare}=view;
  const metric=chart==='canada'?'Points':'Plays';
  const cols=document.querySelector('.columns');
  const heading=chart==='canada'?'Article':charts[chart][1];
  const labels=[other?country.toUpperCase():'Rank',heading];
  if(previous) labels.push('Change');
  if(saved(chart)) labels.push(metric);
  if(other) labels.push(compare.toUpperCase());
  cols.replaceChildren(...labels.map(t=>el('span',t)));
  $('list').className='cols'+labels.length;
  $('rows').replaceChildren();
  const earlier=new Set();
  if(previous) for(const w of weeks.slice(0,index)) for(const r of w.rows) earlier.add(r.id);
  rows.forEach((row,i)=>{
    const rank=i+1;
    const li=el('li');
    const button=el('button',undefined,'entry');
    const text=el('span',undefined,'name');
    const title=el('bdi',row.title);
    text.append(title);
    if(row.subtitle && (chart!=='canada' || row.subtitle!=='English Wikipedia')) text.append(el('small',row.subtitle));
    button.append(el('span',rank,'rank'),text);
    let note='';
    if(previous) {
      const [symbol,description,colour]=change(rank,previous.get(row.id),earlier.has(row.id));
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
    button.setAttribute('aria-label',[markets[country], 'Rank '+rank,row.title,row.subtitle,note].filter(Boolean).join(', '));
    button.setAttribute('aria-controls','detail');
    button.onclick=()=>{
      const before=button.getBoundingClientRect().top;
      select(rank);
      if(small.matches) window.scrollBy(0,button.getBoundingClientRect().top-Math.min(before,90));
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
  $('scope').textContent='Search all weeks';
  const items=Array.from($('rows').children);
  let first;
  items.forEach((li,i)=>{
    li.hidden=![rows[i].title,rows[i].subtitle].join(' ').toLocaleLowerCase().includes(search);
    if(!li.hidden && !first) first=i+1;
  });
  panel.hidden=!first;
  $('empty').hidden=!!first;
  if(first && items[view.rank-1].hidden) select(first);
}
function select(rank) {
  view.rank=rank;
  const {chart,compare}=view;
  const row=rows[rank-1];
  if(saved(chart) && (new URLSearchParams(location.search).has('week') || rank>1)) history.replaceState(null,'',query(view));
  Array.from($('rows').children).forEach((li,i)=>li.firstElementChild.setAttribute('aria-pressed',String(i+1===rank)));
  panel.replaceChildren();
  const kicker=el('p',undefined,'kicker');
  kicker.append(el('strong','#'+rank), current()?weekLabel(current()):markets[view.country] || source(chart));
  panel.append(kicker);
  const name=el('h3');
  name.append(el('bdi',row.title));
  panel.append(name);
  if(row.subtitle) panel.append(el('p',row.subtitle,'credit'));
  if(current()) {
    const {matches,peak,run}=historyFor(weeks,index,row.id);
    if(previous) {
      const old=previous.get(row.id);
      panel.append(el('p',old?'Last week at #'+old+'.':'Outside last week’s top '+previous.size+'.','movement'));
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
    } else panel.append(el('p',row.value.toLocaleString('en-CA')+' community plays'));
    if(index>0) {
      const stats=el('p',undefined,'stats');
      const appearances=matches.length+' week'+(matches.length===1?'':'s')+' listed';
      stats.append('Peak #'+peak+' · '+appearances);
      if(run>1) stats.append(' · '+run+' weeks straight at #1');
      stats.append(el('small','Across saved weeks through '+current().end));
      panel.append(stats);
      if(matches.length>1) {
        const more=el('details');
        more.append(el('summary','Other weeks on this chart'));
        for(const m of matches.slice(1)) {
          const a=el('a',weekLabel(m)+' · #'+m.rank);
          a.href=query({chart,week:m.start,rank:m.rank});
          more.append(a);
        }
        panel.append(more);
      }
    }
  } else if(other) {
    panel.append(el('p',other.has(row.id)?'#'+other.get(row.id)+' in '+markets[compare]:'Outside the '+markets[compare]+' top '+other.size));
  }
  const links=el('div',undefined,'links');
  links.append(link('Open on '+(chart==='canada'?'Wikipedia':chart==='artists'?'MusicBrainz':source(chart))+' ↗',row.url));
  for(const l of connections(chart,row,current()?.end)) links.append(link(l.label+' →',l.url));
  if(other) {
    const swap=el('a','View the '+markets[compare]+' chart →');
    swap.href=query({...view,country:compare,compare:view.country});
    links.append(swap);
  }
  panel.append(links);
  placePanel();
}
load();
