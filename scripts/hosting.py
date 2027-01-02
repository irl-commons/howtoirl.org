"""The hosting directory (/hosting): content/hosting.yaml as tables in content/hosting.html.

Names and addresses come from IRL Commons; the YAML adds what each service or program does, fact by fact, with the page it
comes from and a quote, and can set another address. The build stops when a fact has no source, or when it finds one of the
usual forms of a price or a partner link. A receiver or hub that IRL Commons adds later doesn't stop it: the page names it
until someone describes it here."""
import datetime
import html
import pathlib
import re
import sys

import setup

PATH = pathlib.Path(__file__).resolve().parents[1] / 'content/hosting.yaml'
TABLES = {'receivers': ('Service', 'hosted-receivers-h'), 'hubs': ('Service', 'hubs-h'), 'own': ('Program', 'run-it-yourself-h')}
# What a table takes: one of these parts in IRL Commons.
PARTS = {'receivers': {'receiver'}, 'hubs': {'platform', 'obs'}, 'own': {'receiver'}}
PARTNER = re.compile(r'[?&#;](?:ref(?:_?(?:id|code)|err?al\w*|errer)?|aff(?:_?id|iliate\w*)?|partner\w*|promo\w*|coupon\w*'
                     r'|\w*clickid|a_aid|fpr|tag|via|utm_\w+)=', re.I)
# An amount and the words around one. "7 hours per month" is a limit, not a price.
PRICE = re.compile(r'[$€£]|\b(?:EUR|USD|GBP|CHF|euros?|dollars?|pounds?|bucks|free (?:of charge|plan|tier|trial))\b'
                   r'|\d\s*(?:/|an?\b|per\b)\s*(?:mo|month|year)\b', re.I)
FACT = {'is', 'page', 'url', 'quote', 'watch'}
esc = html.escape


def plain(url: str) -> bool:
    """A secure address that earns nobody anything."""
    return url.startswith('https://') and not PARTNER.search(url)


def facts(entry: dict) -> list[dict]:
    """Every fact of one service, in the order the page shows them."""
    return [fact for value in entry.values() if isinstance(value, list) for fact in value]


def problems(data: dict, by_id: dict) -> list[str]:
    found, seen, left_out = [], set(), data.get('left_out') or {}
    # One day of slack, because it is already tomorrow somewhere.
    checked, latest = str(data.get('checked') or ''), datetime.date.today() + datetime.timedelta(days=1)
    if not re.fullmatch(r'\d{4}-\d\d-\d\d', checked) or checked > latest.isoformat():
        found.append(f'checked: {checked or "nothing"} is not the day the pages were read, like 2027-01-01')
    entries = [(sid, entry or {}, {*data[t]['columns'], 'notes', 'url'}, t) for t in TABLES for sid, entry in data[t]['services'].items()]
    entries.append((data['switcher']['id'], {'facts': data['switcher']['facts']}, {'facts'}, 'switcher'))
    for sid, entry, fields, where in entries:
        if sid in seen:
            found.append(f'{sid} is listed twice')
        seen.add(sid)
        if sid not in by_id:
            found.append(f'{sid} is not in IRL Commons')
            continue
        link = entry.get('url') or by_id[sid]['url']
        if not plain(link):
            found.append(f'{sid}: {link} is not a plain https address')
        if (by_id[sid]['hosting'] == 'self') != (where == 'own'):
            found.append(f'{sid}: hosting is {by_id[sid]["hosting"]} in IRL Commons, so it does not belong under {where}')
        if where in PARTS and not PARTS[where] & set(by_id[sid]['part']):
            found.append(f'{sid}: part is {", ".join(by_id[sid]["part"])} in IRL Commons, so it does not belong under {where}')
        found += [f'{sid}: unknown field {field}' for field in entry if field not in fields]
        for fact in facts(entry):
            text = fact.get('is', '')
            allowed = FACT if where == 'switcher' else FACT - {'watch'}
            if set(fact) - allowed or not all(isinstance(fact.get(key), str) and fact[key].strip() for key in ('is', 'page', 'url', 'quote')):
                found.append(f'{sid}: a fact needs is, page, url and quote: {text}')
                continue
            if not plain(fact['url']):
                found.append(f'{sid}: {fact["url"]} is not a plain https address')
            if PRICE.search(' '.join((text, fact['page'], fact['quote']))):
                found.append(f'{sid}: no prices here: {text}')
            if len(fact['quote']) > 160:
                found.append(f'{sid}: shorten the quote for: {text}')
    found += [f'left_out: {sid} is on the page' for sid in left_out if sid in seen]
    found += [f'left_out: {sid} is not in IRL Commons' for sid in left_out if sid not in by_id]
    return found + [f'left_out: {sid} needs the reason it is left out' for sid, why in left_out.items() if not str(why or '').strip()]


def waiting(data: dict, by_id: dict) -> str:
    """Names the receivers and hubs of IRL Commons that nobody has described here yet, if there are any."""
    known = {data['switcher']['id'], *(data.get('left_out') or {}), *(sid for t in TABLES for sid in data[t]['services'])}
    new = sorted((s for s in by_id.values() if ('receiver' in s['part'] or s['kind'] == 'hub') and s['id'] not in known), key=lambda s: s['name'].lower())
    named = [(esc(s['name'], quote=False), s['url']) for s in new]
    links = ', '.join(f'<a href="{esc(url)}">{name}</a>' if plain(url) else name for name, url in named)
    return f'<p>Also in <a href="links.html">Apps and services</a>, but not described here yet: {links}.</p>' if new else ''


def cell(entry: dict, field: str) -> str:
    return ' '.join(esc(fact['is'], quote=False) for fact in entry.get(field) or []) or '<span class="unstated">Not stated</span>'


def sources(named: list[tuple[str, dict]]) -> str:
    """One paragraph per service: each page once, with the words its facts rest on."""
    out = []
    for name, entry in named:
        pages: dict[tuple[str, str], list[str]] = {}
        for fact in facts(entry):
            quotes = pages.setdefault((fact['url'], fact['page']), [])
            if fact['quote'] not in quotes:
                quotes.append(fact['quote'])
        listed = ', '.join(f'<a href="{esc(url)}">{esc(page, quote=False)}</a> ({", ".join(chr(34) + esc(q, quote=False) + chr(34) for q in quotes)})'
                           for (url, page), quotes in pages.items())
        out.append(f'<p class="tip-src"><strong>{esc(name, quote=False)}:</strong> {listed}</p>')
    return f'<details class="more fold sources" open><summary>Sources</summary>{"".join(out)}</details>'


def table(data: dict, which: str, by_id: dict) -> str:
    what, label = TABLES[which]
    columns, services = data[which]['columns'], data[which]['services']
    head = ''.join(f'<th scope="col">{esc(title)}</th>' for title in [what, *columns.values()])
    rows = []
    for sid, entry in services.items():
        entry = entry or {}
        url = entry.get('url') or by_id[sid]['url']
        notes = cell(entry, 'notes') if entry.get('notes') else ''
        cells = ''.join(f'<td data-label="{esc(title)}">{cell(entry, field)}</td>' for field, title in columns.items())
        rows.append(f'<tbody id="{sid}"><tr><th scope="rowgroup"{" rowspan=" + chr(34) + "2" + chr(34) if notes else ""}>'
                    f'<a href="{esc(url)}">{esc(by_id[sid]["name"], quote=False)}</a></th>{cells}</tr>'
                    + (f'<tr class="notes"><td colspan="{len(columns)}"><strong>Good to know:</strong> {notes}</td></tr>' if notes else '') + '</tbody>')
    return (f'<table class="ask-table host-table" aria-labelledby="{label}"><thead><tr>{head}</tr></thead>{"".join(rows)}</table>\n'
            + sources([(by_id[sid]['name'], entry or {}) for sid, entry in services.items()]))


def switcher(data: dict, by_id: dict) -> str:
    entry = data['switcher']
    items = ''.join(f'<li{" class=" + chr(34) + "w" + chr(34) if fact.get("watch") else ""}>'
                    + ('<span class="vh">Watch out: </span>' if fact.get('watch') else '') + f'{esc(fact["is"], quote=False)}</li>' for fact in entry['facts'])
    return f'<ul class="bul">{items}</ul>\n' + sources([(by_id[entry['id']]['name'], {'facts': entry['facts']})])


def fill(body: str, services: list[dict]) -> str:
    if '<!--hosting:' not in body:
        return body
    data, by_id = setup.load_yaml(PATH), {s['id']: s for s in services}
    found = problems(data, by_id)
    if found:
        sys.exit('content/hosting.yaml:\n  ' + '\n  '.join(found))
    body = body.replace('<!--hosting:checked-->', data['checked']).replace('<!--hosting:switcher-->', switcher(data, by_id)).replace('<!--hosting:waiting-->', waiting(data, by_id))
    for which in TABLES:
        body = body.replace(f'<!--hosting:{which}-->', table(data, which, by_id))
    return body
