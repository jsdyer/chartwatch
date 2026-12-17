import {formats} from './borrowed.mjs';
// Family order, source, and default chart for each section are kept together.
export const charts = {
  canada: ['Canada reads','Wikipedia articles','Wikimedia'],
  songs: ['Music','Songs','Apple Music'],
  albums: ['Music','Albums','Apple Music'],
  artists: ['Music archive','Artists','ListenBrainz'],
  recordings: ['Music archive','Recordings','ListenBrainz'],
  releases: ['Music archive','Releases','ListenBrainz'],
  podcasts: ['Podcasts','Shows','Apple Podcasts'],
  episodes: ['Podcasts','Episodes','Apple Podcasts'],
  movies: ['Movies & TV','Movies','TMDB'],
  tv: ['Movies & TV','TV shows','TMDB'],
  reading: ['Books','Trending books','Open Library'],
  borrowed: ['Books','Seattle checkouts','Seattle Public Library'],
  books: ['Books','Paid books','Apple Books'],
  freebooks: ['Books','Free books','Apple Books'],
  audiobooks: ['Books','Audiobooks','Apple Books'],
  apps: ['Apps','Free apps','Apple App Store'],
  paidapps: ['Apps','Paid apps','Apple App Store'],
};
export const markets = {ca:'Canada', us:'United States', gb:'United Kingdom', au:'Australia', jp:'Japan', fr:'France', de:'Germany'};
export const periods = {
  week: 'Week', month: 'Month', quarter: 'Quarter', half_yearly: 'Half-year', year: 'Year',
};
export const musicArchive = key => charts[key]?.[2]==='ListenBrainz';
export const saved = key => key==='canada' || key==='borrowed' || musicArchive(key);
export const editions = (data,period) => period==='week' ? data.weeks : data.periods?.[period];
export const availablePeriods = data => Object.keys(periods).filter(k=>editions(data,k)?.length);
export const identity = row => row.identity || row.id;
export function periodLabel(edition,period) {
  if(period==='week') return weekLabel(edition);
  const year=edition.start.slice(0,4);
  if(period==='year') return year;
  const month=new Intl.DateTimeFormat('en-US',{month:'short',timeZone:'UTC'});
  const from=month.format(new Date(edition.start));
  const to=month.format(new Date(edition.end));
  return (from===to?from:from+'–'+to)+' '+year;
}
// Link matching credits across time windows, without computing a difference
// between ranks that measure unequal amounts of time.
export function otherPeriods(data,selected,row) {
  const results=[];
  if(row.ambiguous) return results;
  for(const period of availablePeriods(data)) {
    if(period===selected) continue;
    const edition=editions(data,period).at(-1);
    const rank=edition.rows.findIndex(r=>!r.ambiguous && identity(r)===identity(row))+1;
    if(rank) results.push({period,edition,rank});
  }
  return results;
}
export const apple = key => charts[key][2].startsWith('Apple');
export const source = key => charts[key][2];
export const options = key => Object.keys(charts).filter(k => charts[key][0] === charts[k][0]);
export const gateway = 'https://coolcode-visitor-api.jeffdyer.workers.dev/api/chartwatch/list';
export function state(query) {
  const p = new URLSearchParams(query);
  const chart = Object.hasOwn(charts,p.get('chart')) ? p.get('chart') : 'canada';
  const market = name => Object.hasOwn(markets,p.get(name)) ? p.get(name) : '';
  const country = apple(chart) ? market('country') || 'ca' : 'global';
  const compare = apple(chart) && market('compare') !== country ? market('compare') : '';
  if(chart==='borrowed') {
    const month=p.get('month'), book=p.get('book');
    return {chart,country,compare,period:'month',rank:1,
      week:/^\d{4}-(0[1-9]|1[0-2])$/.test(month)?month+'-01':'',
      format:Object.hasOwn(formats,p.get('format'))?p.get('format'):'BOOK',
      book:book && /^[a-z0-9-]+$/.test(book)?book:''};
  }
  const week = saved(chart) && /^\d{4}-\d\d-\d\d$/.test(p.get('week')) ? p.get('week') : '';
  const rank = saved(chart) && /^[1-9]\d{0,2}$/.test(p.get('rank')) ? +p.get('rank') : 1;
  const period=musicArchive(chart) && Object.hasOwn(periods,p.get('period')) ? p.get('period') : 'week';
  return {chart,country,compare,period,week,rank};
}
export function query({chart,country,compare,period,week,rank,format,book}) {
  const p = new URLSearchParams({chart});
  if(chart==='borrowed') {
    if(week) p.set('month',week.slice(0,7));
    p.set('format',Object.hasOwn(formats,format)?format:'BOOK');
    if(book) p.set('book',book);
    return '?'+p;
  }
  if (apple(chart)) {
    p.set('country',country);
    if (compare && compare!==country) p.set('compare',compare);
  }
  if (musicArchive(chart) && period!=='week' && Object.hasOwn(periods,period)) p.set('period',period);
  if (saved(chart) && week) {
    p.set('week',week);
    if (rank>1) p.set('rank',rank);
  }
  return '?' + p;
}
export function selectWeek(weeks,start) {
  const index = weeks.findIndex(w=>w.start===start);
  return index < 0 ? weeks.length-1 : index;
}
// The archive has inclusive UTC dates. Adjacent calendar windows can have
// different lengths, e.g. February and March. Older weeks may lack an end.
const adjacent = (a,b) => a && b && (a.end
  ? Date.parse(b.start)-Date.parse(a.end)===86400000
  : Date.parse(b.start)-Date.parse(a.start)===604800000);
export function positions(rows) {
  return new Map(rows.map((r,i)=>[r.id,i+1]));
}
export function movement(weeks,index) {
  const prev = weeks[index-1];
  if(!adjacent(prev,weeks[index])) return null;
  return new Map(prev.rows.map((row,i)=>[identity(row), row.ambiguous ? null : i+1]));
}
export function historyFor(weeks,index,id) {
  const matches=[];
  let run=0;
  for(let i=index;i>=0;i--) {
    const rank=weeks[i].rows.findIndex(row=>!row.ambiguous && identity(row)===id)+1;
    if(rank) matches.push({rank,start:weeks[i].start,end:weeks[i].end});
    if(rank===1 && index-i===run && (i===index || adjacent(weeks[i],weeks[i+1]))) run++;
  }
  return {matches, run, peak:matches.length?Math.min(...matches.map(m=>m.rank)):null};
}
export function change(rank,previous,returning=false) {
  if(previous===null) return ['—','No unique match across charts','same'];
  if(previous===undefined) return returning ? ['Back','Returning to the chart','enter'] : ['New','First saved appearance','enter'];
  if(previous===rank) return ['–','Same rank as the previous chart','same'];
  const up=previous>rank;
  return [(up?'▲ ':'▼ ')+Math.abs(previous-rank), (up?'Up':'Down')+' from #'+previous, up?'up':'down'];
}
export function weekLabel({start,end}) {
  const fmt = new Intl.DateTimeFormat('en-US',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
  return fmt.formatRange(new Date(start),new Date(end)).replaceAll(/\s*–\s*/g,'–');
}
export function validList(data,chart,country) {
  return data?.chart===chart && data.country===country && Number.isFinite(Date.parse(data.checked))
    && Array.isArray(data.rows) && data.rows.length>0 && data.rows.length<=100
    && new Set(data.rows.map(r=>r?.id)).size===data.rows.length
    && data.rows.every(r=>r?.id && typeof r.title==='string' && r.title.trim() && /^https:\/\//.test(r.url));
}

// Search the local archive newest week first without changing published ranks.
export function searchWeeks(weeks,text) {
  const term=text.trim().toLocaleLowerCase();
  if(!term) return [];
  const hits=[];
  for(let i=weeks.length-1;i>=0;i--) {
    const week=weeks[i];
    week.rows.forEach((row,j)=>{
      if([row.title,row.subtitle,row.release].join(' ').toLocaleLowerCase().includes(term)) {
        hits.push({week,rank:j+1,row});
      }
    });
  }
  return hits;
}

// Re-resolve the complete printed credit inside the dated chart. Positions
// can change after a provider correction, and two credits can share a name.
export function creditRank(rows,credit) {
  const key=s=>s.normalize('NFC').trim().toLowerCase();
  if(!credit || !key(credit)) return 0;
  const name=key(credit);
  let rank=0;
  for(const [i,row] of rows.entries()) {
    if(key(row.title)!==name) continue;
    if(rank || row.ambiguous) return 0;
    rank=i+1;
  }
  return rank;
}
