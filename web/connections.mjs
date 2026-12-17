// Only these CoolCode paths can receive a chart selection. Provider URLs are
// deliberately separate, and searches use the receiving tool's own URL format.
function link(label, path) {
  return { label, url: 'https://coolcode.ca/' + path };
}

function peakDayLink({ id, days }, end) {
  const match = /^(?!www\.)([a-z]{2,3}(?:-[a-z0-9]{1,12})*|simple)\.wikipedia:(.{1,255})$/u.exec(id);
  if (!match || !Array.isArray(days) || days.length !== 7 || !days.every(Number.isFinite)) return [];
  const peak = Math.max(...days);
  const date = new Date(end + 'T00:00:00Z');
  if (peak <= 0 || date.getUTCDay() !== 0 || date.toISOString().slice(0, 10) !== end) return [];

  // The first day sharing the highest score wins. The week ends on Sunday.
  date.setUTCDate(date.getUTCDate() - 6 + days.indexOf(peak));
  const [, language, title] = match;
  const params = new URLSearchParams({
    date: date.toISOString().slice(0, 10), view: 'country', language, q: title,
  });
  return [link('Best day in Canada Pulse', 'canadapulse/?' + params)];
}

export function connections(chart, row, end, country) {
  const title = row.title?.trim();
  const by = row.subtitle?.trim();
  switch (chart) {
    case 'canada':
      return peakDayLink(row, end);
    case 'artists':
    case 'recordings':
    case 'releases':
    case 'songs':
    case 'albums': {
      const artist = chart === 'artists' ? title : by;
      const links = [];
      if (artist) {
        links.push(link('Search CanCon Atlas for this artist', 'cancon-atlas/?' + new URLSearchParams({ q: artist }) + '#index'));
        if (artist.length <= 150 && !/\p{Cc}/u.test(artist)) {
          const store = /^[a-z]{2}$/i.test(country) ? country.toUpperCase() : 'CA';
          links.push(link('Find albums in Setlist Atlas', 'setlistatlas/#albums&' + new URLSearchParams({artist,store})));
        }
      }
      return links;
    }
    case 'borrowed':
    case 'books':
    case 'freebooks':
    case 'audiobooks':
    case 'reading': {
      const links = [];
      if (title) links.push(link('Title in Book Graveyard', 'bookgraveyard/#' + new URLSearchParams({ bookTitle: title })));
      // Book Graveyard uses "poet" for its author field. Both links only
      // prepare a local form, leaving the Open Library request to the reader.
      if (by) links.push(link('Author in Book Graveyard', 'bookgraveyard/#' + new URLSearchParams({ poet: by })));
      return links;
    }
    case 'podcasts':
    case 'episodes':
      return [link('Podcast Route', 'podcastroute/')];
    case 'movies':
    case 'tv':
      return [
        chart === 'movies' ? link('Canadian films in Screen Radar', 'screenradar/#films') : link('TV in Screen Radar', 'screenradar/'),
        link('Screen Places', 'screenplaces/'),
      ];
    default:
      return [];
  }
}
