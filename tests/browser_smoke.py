"""Test a project-path build on desktop and mobile. No external traffic in CI."""
from datetime import date, timedelta
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import json
import os
import threading
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
out = ROOT / 'browser-checks'
out.mkdir(exist_ok=True)
weeks = json.loads((ROOT / 'dist/data/canada.json').read_bytes())['weeks']


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def mock(route):
    parts = urlsplit(route.request.url)
    if parts.hostname == '127.0.0.1' and parts.path.startswith('/dist/'):
        return route.continue_()
    if parts.path == '/bookgraveyard/sources/borrowed-pages.json':
        return route.fulfill(json={
            'schema':1,'checked':'2026-10-10T12:00:00Z',
            'formats':['BOOK','EBOOK','AUDIOBOOK','SOUNDDISC'],
            'books':[
                {'id':'one','title':'First title','author':'Example Writer',
                 'months':{'2006-10':[3,None,None,None],'2006-11':[20,1,None,None]}},
                {'id':'two','title':'Second title','author':'Second Writer',
                 'months':{'2006-10':[4,None,None,None],'2006-11':[10,8,None,None]}}]})
    if parts.path == '/charttimemachine/data/charts.json':
        rows = [[str(date(1964,6,22)+timedelta(weeks=i)), 'An older song', 'Example', []] for i in range(1889)]
        rows[-1]=['2000-11-06','Final song','A & B',[]]
        return route.fulfill(json=rows)
    if parts.path.startswith('/assets/'):
        return route.fulfill(body='', content_type='text/javascript')
    if parts.path != '/api/chartwatch/list':
        return route.abort()
    params = parse_qs(parts.query)
    key, country = params['chart'][0], params['country'][0]
    headers = {'Access-Control-Allow-Origin': '*'}
    if country == 'gb':
        return route.fulfill(status=504, headers=headers, json={})
    if key in ('songs','albums'):
        ids = list(map(str, range(1, 51 if country=='fr' else 101)))
        if country=='us':
            ids[:2]=['2','1']
            ids[-1]='200'
    else:
        ids = ['2', '1', '3'] if country == 'us' else ['1', '2', '4']
    return route.fulfill(headers=headers, json={
        'chart': key, 'country': country, 'source': 'https://example.org/',
        'checked': '2026-12-11T00:00:00Z',
        'rows': [{'title': 'Track <script> ' + i, 'id': i, 'subtitle': 'A & B',
                  'url': 'https://example.org/' + i} for i in ids]})


def fits(page):
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')


def check(page, base, width):
    page.set_viewport_size({'width': width, 'height': 900})
    page.goto(base)
    page.wait_for_selector('#detail h3')
    assert page.locator('#detail h3').inner_text() == weeks[-1]['rows'][0]['title']
    assert page.locator('.daily span').count() == 7
    assert page.locator('#week option').count() == len(weeks)
    assert page.locator('.entry').first.bounding_box()['y'] < 800
    assert page.locator('#detail').is_visible()
    fits(page)
    page.screenshot(path=out / f'chart-{width}.png')
    page.locator('#older').click()
    page.wait_for_function("document.querySelector('#week').value === String(document.querySelector('#week').length-2)")
    page.locator('.entry').nth(1).click()
    selected = weeks[-2]['rows'][1]
    assert page.inner_text('#detail h3') == selected['title']
    assert 'rank=2' in page.url and weeks[-2]['start'] in page.url
    assert 'canadapulse/?' in page.locator('#detail .links a').last.get_attribute('href')
    page.reload()
    page.wait_for_selector('#detail h3')
    assert page.inner_text('#detail h3') == selected['title']
    page.fill('#filter', 'missing string 0123456789')
    assert page.locator('#empty').is_visible()
    page.click('#clear')
    page.fill('#filter', selected['title'])
    page.click('#scope')
    assert page.locator('#matches a').count() > 0
    page.click('#scope')
    page.fill('#filter','')
    assert page.locator('.entry').first.is_visible()
    page.click('#latest')
    page.wait_for_function("document.querySelector('#newer').disabled")
    page.get_by_role('link', name='Music archive', exact=True).click()
    page.wait_for_selector('#detail a[href*="musicbrainz.org"]')
    assert not page.locator('.daily').count()
    fits(page)
    assert page.locator('#rows .entry').count()==100
    assert 'Top 100' in page.inner_text('#coverage')
    assert page.locator('#period option').count() == 5
    page.screenshot(path=out / f'archive-{width}.png')
    page.click('#rpm > summary')
    page.fill('#rpmFind','1964-06-22')
    assert page.locator('#rpmHits a').first.get_attribute('href') == 'https://coolcode.ca/charttimemachine/#date=1964-06-22'
    page.fill('#rpmFind','no such song')
    assert 'No matching' in page.inner_text('#rpmCount')
    page.click('#rpmReset')
    assert '1,889' in page.inner_text('#rpmCount')
    page.click('#rpm > summary')
    page.select_option('#type','recordings')
    page.wait_for_function("document.querySelector('#heading').textContent.includes('recordings') && !document.querySelector('#results').hidden")
    assert 'cancon-atlas' in page.locator('#detail .links a').nth(1).get_attribute('href')
    recordings = json.loads((ROOT / 'dist/data/recordings.json').read_bytes())
    latest = recordings['weeks'][-1]['rows']
    duplicates = [i for i, row in enumerate(latest) if row.get('ambiguous')]
    assert page.locator('#rows .duplicate').count() == len(duplicates)
    if duplicates:
        page.locator('.entry').nth(duplicates[0]).click()
        assert 'compare ranks' in page.locator('#detail .movement').inner_text()
        assert not page.locator('#detail .also, #detail .stats').count()
    for period in ('month', 'quarter', 'half_yearly', 'year'):
        page.select_option('#period', period)
        page.wait_for_function('''period => new URLSearchParams(location.search).get("period") === period &&
                               !document.querySelector("#results").hidden''', arg=period)
        expected = recordings['periods'][period][-1]
        assert page.locator('.entry').count() == len(expected['rows'])
        assert page.inner_text('#detail h3') == expected['rows'][0]['title']
        assert expected['start'][:4] in page.inner_text('#detail .kicker')
        fits(page)
    annual = recordings['periods']['year'][-1]
    page.fill('#rankInput','100')
    page.press('#rankInput','Enter')
    page.wait_for_selector('.entry[aria-pressed=true] .rank')
    assert page.inner_text('#detail h3')==annual['rows'][99]['title']
    assert 'rank=100' in page.url and 'period=year' in page.url and annual['start'] in page.url
    assert page.locator('.entry').last.evaluate('b=>b===document.activeElement')
    assert 0 <= page.locator('#detail h3').bounding_box()['y'] < 900
    fits(page)
    page.reload()
    page.wait_for_selector('#detail h3')
    assert page.inner_text('#detail .kicker strong')=='#100'
    page.click('#back')
    assert page.locator('#filter').evaluate('x=>x===document.activeElement')
    page.select_option('#type','releases')
    page.wait_for_function("document.querySelector('#heading').textContent.includes('releases') && !document.querySelector('#results').hidden")
    assert page.locator('#period').input_value()=='year'
    assert 'chart=albums' in page.locator('#switchMusic').get_attribute('href')
    fits(page)
    page.click('#switchMusic')
    page.wait_for_selector('#country')
    assert page.locator('#type').input_value() == 'albums'
    assert 'chart=releases' in page.locator('#switchMusic').get_attribute('href')
    page.get_by_role('link', name='Music', exact=True).click()
    page.wait_for_function("document.querySelector('#type').value === 'songs'")
    page.select_option('#compare','us')
    page.wait_for_selector('#rows .value')
    assert page.locator('#rows .value').first.inner_text() == '#2'
    assert '99 of 100' in page.inner_text('#coverage')
    assert page.locator('#rows script').count() == 0
    fits(page)
    page.click('#detail .rpmJump')
    assert 'credited to A & B' in page.inner_text('#rpmCount')
    assert page.locator('#rpmHits a').first.get_attribute('href').endswith('#date=2000-11-06')
    fits(page)
    page.select_option('#compare','gb')
    page.wait_for_selector('#retry')
    assert 'Showing Canada' in page.inner_text('#message')
    assert page.locator('.entry').count() == 100
    page.select_option('#compare','fr')
    page.wait_for_function("document.querySelector('#message').textContent.includes('Top 50')")
    assert page.locator('.entry').count() == 100
    page.fill('#rankInput','77')
    page.press('#rankInput','Enter')
    assert page.inner_text('#detail h3')=='Track <script> 77'
    assert 'top 50' in page.inner_text('#detail')
    assert 'rank=' not in page.url
    page.click('#back')
    fits(page)

    page.select_option('#country','gb')
    page.wait_for_function("document.querySelector('#message').textContent.includes('unavailable right now')")
    assert not page.locator('#results').is_visible()
    page.get_by_role('link',name='Movies & TV').click()
    page.wait_for_selector('#detail h3')
    assert page.is_visible('#credits') and not page.is_visible('#marketBox')
    fits(page)
    page.get_by_role('link',name='Books',exact=True).click()
    page.wait_for_selector('#detail a[href*="bookgraveyard"]')
    page.select_option('#type','borrowed')
    page.wait_for_selector('#detail a[href*="borrow-waves/monthly"]')
    assert page.inner_text('#detail h3')=='First title'
    assert '20 checkouts' in page.inner_text('#detail')
    assert 'Last month at #2' in page.inner_text('#detail')
    page.locator('.entry').nth(1).click()
    assert 'book=two' in page.url
    page.reload()
    page.wait_for_selector('#detail h3')
    assert page.inner_text('#detail h3')=='Second title'
    assert 'book=two&month=2006-11&format=BOOK' in page.locator('#detail a[href*="monthly"]').get_attribute('href')
    fits(page)
    page.click('#older')
    page.wait_for_function("document.querySelector('#coverage').textContent.includes('Oct 2006')")
    page.select_option('#format','EBOOK')
    page.wait_for_function("document.querySelector('#message').textContent.includes('No records')")
    assert '8 checkouts' in page.inner_text('#detail')
    fits(page)
    page.select_option('#type','books')
    page.wait_for_selector('#country')
    assert page.locator('#country').input_value() == 'ca'
    fits(page)
    artists = json.loads((ROOT/'dist/data/artists.json').read_bytes())['weeks'][-1]
    from urllib.parse import urlencode
    requested=base+'?chart=artists&week='+artists['start']+'&rank=1#'
    selected=next((i,r) for i,r in enumerate(artists['rows'],1) if i>1 and sum(e['title'].lower()==r['title'].lower() for e in artists['rows'])==1)
    page.goto(requested+urlencode({'credit':selected[1]['title']}))
    page.wait_for_selector('#detail h3')
    assert page.inner_text('#detail h3')==selected[1]['title']
    assert page.inner_text('.entry[aria-pressed=true] .rank')==str(selected[0])
    assert '#albums&artist=' in page.locator('#detail a[href*="setlistatlas"]').get_attribute('href')
    page.goto(requested+'credit=missing-credit-987654')
    page.wait_for_selector('#message a')
    assert not page.is_visible('#results')
    page.route('**/charttimemachine/data/charts.json', lambda route: route.fulfill(json=[]))
    page.goto(base+'?chart=artists#rpm')
    page.wait_for_selector('#detail h3')
    page.wait_for_function("document.querySelector('#rpmCount').textContent.includes('couldn’t check')")
    assert page.locator('#rpmFind').is_disabled()
    assert page.locator('#rows .entry').count()==100
    assert not page.locator('.rpmJump').count()


if __name__ == '__main__':
    with ThreadingHTTPServer(('127.0.0.1', 0), partial(Quiet, directory=ROOT)) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(executable_path=os.getenv('CHROME_BIN'))
        try:
            for width in (1280, 390, 320):
                page = browser.new_page(timezone_id='America/Vancouver')
                page.set_default_timeout(6000)
                errors = []
                page.on('pageerror', lambda error: errors.append(str(error)))
                page.route('**/*', mock)
                try:
                    check(page, f'http://127.0.0.1:{server.server_port}/dist/', width)
                    assert not errors, errors
                    print('Browser passed',width)
                except Exception:
                    page.screenshot(path=out / 'failure.png')
                    print('Page errors',errors)
                    raise
                page.close()
        finally:
            browser.close()
            server.shutdown()
