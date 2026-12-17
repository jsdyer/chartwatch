import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {charts, markets, saved, state, query, change, historyFor, movement, positions, validList, searchWeeks, weekLabel, selectWeek,
  editions, availablePeriods, periodLabel, identity, otherPeriods, creditRank} from '../web/model.mjs';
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
  for(const chart of Object.keys(charts).filter(key=>saved(key) && key!=='borrowed')) {
    const archive=JSON.parse(readFileSync(new URL('../web/data/'+chart+'.json',import.meta.url)));
    assert(archive.weeks.length);
    for(const period of availablePeriods(archive)) {
      const dates=editions(archive,period);
      for(const [i,w] of dates.entries()) {
        if(i) assert(w.start>dates[i-1].end);
        assert.equal(positions(w.rows).size,w.rows.length);
        assert(w.rows.length);
        const credits=new Map();
        for(const row of w.rows) credits.set(identity(row),(credits.get(identity(row)) || 0)+1);
        for(const [j,row] of w.rows.entries()) {
          assert(row.title && row.url.startsWith('https://'));
          assert.equal(Boolean(row.ambiguous),credits.get(identity(row))>1);
          if(j) assert(row.value<=w.rows[j-1].value);
          if(chart==='canada') {
            assert.equal(row.days.length,7);
            assert.equal(row.value,row.days.reduce((n,s)=>n+s,0));
          }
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
test('dated music archive links round trip without changing old weekly links',()=>{
  for(const path of [
    '?chart=artists&week=2026-12-07&rank=2',
    '?chart=recordings&period=year&week=2025-01-01&rank=100',
    '?chart=releases&period=half_yearly&week=2026-01-01&rank=15',
  ]) assert.equal(query(state(path)),path);
  for(const path of ['?chart=artists&period=__proto__','?chart=canada&period=year','?chart=songs&period=month']) {
    assert.equal(state(path).period,'week');
  }
  assert.deepEqual(availablePeriods({weeks}),['week']);
  const month={start:'2026-11-01',end:'2026-11-30'};
  assert.equal(periodLabel(month,'month'),'Nov 2026');
  assert.equal(periodLabel({start:'2026-01-01',end:'2026-06-30'},'half_yearly'),'Jan–Jun 2026');
  assert.equal(periodLabel({start:'2026-07-01',end:'2026-09-30'},'quarter'),'Jul–Sep 2026');
  assert.equal(periodLabel({start:'2025-01-01',end:'2025-12-31'},'year'),'2025');
});
test('calendar months compare by consecutive dates, preserving a credit through a cover change',()=>{
  const months=[
    {start:'2024-02-01',end:'2024-02-29',rows:[{id:'x',identity:'a'}]},
    {start:'2024-03-01',end:'2024-03-31',rows:[{id:'y',identity:'a'}]},
    {start:'2024-05-01',end:'2024-05-31',rows:[{id:'y',identity:'a'}]},
  ];
  assert.equal(movement(months,1).get('a'),1);
  assert.equal(historyFor(months,1,'a').run,2);
  assert.equal(movement(months,2),null);
  assert.equal(historyFor(months,2,'a').run,1);
  assert.equal(historyFor(months,2,'a').matches.length,3);
});
test('repeated credits retain source ranks but get no movement or guessed links',()=>{
  const same=[{id:'x',identity:'song',ambiguous:true},{id:'y',identity:'song',ambiguous:true}];
  const single={id:'z',identity:'song'};
  const dates=[
    {start:'2025-01-01',end:'2025-12-31',rows:same},
    {start:'2026-01-01',end:'2026-12-31',rows:[single]},
  ];
  assert.equal(positions(same).get('y'),2);
  assert.equal(change(1,movement(dates,1).get('song'))[0],'—');
  assert.equal(historyFor(dates,1,'song').matches.length,1);
  const archive={weeks:[{rows:same}],periods:{year:dates}};
  assert.deepEqual(otherPeriods(archive,'week',same[0]),[]);
  assert.deepEqual(otherPeriods(archive,'year',single),[]);
  assert.deepEqual(otherPeriods(archive,'month',single),[{period:'year',edition:dates[1],rank:1}]);
});

test('a chart handoff resolves by the complete name and rejects repeated names',()=>{
  const rows=[{title:'A & B'},{title:'Céline Dion'}];
  assert.equal(creditRank(rows,'ce\u0301line dion'),2);
  assert.equal(creditRank(rows,'A'),0);
  assert.equal(creditRank(rows,'Celine Dion'),0);
  assert.equal(creditRank([...rows,{title:'A & B'}],'A & B'),0);
  assert.equal(creditRank([...rows].reverse(),'A & B'),2);
});
