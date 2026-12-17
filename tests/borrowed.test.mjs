import test from 'node:test';
import assert from 'node:assert/strict';
import {archiveFor, shelfURL} from '../web/borrowed.mjs';
import {query,state, movement} from '../web/model.mjs';
const shelf={schema:1,checked:'2026-12-01T00:00:00Z',formats:['BOOK','EBOOK','AUDIOBOOK','SOUNDDISC'],books:[
  {id:'a',title:'C',author:'Writer',months:{'2008-02':[10,5,null,null],'2008-03':[20,null,null,null]}},
  {id:'b',title:'A',author:'Author',months:{'2008-02':[10,null,7,null],'2008-03':[1,null,7,null]}}
]};
test('per-format tie order, leap year boundaries, links and movement',()=>{
  const dates=archiveFor(shelf,'BOOK').periods.month;
  assert.equal(dates[0].end,'2008-02-29');
  assert.equal(dates[0].rows[0].id,'b');
  assert.equal(movement(dates,1).get('a'),2);
  assert.equal(dates[1].rows[0].url,'https://coolcode.ca/bookgraveyard/borrow-waves/#book=a&month=2008-03&format=BOOK&span=12');
  assert.equal(archiveFor(shelf,'EBOOK').periods.month.length,1);
  const path='?chart=borrowed&month=2008-03&format=AUDIOBOOK&book=b';
  assert.equal(query(state(path)),path);
  assert.match(shelfURL('b','2008-03','AUDIOBOOK'),/monthly\/\?book=b&month=2008-03&format=AUDIOBOOK$/);
});
test('incomplete or mislabelled datasets fail closed',()=>{
  assert.throws(()=>archiveFor({...shelf,formats:shelf.formats.toReversed()},'BOOK'));
  assert.throws(()=>archiveFor({...shelf,books:[...shelf.books,shelf.books[0]]},'BOOK'));
  assert.throws(()=>archiveFor(shelf,'SOUNDDISC'));
  assert.throws(()=>archiveFor(shelf,'constructor'));
  for(const values of [[1], [0,2,null,null], [1.1,2,null,null], [null,null,null,null]]) {
    const data=structuredClone(shelf);
    data.books[0].months['2008-02']=values;
    assert.throws(()=>archiveFor(data,'BOOK'));
  }
});
