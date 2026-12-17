// One retained capture, shared with Borrowed Pages. A missing cell is unknown.
export const formats={BOOK:'Print books',EBOOK:'E-books',AUDIOBOOK:'Digital audiobooks',SOUNDDISC:'Audio discs'};
export const shelfFile='/bookgraveyard/sources/borrowed-pages.json';
export const origin='https://coolcode.ca/bookgraveyard/borrow-waves/';
export const shelfURL=(book,month,format)=>origin+'monthly/?'+new URLSearchParams({book,month,format});
const validMonth=/^\d{4}-(0[1-9]|1[0-2])$/;

export function archiveFor(data,format) {
  const keys=Object.keys(formats);
  if (!Object.hasOwn(formats,format) || data?.schema!==1 || !Array.isArray(data.formats)
      || data.formats.join()!==keys.join() || !Array.isArray(data.books) || !data.books.length
      || !Number.isFinite(Date.parse(data.checked))) throw Error('Invalid shelf');
  const column=keys.indexOf(format), dates=new Map(), books=new Set();
  for (const {id,title,author,months} of data.books) {
    if (typeof id!=='string' || !/^[a-z0-9-]+$/.test(id) || books.has(id)
        || ![title,author].every(s=>typeof s==='string' && s.trim()) || !Object.keys(months).length) {
      throw Error('Invalid book');
    }
    books.add(id);
    for(const [month,cells] of Object.entries(months)) {
      if (!validMonth.test(month) || month<'2005-04' || month>data.checked.slice(0,7)
          || !Array.isArray(cells) || cells.length!==keys.length || cells.every(n=>n===null)
          || cells.some(n=>n!==null && (!Number.isSafeInteger(n)||n<1))) throw Error('Invalid checkout');
      if(cells[column]===null) continue;
      if(!dates.has(month)) dates.set(month,[]);
      dates.get(month).push({id,title,subtitle:author,value:cells[column],
        url:origin+'#'+new URLSearchParams({book:id,month,format,span:12})});
    }
  }
  if(!dates.size) throw Error('No monthly records');
  const months=[...dates.keys()].sort().map(month=>{
    const start=month+'-01', [year,number]=month.split('-').map(Number);
    const end=new Date(Date.UTC(year,number,0)).toISOString().slice(0,10);
    const rows=dates.get(month).sort((a,b)=>b.value-a.value ||
      a.title.localeCompare(b.title,'en-CA') || a.id.localeCompare(b.id));
    return {start,end,rows};
  });
  return {checked:data.checked,source:'https://data.seattle.gov/Community-and-Culture/Checkouts-by-Title/tmmm-ytt6',
    size:books.size,periods:{month:months}};
}
