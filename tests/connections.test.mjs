import assert from 'node:assert/strict';
import test from 'node:test';
import { connections } from '../web/connections.mjs';

const row = {
  id: 'fr.wikipedia:Québec : A+B & C#D',
  title: 'Québec : A+B & C#D',
  subtitle: 'A & B? #2 + C / D',
  url: 'https://invalid.example/',
  days: [4, 8, 2, 8, 5, 1, 0],
};

test('Canada Pulse selects the first best scoring date, even across years', () => {
  const [best] = connections('canada', row, '2026-01-04');
  const url = new URL(best.url);
  assert.equal(url.pathname, '/canadapulse/');
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    date: '2025-12-30', view: 'country', language: 'fr', q: row.title,
  });
  const sunday = connections('canada', { ...row, days: [0,0,0,0,0,0,10] }, '2026-12-13');
  assert.equal(new URL(sunday[0].url).searchParams.get('date'), '2026-12-13');
});

test('no fabricated day or project when data are incomplete', () => {
  for (const days of [[], Array(7).fill(0), [1,2,3,4,5,6,NaN]]) {
    assert.deepEqual(connections('canada', { ...row, days }, '2026-12-13'), []);
  }
  assert.deepEqual(connections('canada', { ...row, id: '//fake.wikipedia:X' }, '2026-12-13'), []);
  assert.deepEqual(connections('canada', row, 'invalid'), []);
  assert.deepEqual(connections('canada', row, '2026-12-14'), []);
});

test('music searches by artist and keeps punctuation inside the query', () => {
  for (const chart of ['artists', 'albums', 'songs', 'recordings', 'releases']) {
    const [artist] = connections(chart, row);
    const url = new URL(artist.url);
    assert.equal(url.pathname, '/cancon-atlas/');
    assert.deepEqual(Object.fromEntries(url.searchParams), { q: chart === 'artists' ? row.title : row.subtitle });
  }
  const url = new URL(connections('albums', row, null, 'jp')[1].url);
  assert.equal(url.pathname, '/setlistatlas/');
  assert.equal(url.search, '');
  assert.ok(url.hash.startsWith('#albums&'));
  assert.deepEqual(Object.fromEntries(new URLSearchParams(url.hash.slice(8))),{artist:row.subtitle,store:'JP'});
  for(const chart of ['artists','albums','songs','recordings','releases']){
    const params=new URLSearchParams(new URL(connections(chart,row)[1].url).hash.slice(8));
    assert.equal(params.get('artist'), chart==='artists'?row.title:row.subtitle);
    assert.equal(params.get('store'),'CA');
  }
  assert.equal(connections('albums',{title:'No credit'}).length,0);
});

test('book links populate title or author locally in Book Graveyard', () => {
  for (const chart of ['books', 'freebooks', 'audiobooks', 'reading']) {
    const [title, author] = connections(chart, row).map(link => new URL(link.url));
    assert.equal(title.pathname, '/bookgraveyard/');
    assert.equal(title.search, '');
    assert.equal(new URLSearchParams(title.hash.slice(1)).get('bookTitle'), row.title);
    assert.equal(new URLSearchParams(author.hash.slice(1)).get('poet'), row.subtitle);
    assert.equal(connections(chart, { title: row.title }).length, 1);
  }
});

test('only supported CoolCode destinations and views are offered', () => {
  for (const chart of ['artists', 'songs', 'albums', 'recordings', 'releases', 'podcasts', 'episodes', 'tv', 'movies', 'canada', 'books']) {
    const links = connections(chart, row, '2026-12-13');
    assert.ok(links.length > 0 && links.length <= 2);
    for (const link of links) assert.equal(new URL(link.url).origin, 'https://coolcode.ca');
  }
  assert.equal(connections('movies', row)[0].url, 'https://coolcode.ca/screenradar/#films');
  assert.equal(connections('episodes', row)[0].url, 'https://coolcode.ca/podcastroute/');
  for (const chart of ['apps', 'paidapps', '__proto__', '//example.org']) assert.deepEqual(connections(chart, row), []);
});
