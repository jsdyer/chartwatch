"""Test a project-path build on desktop and mobile. No external traffic in CI."""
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
    if parts.path.startswith('/assets/'):
        return route.fulfill(body='', content_type='text/javascript')
    if parts.path != '/api/chartwatch/list':
        return route.abort()
    params = parse_qs(parts.query)
    key, country = params['chart'][0], params['country'][0]
    headers = {'Access-Control-Allow-Origin': '*'}
    if country == 'gb':
        return route.fulfill(status=504, headers=headers, json={})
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
    page.get_by_role('link', name='Artists', exact=True).click()
    page.wait_for_selector('#detail a[href*="musicbrainz.org"]')
    assert not page.locator('.daily').count()
    fits(page)
    page.get_by_role('link', name='Music', exact=True).click()
    page.wait_for_selector('#country')
    page.select_option('#compare','us')
    page.wait_for_selector('#rows .value')
    assert page.locator('#rows .value').first.inner_text() == '#2'
    assert '2 of 3' in page.inner_text('#coverage')
    assert page.locator('#rows script').count() == 0
    fits(page)
    page.select_option('#compare','gb')
    page.wait_for_selector('#retry')
    assert 'Showing Canada' in page.inner_text('#message')
    assert page.locator('.entry').count() == 3
    page.select_option('#country','gb')
    page.wait_for_function("document.querySelector('#message').textContent.includes('unavailable right now')")
    assert not page.locator('#results').is_visible()
    page.get_by_role('link',name='Movies & TV').click()
    page.wait_for_selector('#detail h3')
    assert page.is_visible('#credits') and not page.is_visible('#marketBox')
    fits(page)
    page.get_by_role('link',name='Books',exact=True).click()
    page.wait_for_selector('#detail a[href*="bookgraveyard"]')
    page.select_option('#type','books')
    page.wait_for_selector('#country')
    assert page.locator('#country').input_value() == 'ca'
    fits(page)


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
