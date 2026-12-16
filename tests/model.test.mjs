import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {charts, markets, saved, state, query, change, historyFor, movement, positions, validList, searchWeeks, weekLabel, selectWeek} from '../web/model.mjs';
const weeks = ['2026-11-02','2026-11-16','2026-11-23','2026-11-30'].map((start,i)=>({start, rows:i===2?[{id:'a'},{id:'b'}]:[{id:'a'}]}));
test('historical runs and changes stop at gaps',()=>{
  assert.equal(movement(weeks,1),null);
  assert.equal(movement(weeks,0),null);
  assert.equal(movement(weeks,3).get('b'),2);
  assert.equal(historyFor(weeks,3,'a').run,3);
  assert.equal(historyFor(weeks,1,'a').matches.length,2);
  assert.equal(historyFor(weeks,2,'b').peak,2);
  assert.equal(historyFor(weeks,2,'b').run,0);
  assert.equal(change(6,1)[2],'down');
  assert.equal(change(1,2)[2],'up');
  assert.equal(change(1,1)[2],'same');
  assert.equal(change(1,undefined)[2],'enter');
  assert.equal(selectWeek(weeks,'missing'),3);
  assert.equal(selectWeek(weeks,weeks[1].start),1);
});
test('use UTC dates and keep only meaningful share state',()=>{
  assert.match(weekLabel({start:'2026-12-28',end:'2027-01-03'}),/Dec 28, 2026.*Jan 3, 2027/);
  assert.equal(query(state('?chart=songs&country=jp&rank=5&compare=ca&week=2026-11-02')),'?chart=songs&country=jp&compare=ca');
  assert.equal(query(state('?chart=movies&country=jp&compare=ca')),'?chart=movies');
  assert.equal(query(state('?chart=canada&week=2026-11-02&rank=5&compare=ca')),'?chart=canada&week=2026-11-02&rank=5');
  assert.equal(state('?chart=constructor').chart,'canada');
  assert.equal(state('?chart=books&country=__proto__').country,'ca');
  assert.equal(state('?chart=books&country=ca&compare=ca').compare,'');
  for(const chart of Object.keys(charts)) {
    const selection=state('?chart='+chart);
    assert.deepEqual(state(query(selection)),selection);
  }
});
test('validate live source, unique entries and links, compare by id',()=>{
  const row={id:'1',title:'Track',url:'https://example.org/'};
  const data={checked:'2026-11-14T08:12:43Z',rows:[row],chart:'songs',country:'ca'};
  assert(validList(data,'songs','ca'));
  assert(!validList(data,'songs','us'));
  assert(!validList({...data,rows:[row,row]},'songs','ca'));
  assert(!validList({...data,rows:[{...row,url:'javascript:alert(1)'}]},'songs','ca'));
  assert.equal(positions([row,{...row,id:'2'}]).get('2'),2);
  markets.it='Italy';
  assert.equal(state('?chart=apps&country=it').country,'it');
  delete markets.it;
});
test('all bundled editions have stable unique IDs, comparable lengths and valid scores',()=>{
  for(const chart of Object.keys(charts).filter(saved)) {
    const {weeks}=JSON.parse(readFileSync(new URL('../web/data/'+chart+'.json',import.meta.url)));
    assert(weeks.length);
    for(const [i,w] of weeks.entries()) {
      if(i) assert(w.start>weeks[i-1].end);
      assert.equal(positions(w.rows).size,w.rows.length);
      assert(w.rows.length);
      for (const [j,row] of w.rows.entries()) {
        assert(row.title && row.url.startsWith('https://'));
        if(j) assert(row.value<=w.rows[j-1].value);
        if(chart==='canada') {
          assert.equal(row.days.length,7);
          assert.equal(row.value,row.days.reduce((n,s)=>n+s,0));
        }
      }
    }
  }
});
test('first appearances differ from returns, archive results keep the original rank',()=>{
  assert.equal(change(6,undefined,true)[0],'Back');
  assert.equal(change(6,undefined,false)[0],'New');
  const data=[{rows:[{title:'Another'},{title:'Émilie'}]},{rows:[{title:'Émilie'}]}];
  assert.deepEqual(searchWeeks(data,' émilie ').map(h=>h.rank),[1,2]);
  assert.deepEqual(searchWeeks(data,'  '),[]);
});
