import test from 'node:test';
import assert from 'node:assert/strict';
import {checkedRPM,rpmURL,singles} from '../web/rpm.mjs';

const rows=[
  ['1975-06-28','Sun','A & B',[]],
  ['1975-07-05','Sun','A',[]],
  ['1975-07-12','Sun','A',[]],
  ['1980-01-12','L’été','André',[]],
];
test('Group each printed credit separately and link only matching dates',()=>{
  assert.deepEqual(singles(rows,'sun'),[
    {title:'Sun',artist:'A',dates:['1975-07-12','1975-07-05']},
    {title:'Sun',artist:'A & B',dates:['1975-06-28']},
  ]);
  assert.deepEqual(singles(rows,'1975-07-05')[0].dates,['1975-07-05']);
  assert.equal(singles(rows,'andre lete').length,1);
  assert.equal(singles(rows,'a',true).length,1);
  assert.equal(singles(rows,'Andre',true).length,0);
  assert.equal(singles(rows,'A & B',true)[0].artist,'A & B');
  assert.equal(rpmURL(rows[0][0]),'https://coolcode.ca/charttimemachine/#date=1975-06-28');
});
test('Check the fixed index for truncation, duplicate or invalid dates and blank credits',()=>{
  const data=Array.from({length:1889},(_,i)=>[
    new Date(Date.parse('1964-06-22')+i*7*86400000).toISOString().slice(0,10),'Title','Artist',[],
  ]);
  data.at(-1)[0]='2000-11-06';
  assert.equal(checkedRPM(data),data);
  assert.throws(()=>checkedRPM(data.slice(0,-1)));
  for(const row of [data[0], ['1964-06-31','Title','Artist'],['1964-06-29','Title',' ']]) {
    data[1]=row;
    assert.throws(()=>checkedRPM(data));
  }
});
