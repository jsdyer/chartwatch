// Family order, source, and default chart for each section are kept together.
export const charts = {
  canada: ['Canada reads','Wikipedia articles','Wikimedia'],
  artists: ['Artists','Artist credits','ListenBrainz'],
  songs: ['Music','Songs','Apple Music'],
  albums: ['Music','Albums','Apple Music'],
  podcasts: ['Podcasts','Shows','Apple Podcasts'],
  episodes: ['Podcasts','Episodes','Apple Podcasts'],
  movies: ['Movies & TV','Movies','TMDB'],
  tv: ['Movies & TV','TV shows','TMDB'],
  reading: ['Books','Trending books','Open Library'],
  books: ['Books','Paid books','Apple Books'],
  freebooks: ['Books','Free books','Apple Books'],
  audiobooks: ['Books','Audiobooks','Apple Books'],
  apps: ['Apps','Free apps','Apple App Store'],
  paidapps: ['Apps','Paid apps','Apple App Store'],
};
export const markets = {ca:'Canada', us:'United States', gb:'United Kingdom', au:'Australia', jp:'Japan', fr:'France', de:'Germany'};
export const saved = key => ['canada','artists'].includes(key);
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
  const week = saved(chart) && /^\d{4}-\d\d-\d\d$/.test(p.get('week')) ? p.get('week') : '';
  const rank = saved(chart) && /^[1-9]\d{0,2}$/.test(p.get('rank')) ? +p.get('rank') : 1;
  return {chart,country,compare,week,rank};
}
export function query({chart,country,compare,week,rank}) {
  const p = new URLSearchParams({chart});
  if (apple(chart)) {
    p.set('country',country);
    if (compare && compare!==country) p.set('compare',compare);
  }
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
const adjacent = (a,b) => a && b && Date.parse(b.start)-Date.parse(a.start)===604800000;
export function positions(rows) {
  return new Map(rows.map((r,i)=>[r.id,i+1]));
}
export function movement(weeks,index) {
  const prev = weeks[index-1];
  if(!adjacent(prev,weeks[index])) return null;
  return positions(prev.rows);
}
export function historyFor(weeks,index,id) {
  const matches=[];
  let run=0;
  for(let i=index;i>=0;i--) {
    const rank=weeks[i].rows.findIndex(row=>row.id===id)+1;
    if(rank) matches.push({rank,start:weeks[i].start,end:weeks[i].end});
    if(rank===1 && index-i===run && (i===index || adjacent(weeks[i],weeks[i+1]))) run++;
  }
  return {matches, run, peak:Math.min(...matches.map(m=>m.rank))};
}
export function change(rank,previous,returning=false) {
  if(previous===undefined) return returning ? ['Back','Returning to the chart','enter'] : ['New','First saved appearance','enter'];
  if(previous===rank) return ['–','Same position as last week','same'];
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
      if([row.title,row.subtitle].join(' ').toLocaleLowerCase().includes(term)) {
        hits.push({week,rank:j+1,row});
      }
    });
  }
  return hits;
}
