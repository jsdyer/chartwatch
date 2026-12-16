// Chart Time Machine owns this closed index. Keep its listed dates intact.
const bookends=['1964-06-22','2000-11-06'];
export function checkedRPM(data) {
  if(!Array.isArray(data) || data.length!==1889 ||
     data[0]?.[0]!==bookends[0] || data.at(-1)?.[0]!==bookends[1]) throw Error('Incomplete RPM archive');
  let last='';
  for(const row of data) {
    if(!Array.isArray(row) || !/^\d{4}-\d\d-\d\d$/.test(row[0]) || row[0]<=last ||
       new Date(row[0]).toISOString().slice(0,10)!==row[0] ||
       ![row[1],row[2]].every(s=>typeof s==='string' && s.trim())) throw Error('Invalid RPM listing');
    last=row[0];
  }
  return data;
}
const norm=s=>s.normalize('NFC').trim().toLowerCase();
const fold=s=>norm(s).normalize('NFD').replace(/\p{M}|['’]/gu,'');
export const rpmURL=date=>'https://coolcode.ca/charttimemachine/#date='+encodeURIComponent(date);
export function singles(rows,query='',artistOnly=false) {
  const words=fold(query).split(/\s+/), groups=new Map();
  for(let i=rows.length-1;i>=0;i--) {
    const [date,title,artist]=rows[i];
    if(artistOnly) {
      if(norm(artist)!==norm(query)) continue;
    } else {
      const text=fold([date,title,artist].join(' '));
      if(!words.every(w=>text.includes(w))) continue;
    }
    const key=JSON.stringify([title,artist]);
    if(!groups.has(key)) groups.set(key,{title,artist,dates:[]});
    groups.get(key).dates.push(date);
  }
  return [...groups.values()];
}
