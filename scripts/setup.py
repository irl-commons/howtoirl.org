"""The home page cards and setup answers, from content/setup.yaml and the IRL Commons catalogue.

Blocks pick services by their catalogue fields; lines use the catalogue description unless the
block has a note for that service. `problems()` lists everything that should stop a build."""
import html, json, re, subprocess, pathlib, sys

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'shared'))
import render as r
from addresses import address
sys.path.insert(0, str(ROOT / 'scripts'))

KEYS = ('id', 'class', 'kind', 'role', 'hosting', 'part', 'platforms', 'tags')
LIST_FIELDS = {'part', 'platforms', 'tags'}


def load_yaml(path: pathlib.Path) -> dict:
    """Parsed with the `yaml` npm package, so the build needs no Python packages."""
    out = subprocess.run(['node', '--input-type=module', '-e',
                          'import {parse} from "yaml"; import {readFileSync} from "node:fs";'
                          'process.stdout.write(JSON.stringify(parse(readFileSync(process.argv[1], "utf8"))))', str(path)],
                         cwd=ROOT, check=True, capture_output=True, text=True)
    return json.loads(out.stdout)


def allowed_values(schema: dict, services: list[dict]) -> dict[str, set]:
    """What each select key may say: the enums in the published JSON Schema, and the service ids."""
    props = schema['properties']['services']['items']['properties']
    def enum(p):
        p = props[p]
        p = p.get('items', p)
        for alt in p.get('anyOf', [p]):
            if 'enum' in alt:
                return set(alt['enum'])
        return set()
    allowed = {k: enum(k) for k in KEYS if k != 'id'}
    allowed['id'] = {s['id'] for s in services}
    return allowed


def as_list(v) -> list:
    return v if isinstance(v, list) else [v]


def fits(s: dict, match: dict) -> bool:
    for k, want in match.items():
        want = as_list(want)
        have = s.get(k)
        if k in LIST_FIELDS:
            if not set(want) & set(have):
                return False
        elif have not in want:
            return False
    return True


def shown(setup: dict, services: list[dict]) -> list[dict]:
    """The catalogue without the services `hold_back` keeps off this page."""
    held = setup.get('hold_back') or {}
    return [s for s in services if s['id'] not in held]


def selected(block: dict, services: list[dict]) -> list[dict]:
    return r.by_name(s for s in services if any(fits(s, m) for m in block.get('select', [])))


def problems(setup: dict, services: list[dict], allowed: dict[str, set]) -> list[str]:
    out = []
    known = {s['id'] for s in services}
    for sid, why in (setup.get('hold_back') or {}).items():
        if sid not in known:
            out.append(f'hold_back: "{sid}" is no service in IRL Commons')
        if not str(why or '').strip():
            out.append(f'hold_back: "{sid}" needs the reason it is held back')
    services = shown(setup, services)
    by_id = {s['id']: s for s in services}
    tagged_home: dict[tuple[str, str], bool] = {}
    ids = {a['id'] for a in setup['answers']}
    for g in setup['groups']:
        for c in g['cards']:
            if 'to' in c and c['to'] not in ids:
                out.append(f'card "{c["title"]}": no answer #{c["to"]}')
    issues = [c.get('to') for g in setup['groups'] if g['id'] == 'fix' for c in g['cards']]
    if sorted(issues) != sorted(a['id'] for a in setup['answers'] if a.get('dir') == 'fix'):
        out.append('The Fix group needs exactly one link for each problem')
    for a in setup['answers']:
        keys = [key for key, _ in checklist_items(a)]
        if len(set(keys)) != len(keys) or any(not re.fullmatch(r'[a-z0-9-]+', k) for k in keys):
            out.append(f'#{a["id"]}: invalid or repeated checklist id')
        back = a.get('back')
        if isinstance(back, dict) and not back.get('href') and back.get('to') not in ids:
            out.append(f'#{a["id"]}: back link to #{back.get("to")}, which is no answer')
        elif back is not None and not isinstance(back, dict) and back != 'history':
            out.append(f'#{a["id"]}: back is "{back}" (use history or {{to: <answer id>, label: ...}})')
        for c in a.get('choices', []):
            if c['to'] not in ids:
                out.append(f'#{a["id"]}: choice "{c["title"]}": no answer #{c["to"]}')
        anchors = {b['anchor'] for b in a.get('blocks', []) if b.get('anchor')}
        for x in a.get('sources', []):
            if not str(x.get('url', '')).startswith('https://') or not x.get('label'):
                out.append(f'#{a["id"]}: a source needs a label and an https:// url')
        if a.get('dir') is not None and not re.fullmatch(r'[a-z0-9-]+', str(a['dir'])):
            out.append(f'#{a["id"]}: dir "{a["dir"]}" (a folder name: lowercase letters, digits and dashes)')
        if a.get('layout') == 'branches':
            if a.get('dir') != 'fix' or len(a.get('blocks', [])) != 2:
                out.append(f'#{a["id"]}: branches needs a fix with two alternatives')
        elif a.get('layout') not in (None, 'steps'):
            out.append(f'#{a["id"]}: layout "{a["layout"]}" (use steps, branches for a fix, or leave it out)')
        for b in a.get('blocks', []):
            where = f'#{a["id"]} "{b["title"]}"'
            if b.get('ordered'):
                if b.get('select'):
                    out.append(f'{where}: an ordered block lists steps only, not services')
                if b.get('before', [''])[0].startswith(WATCH):
                    out.append(f'{where}: starts with a watch-out, which needs a step above it')
            if b.get('lead') and not b.get('select'):
                out.append(f'{where}: a lead line without services to list under it')
            for p in b.get('split', []):
                if p not in PLATFORM_NAMES:
                    out.append(f'{where}: split by "{p}" (use {", ".join(PLATFORM_NAMES)})')
            for c in b.get('choose', []):
                go = c.get('go', {}).get('href', '')
                if go.startswith('#') and go[1:] not in anchors:
                    out.append(f'{where}: "{c["title"]}" jumps to {go}, which no block of this answer has as its anchor')
            for m in b.get('select', []):
                for k, v in m.items():
                    if k not in KEYS:
                        out.append(f'{where}: unknown field "{k}" (use {", ".join(KEYS)})')
                        continue
                    for x in as_list(v):
                        if x not in allowed[k]:
                            out.append(f'{where}: {k} "{x}" is not in IRL Commons')
            picked = selected(b, services)
            picked_ids = {s['id'] for s in picked}
            for platform, sid in b.get('examples', {}).items():
                if platform not in b.get('split', []) or sid not in picked_ids or platform not in by_id[sid]['platforms']:
                    out.append(f'{where}: example "{sid}" is not in the {platform} list')
                if not b.get('notes', {}).get(sid):
                    out.append(f'{where}: example "{sid}" needs a short note')
            for sid in b.get('notes', {}):
                if sid not in picked_ids:
                    out.append(f'{where}: note for "{sid}", which this block no longer selects')
            if b.get('select') and not picked:
                out.append(f'{where}: selects no service')
            for m in b.get('select', []):
                for t in as_list(m.get('tags', [])):
                    for s in picked:
                        if t in s['tags'] and fits(s, m):
                            tagged_home[(s['id'], t)] = True
    for s in services:
        for t in s['tags']:
            if (s['id'], t) not in tagged_home:
                out.append(f'{s["name"]} ({s["id"]}) is tagged {t}, but no block that selects by {t} shows it')
    for text in texts(setup):
        for sid in re.findall(r'\{([a-z0-9-]+)\}', text):
            if sid in (setup.get('hold_back') or {}):
                out.append(f'{{{sid}}}: held back in hold_back, so it can\'t be linked')
            elif sid not in by_id:
                out.append(f'{{{sid}}}: no such service in IRL Commons')
    return out


def checklist_items(answer: dict):
    for i, entry in enumerate(answer.get('checklist', [])):
        if isinstance(entry, str):
            yield str(i), entry
        else:
            yield entry['id'], entry['text']


def texts(setup: dict):
    def check_texts(check):
        yield check['text']
        for child in check.get('choices', {}).values():
            yield from check_texts(child)

    for a in setup['answers']:
        if 'check' in a:
            yield from check_texts(a['check'])
        yield from a.get('before', [])
        yield from a.get('after', [])
        for b in a.get('blocks', []):
            if b.get('pre'):
                yield b['pre']
            yield from b.get('before', [])
            yield from b.get('after', [])
            yield from b.get('also', [])
            if b.get('lead'):
                yield b['lead']
            yield from b.get('notes', {}).values()
            for c in b.get('choose', []):
                yield c['text']
                yield from c.get('items', [])
        for _, line in checklist_items(a):
            yield line


def link_services(text: str, by_id: dict) -> str:
    def one(m):
        s = by_id[m[1]]
        url = r.SITE_HOME[s['id']][0] if s['id'] in r.SITE_HOME else s['url']
        return f'<a href="{html.escape(url)}">{html.escape(s["name"], quote=False)}</a>'
    return re.sub(r'\{([a-z0-9-]+)\}', one, text)


def esc(t: str) -> str:
    return html.escape(t, quote=False)


def card(c: dict) -> str:
    href = c.get('href') or page(c['to'])
    sub = f'<span>{esc(c["text"])}</span>' if c.get('text') else ''
    ill = illustration(c['icon'], 112) if c.get('icon') else ''
    return (f'<li><a href="{href}">{ill}'
            f'<strong>{esc(c["title"])}</strong>{sub}</a></li>')


SITE = 'https://howtoirl.org/'


# Answers that live in a folder, by id: `dir: fix` puts an answer at fix/<id>.html. Filled by folders().
DIRS: dict[str, str] = {}


def folders(setup: dict) -> None:
    DIRS.clear()
    DIRS.update({a['id']: a['dir'] for a in setup['answers'] if a.get('dir')})


def page(aid: str) -> str:
    """Each answer is a page of its own, at the answer's id: the file `<id>.html`, served at `/<id>`, or
    `<dir>/<id>.html` when the answer has a `dir`."""
    return f'{DIRS[aid]}/{aid}.html' if aid in DIRS else f'{aid}.html'


def back_link(a: dict) -> str:
    """The one way back from an answer, at the top, named after where it goes.

    `back: history` returns to the previous page through site.js and falls back to the cards. `back: {href: fix.html,
    label: ...}` goes to a page that is no answer."""
    back = a.get('back')
    if back == 'history':
        href, label, extra = 'index.html', 'Back', ' data-back="history"'
    elif back:
        href, label, extra = back.get('href') or page(back['to']), back['label'], ''
    else:
        href, label, extra = 'index.html', 'All starting points', ''
    return f'<p class="go-back"><a href="{href}"{extra}><span aria-hidden="true">←</span>{esc(label)}</a></p>'


def answer_toolbar(a: dict) -> str:
    """Keep the share address available even without clipboard access."""
    back = a['back']
    href = page(a['id'])
    return (f'<div class="answer-toolbar">'
            f'<a href="{back["href"]}">{ui_icon("arrow-left")}{esc(back["label"])}</a>'
            f'<button type="button" class="copy-link" data-copy="{SITE}{address(href)}" hidden>'
            f'{ui_icon("link-2")}<span>Copy link</span></button>'
            f'<a class="send-link" href="{href}">Link to send</a></div>')


def line(s: dict, note: str | None, by_id: dict) -> str:
    url = r.SITE_HOME[s['id']][0] if s['id'] in r.SITE_HOME else s['url']
    name = f'<a href="{html.escape(url)}">{esc(s["name"])}</a>'
    if note is not None:
        note = link_services(note, by_id)
        return f'<li>{name}{note}</li>' if note.startswith(("'s", ' ')) else f'<li>{name}: {note}</li>'
    lead = r.first_sentence(s['description'])[0]
    tag = f' <span class="tag">{esc(s["status"][0].upper() + s["status"][1:])}</span>' if s['status'] else ''
    return f'<li>{name}: {esc(lead)}{tag}</li>'


WATCH = '! '


def item(text: str, by_id: dict, cls: str = '') -> str:
    """One list line. A line that starts with "! " is a watch-out: an outlined "!" mark, read out as "Watch out:"."""
    if text.startswith(WATCH):
        return f'<li class="w"><span class="vh">Watch out: </span>{link_services(text[len(WATCH):], by_id)}</li>'
    attr = f' class="{cls}"' if cls else ''
    return f'<li{attr}>{link_services(text, by_id)}</li>'


def item_list(lines: list[str], tag: str = 'ul', mix: bool = False) -> str:
    """Lists that mix tips and watch-outs, and all lists in a step-by-step answer, use the dot and "!" marks."""
    if not lines:
        return ''
    cls = 'picks mix' if mix or any('class="w"' in li for li in lines) else 'picks'
    body = '\n            '.join(lines)
    return f'<{tag} class="{cls}">\n            {body}\n          </{tag}>'


def block_items(b: dict, picked: list[dict], by_id: dict) -> list[str]:
    notes = b.get('notes', {})
    out = [item(t, by_id, 'plain') for t in b.get('before', [])]
    services = [line(s, notes.get(s['id']), by_id) for s in picked]
    if b.get('lead') and services:
        inner = '\n              '.join(services)
        out.append(f'<li class="plain">{link_services(b["lead"], by_id)}\n            <ul class="picks mix">\n              {inner}\n            </ul></li>')
    else:
        out += services
    out += [item(t, by_id, 'plain') for t in b.get('also', [])]
    out += [item(t, by_id, 'aside') for t in b.get('after', [])]
    return out


def steps_list(lines: list[str], by_id: dict) -> str:
    """Numbered steps. A "! " watch-out takes no number: it sits in a short list under the step above it,
    so a screen reader hears the steps as one ordered list and each watch-out as part of its step."""
    steps: list[tuple[str, list[str]]] = []
    for t in lines:
        if t.startswith(WATCH) and steps:
            steps[-1][1].append(item(t, by_id))
        else:
            steps.append((link_services(t, by_id), []))
    out = []
    for text, notes in steps:
        sub = ('\n              <ul class="picks mix">\n                ' + '\n                '.join(notes) + '\n              </ul>') if notes else ''
        out.append(f'<li>{text}{sub}</li>')
    return '<ol class="picks steps">\n            ' + '\n            '.join(out) + '\n          </ol>'


PLATFORM_NAMES = {'ios': 'iPhone', 'android': 'Android'}


def split_html(a: dict, b: dict, picked: list[dict], by_id: dict, mix: bool) -> str:
    """One list per phone platform. Without script both show, each under its name; site.js turns the names into
    a two-button switch that starts on the visitor's own platform. Apps for both platforms are in both lists."""
    plats = b['split']
    group = f'{a["id"]}-platform'
    buttons = ''.join(f'<button type="button" data-platform="{p}" aria-pressed="false">{ui_icon("check")}{PLATFORM_NAMES[p]}</button>' for p in plats)
    lists = []
    for p in plats:
        mine = [s for s in picked if p in s['platforms']]
        example = b.get('examples', {}).get(p)
        others = [s for s in mine if s['id'] != example]
        apps = item_list(block_items({**b, 'before': [], 'after': []}, others, by_id), mix=mix)
        if example:
            service = by_id[example]
            name, url = esc(service['name']), html.escape(service['url'])
            if apps:
                apps = (f'<details class="other-apps"><summary>Other {PLATFORM_NAMES[p]} apps {ui_icon("chevron-down")}</summary>'
                        f'{apps}</details>')
            apps = (f'<p><strong>{name}</strong> {link_services(b["notes"][example], by_id)}</p>'
                    f'<div class="app-links"><a class="app-site" href="{url}">{name} website {ui_icon("arrow-up-right")}</a>{apps}</div>')
        lists.append(f'<div class="plat" data-platform="{p}">\n          <h4 id="{a["id"]}-{p}" data-permalink="no">{PLATFORM_NAMES[p]}</h4>\n          '
                     f'{apps}\n          </div>')
    seg = f'<div class="seg" role="group" aria-label="Phone" hidden>{buttons}</div>'
    return f'<div class="plats" id="{group}">\n          {seg}\n          ' + '\n          '.join(lists) + '\n          </div>'


def choose_html(b: dict, by_id: dict) -> str:
    """Option cards side by side (stacked on phones), each with its cost and fit, watch-outs, and a jump link."""
    cards = []
    for c in b['choose']:
        go = c.get('go')
        go = f'\n            <p class="go"><a href="{go["href"]}">{esc(go["label"])}<span aria-hidden="true"> ↓</span></a></p>' if go else ''
        cards.append(f'<li class="opt">\n            <h4>{esc(c["title"])}</h4>\n            <p>{link_services(c["text"], by_id)}</p>\n            '
                     f'{item_list([item(t, by_id) for t in c.get("items", [])], mix=True)}{go}\n          </li>')
    return '<ul class="choose">\n          ' + '\n          '.join(cards) + '\n        </ul>'


def block_body(a: dict, b: dict, services: list[dict], by_id: dict, mix: bool) -> str:
    picked = selected(b, services)
    parts = []
    if b.get('pre'):
        parts.append(f'<p class="pre">{link_services(b["pre"], by_id)}</p>')
    if b.get('choose'):
        parts.append(choose_html(b, by_id))
    if b.get('split'):
        before = [item(t, by_id, 'plain') for t in b.get('before', [])]
        if before:
            parts.append(item_list(before, mix=mix))
        parts.append(split_html(a, b, picked, by_id, mix))
        after = [item(t, by_id, 'aside') for t in b.get('after', [])]
        if after:
            parts.append(item_list(after, mix=mix))
    elif b.get('ordered'):
        parts.append(steps_list(b.get('before', []), by_id))
    else:
        parts.append(item_list(block_items(b, picked, by_id), 'ul', mix))
    return '\n          '.join(p for p in parts if p)


def count_html(b: dict, services: list[dict]) -> str:
    small = b.get('small', '')
    if 'count' in b:
        n = len(selected(b, services))
        one, many = b['count']
        small = f'{n} {one if n == 1 else many}'
    return f'<small>{esc(small)}</small>' if small else ''


def block_html(a: dict, b: dict, first: bool, services: list[dict], by_id: dict) -> str:
    """A collapsible block. The first one is open, and so is any block with `open: true`."""
    is_open = first or b.get('open')
    return (f'<details class="block"{" open" if is_open else ""}><summary><h3>{esc(b["title"])}</h3>{count_html(b, services)}</summary>\n'
            f'          {block_body(a, b, services, by_id, False)}\n        </details>')


def steps_html(a: dict, services: list[dict], by_id: dict) -> str:
    """`layout: steps`: numbered steps, each number once, with `sub: true` blocks as sub-sections of the step before."""
    out, n = [], 0
    for b in a['blocks']:
        anchor = f' id="{b["anchor"]}"' if b.get('anchor') else ''
        if b.get('sub'):
            head = f'<h4 class="sub"{anchor}>{esc(b["title"])}</h4>'
        else:
            n += 1
            head = f'<h3 class="num"{anchor}><span class="n" aria-hidden="true">{n}</span><span class="vh">Step {n}: </span>{esc(b["title"])}</h3>'
        out.append(f'<div class="stepblock{" sub" if b.get("sub") else ""}">\n          {head}\n          {block_body(a, b, services, by_id, True)}\n        </div>')
    return '\n        '.join(out)


SIMS = '<p class="sims-ref"><strong>Picking SIMs?</strong> See <a href="data-plans.html">Data plans and SIMs</a>: upload speed, how much data you need, and the limits behind "unlimited".</p>'


def side_html(a: dict, *, share: bool = True) -> str:
    out = []
    for item in a.get('side', []):
        (k, v), = item.items()
        out.append(SIMS if k == 'sims' else f'<p class="{k}">{v}</p>')
    if share:
        url = SITE + address(page(a['id']))
        out.append(f'<div class="send"><p>Link to send: <a href="{page(a["id"])}">howtoirl.org/<wbr>{address(page(a["id"]))}</a></p>'
                   f'<button type="button" class="copy-link" data-copy="{url}" hidden>Copy link for chat</button></div>')
    return '\n            '.join(out)


def sources_html(a: dict) -> str:
    """The public pages an answer's checks rest on, under the answer, like the Sources on the guide pages."""
    if not a.get('sources'):
        return ''
    links = ', '.join(f'<a href="{html.escape(x["url"])}">{esc(x["label"])}</a>' for x in a['sources'])
    return f'<details class="more fold sources" open><summary>Sources</summary><p class="tip-src">{links}</p></details>'


MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']


def stamp_html(day: str) -> str:
    """When the claims under a heading were last checked against their sources, and where to say one is wrong.
    Only sections with no open finding from the last fact-check carry one."""
    y, m, d = (int(x) for x in str(day)[:10].split('-'))
    return f'<p class="stamp">Checked <time datetime="{y:04}-{m:02}-{d:02}">{d} {MONTHS[m - 1]} {y}</time> · <a href="contact.html">Report a mistake</a></p>'


def stamp_sections(body: str) -> str:
    """A section marked data-checked="YYYY-MM-DD" gets its stamp under its h2; the attribute stays out of the page."""
    def one(m):
        return f'{m[1]}{m[3]}>{m[4]}\n      {stamp_html(m[2])}'
    return re.sub(r'(<section\b[^>]*?) data-checked="([0-9-]+)"([^>]*)>(\s*<h2\b[\s\S]*?</h2>)', one, body)


def checklist_html(a: dict, by_id: dict) -> str:
    """"Before you go live": the answer's own steps as boxes to tick. Ticking works without script; site.js keeps the
    ticks on this device (localStorage), counts them and offers to clear them."""
    if not a.get('checklist'):
        return ''
    aid = a['id']
    items = '\n            '.join(f'<li><label><input type="checkbox" value="{i}" data-nojs-ok> {link_services(t, by_id)}</label></li>'
                                  for i, t in checklist_items(a))
    body = (f'<ul class="golive-list">\n            {items}\n          </ul>\n'
            f'          <p class="golive-note" hidden>Your ticks stay on this device. <button type="button" class="golive-clear">Clear ticks</button></p>')
    if aid == 'one-phone':
        return (f'<details class="golive" id="{aid}-before-you-go-live" data-checklist="{aid}" open>\n'
                f'          <summary id="{aid}-go-h">{ui_icon("list-checks")}Before you go live'
                f'<span class="golive-count" hidden></span>{ui_icon("chevron-down")}</summary>\n'
                f'          <progress aria-label="Pre-stream checklist" hidden></progress>\n'
                f'          {body}\n        </details>')
    return (f'<div class="golive" id="{aid}-before-you-go-live" role="group" aria-labelledby="{aid}-go-h" data-checklist="{aid}">\n'
            f'          <h3 id="{aid}-go-h">Before you go live</h3>\n'
            f'          <p class="golive-count" hidden></p>\n'
            f'          {body}\n        </div>')


def illustration(name: str, size: int) -> str:
    """Keep the same space for the drawing in both themes."""
    attrs = f'width="{size}" height="{size}" loading="lazy" alt=""'
    return (f'<img src="assets/art/{name}.webp" class="day-art" {attrs}>'
            f'<img src="assets/art/{name}-night.webp" class="night-art" {attrs}>')


def phone_html(a: dict, services: list[dict], by_id: dict) -> str:
    """Keep the phone checklist next to the instructions, or above them on small screens."""
    stamp = stamp_html(a['checked']) if a.get('checked') else ''
    return (f'<section class="step result steps" id="one-phone" tabindex="-1" aria-labelledby="one-phone-h">\n'
            f'        {answer_toolbar(a)}\n'
            f'        <div class="result-head">\n'
            f'          <div><h2 id="one-phone-h">{esc(a["title"])}</h2><p class="sum">{a["summary"]}</p></div>\n'
            f'          {illustration(a["icon"], 156)}\n'
            f'        </div>\n'
            f'        <div class="phone-body">\n'
            f'          {checklist_html(a, by_id)}\n'
            f'          <div class="phone-steps">{steps_html(a, services, by_id)}\n'
            f'            {sources_html(a)}\n            {stamp}\n          </div>\n'
            f'          <div class="phone-links">{ui_icon("signal")}{side_html(a, share=False)}</div>\n'
            f'        </div>\n      </section>')


def fix_branches(a: dict, by_id: dict) -> str:
    """A single check splits the diagnosis. Both paths are visible without interaction."""
    cards = []
    for b in a['blocks']:
        go = b['go']
        actions = ''.join(f'<p>{link_services(t, by_id)}</p>' for t in b['before'])
        cards.append(f'<div class="fix-branch">'
                     f'<h4><span>{ui_icon(b["icon"])}</span>{esc(b["title"])}</h4>'
                     f'<p>{link_services(b["pre"], by_id)}</p>'
                     f'<h5>{esc(b["prompt"])}</h5>{actions}'
                     f'<a class="fix-next" href="{go["href"]}">{esc(go["label"])}{ui_icon("arrow-right")}</a></div>')
    return f'<div class="fix-branches"><h3>{a["summary"]}</h3>\n' + '\n'.join(cards) + '</div>'


def guided_check(check: dict, by_id: dict, path: str, key: str = 'check', group: str = '') -> str:
    """Native disclosures keep one answer open per question, even without script.
    Stable ids let a helper link to a specific answer via the site's normal fold handling."""
    if not re.fullmatch(r'[a-z][a-z0-9-]*', key) or (group and not check.get('label')):
        raise ValueError(f'Invalid guided check id or label: {key}')
    name = f' name="{group}"' if group else ''
    body = link_services(check['text'], by_id)
    choices = check.get('choices', {})
    message = check.get('message')
    if bool(choices) == bool(message):
        raise ValueError(f'Expected either more choices or a message for {key}')
    if choices:
        step = ''
        children = ''.join(guided_check(child, by_id, path, child_id, key)
                           for child_id, child in choices.items())
    else:
        # Target the advice inside the disclosure so browsers open it even
        # without script. Both links use the published path, never a query string.
        anchor = f'{key}-step'
        step = f' id="{anchor}"'
        copy = html.escape(f'{message} {SITE}{address(path)}#{anchor}')
        children = (f'<details class="more"><summary>Message for a helper</summary>'
                    f'<p>{esc(message)} <a href="{path}#{anchor}">Link to this step</a></p>'
                    f'<button type="button" class="copy-link" data-copy="{copy}" hidden>'
                    f'<span>Copy message and link</span></button></details>')
    return (f'<details class="more fold" id="{key}"{name}>'
            f'<summary>{esc(check.get("label", "Check one step at a time"))}</summary>'
            f'<p{step}>{body}</p>{children}</details>')


def fix_detail_html(a: dict, services: list[dict], by_id: dict) -> str:
    aid = a['id']
    guided = f'<div class="fix-checks">{guided_check(a["check"], by_id, page(aid))}</div>'
    if a.get('layout') == 'branches':
        # The summary is the question both cards answer. Keep them together.
        summary = ''
        checks = f'{fix_branches(a, by_id)}\n        {guided}'
    else:
        summary = f'<p class="sum">{a["summary"]}</p>'
        checks = f'{guided}\n        <div class="fix-checks">{steps_html(a, services, by_id)}</div>'
    notes = item_list([item(t, by_id) for t in a.get('after', [])], mix=True)
    return f'''<section class="step fix" id="{aid}" tabindex="-1" aria-labelledby="{aid}-h">
        {answer_toolbar(a)}
        <div class="fix-intro">
          <h2 id="{aid}-h">{esc(a["title"])}</h2>
          {summary}
          <div class="fix-phone" aria-hidden="true">
            <div class="fix-screen">
              <img src="assets/art/night.webp" width="312" height="104" alt="">
              <span>LIVE</span>{ui_icon(a["preview"])}
            </div>
            <svg viewBox="0 0 42 46" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round"><path d="M5 24 11 4 M16 29 32 17 M21 41 39 40"/></svg>
          </div>
        </div>
        {checks}
        <div class="fix-follow">
          <h3>Still stuck?</h3>
          <div>
            <p>Follow the stream from camera to viewers, one step at a time.</p>
            <a class="fix-next" href="something-wrong.html">Find where the stream stopped{ui_icon("arrow-right")}</a>
          </div>
        </div>
        {notes}
        <p class="fix-support">{ui_icon("message-circle")}Asking for help? Include your app and its version, phone, network and when the problem started. Crop your stream key out of screenshots.</p>
        {sources_html(a)}
      </section>'''


def answer_html(a: dict, services: list[dict], by_id: dict) -> str:
    if a.get('dir') == 'fix':
        return fix_detail_html(a, services, by_id)
    aid = a['id']
    if aid == 'one-phone':
        return phone_html(a, services, by_id)
    head = (f'<div class="result-head">\n          {illustration(a["icon"], 176)}\n          <div>\n'
            f'            <h2 id="{aid}-h">{esc(a["title"])}</h2>\n            <p class="sum">{a["summary"]}</p>'
            + (f'\n            {stamp_html(a["checked"])}' if a.get('checked') else '') + '\n          </div>\n        </div>')
    if a.get('question'):
        choices = '\n            '.join(card(c) for c in a['choices'])
        hint = f'<p class="hint">{a["hint"]}</p>\n        ' if a.get('hint') else ''
        ask = f'\n          <p class="ask-text">{a["ask_text"]}</p>' if a.get('ask_text') else ''
        body = (f'{hint}{a["extra"].strip()}\n'
                f'        <div class="ask-q">\n          <h3 class="q" id="{aid}-q">{esc(a["ask"])}</h3>{ask}\n'
                f'          <ul class="choices two" aria-labelledby="{aid}-q">\n            {choices}\n          </ul>\n        </div>')
        if a.get('checklist'):
            body += f'\n        <div class="q-check">\n        {checklist_html(a, by_id)}\n        </div>'
        if a.get('side'):
            body += f'\n        <div class="q-side">\n            {side_html(a)}\n        </div>'
        kind = 'question'
    else:
        if a.get('layout') == 'steps':
            blocks = steps_html(a, services, by_id)
        else:
            blocks = '\n        '.join(block_html(a, b, i == 0, services, by_id) for i, b in enumerate(a['blocks']))
        loose = lambda key: item_list([item(t, by_id) for t in a.get(key, [])], mix=True).replace('class="picks mix"', f'class="picks mix loose {key}"', 1)
        blocks = '\n        '.join(x for x in (loose('before'), blocks, loose('after'), sources_html(a), checklist_html(a, by_id)) if x)
        body = (f'<div class="result-body">\n          <div class="result-main">\n        {blocks}\n          </div>\n'
                f'          <div class="result-side">\n            {side_html(a)}\n          </div>\n        </div>')
        kind = 'result steps' if a.get('layout') == 'steps' else 'result'
    return (f'<section class="step {kind}" id="{aid}" tabindex="-1" aria-labelledby="{aid}-h">\n        {back_link(a)}\n'
            f'        {head}\n        {body}\n      </section>')


def relink(body: str, aid: str, owner: dict[str, str]) -> str:
    """Answers link to each other by id ("#receiver"). On a page of its own, a link to another answer, or to an
    anchor inside one, goes to that page; an anchor on this answer's own page stays a fragment."""
    def one(m):
        target = m[1]
        home = owner.get(target)
        if home is None or home == aid and target != aid:
            return m[0]
        return f'href="{page(home)}{"" if target == home else "#" + target}"'
    return re.sub(r'href="#([A-Za-z0-9_-]+)"', one, body)


def headings_up(body: str) -> str:
    """On its own page the answer's title is the h1, so every heading in it moves up one level."""
    return re.sub(r'<(/?)h([2-5])\b', lambda m: f'<{m[1]}h{int(m[2]) - 1}', body)


def owners(setup: dict) -> dict[str, str]:
    """Which answer each id belongs to: the answer ids, and the anchors of their blocks."""
    out = {}
    for a in setup['answers']:
        out[a['id']] = a['id']
        for b in a.get('blocks', []):
            if b.get('anchor'):
                out[b['anchor']] = a['id']
    return out


def moved_html(setup: dict) -> str:
    """Old links to an answer on the home page (howtoirl.org/#second-network) still land: site.js forwards them to
    the answer's page, and without script the fragment shows a line that links there."""
    lines = [f'<p class="moved" id="{i}">This answer has its own page now: <a href="{page(a)}{"" if i == a else "#" + i}">'
             f'{esc(next(x["title"] for x in setup["answers"] if x["id"] == a))}</a></p>' for i, a in owners(setup).items()]
    return '<div class="moved-list">\n        ' + '\n        '.join(lines) + '\n      </div>'


def answer_page(a: dict, setup: dict, services: list[dict], by_id: dict) -> str:
    body = headings_up(relink(answer_html(a, services, by_id), a['id'], owners(setup)))
    return (f'<div class="wrap page fits-page answer-page">\n  <div class="parts">\n    <div class="flow">\n      '
            f'{body}\n    </div>\n  </div>\n</div>\n')


def answer_pages(setup: dict, services: list[dict]) -> dict[str, str]:
    services = shown(setup, services)
    by_id = {s['id']: s for s in services}
    return {page(a['id']): answer_page(a, setup, services, by_id) for a in setup['answers']}


def plain_text(t: str) -> str:
    return html.unescape(re.sub(r'<[^>]+>', '', t))


def ui_icon(name: str) -> str:
    return f'<svg class="ui-icon ui-{name}" aria-hidden="true"><use href="/assets/icons.svg#ui-{name}"/></svg>'


def phone_links() -> str:
    return (f'<a class="phone-cta" href="one-phone.html">Set up your phone {ui_icon("arrow-right")}</a>'
            f'<a class="check-link" href="one-phone.html#one-phone-before-you-go-live">{ui_icon("list-checks")}'
            '<span><span class="check-prefix">Pre-stream </span>checklist</span></a>')


def symptoms_html(cards: list[dict], share: bool) -> str:
    rows = []
    for c in cards:
        href = page(c['to'])
        copy = ''
        if share:
            label = html.escape('Copy link for ' + c['title'])
            copy = (f'<button type="button" class="copy-link" data-copy="{SITE}{address(href)}" '
                    f'aria-label="{label}" title="Copy link" hidden>{ui_icon("link-2")}<span>Copy</span></button>')
        rows.append(f'<li><a href="{href}">{ui_icon(c["glyph"])}{esc(c["title"])}'
                    f'{ui_icon("chevron-right")}</a>{copy}</li>')
    return '<ul class="symptoms">' + '\n'.join(rows) + '</ul>'


def improve_html(group: dict, home: bool) -> str:
    cards = []
    for c in group['cards']:
        art = illustration(c['art'], 112) if home else ui_icon(c['glyph'])
        cards.append(f'<li><a href="{page(c["to"])}">{art}<span><strong>{esc(c["title"])}{ui_icon("arrow-right")}</strong>'
                     f'{esc(c["text"])}</span></a></li>')
    return (f'<section class="improve" aria-labelledby="improve">\n'
            f'  <div class="hub-heading"><h2 id="improve" data-permalink="no">{esc(group["title"])}</h2>'
            f'<a class="hub-link" href="help.html#guides">All guides {ui_icon("arrow-right")}</a></div>\n'
            f'  <ul class="setup-guides">{"".join(cards)}</ul>\n</section>')


def learn_html(cards: list[dict]) -> str:
    rows = []
    for c in cards:
        href = c.get('href') or page(c['to'])
        rows.append(f'<li><a href="{href}">{esc(c["title"])}{ui_icon("arrow-right")}</a></li>')
    # Preserve the old SIMs bookmark.
    return '<ul id="sims">' + '\n'.join(rows) + '</ul>'


def fill(body: str, setup: dict, *, home: bool) -> str:
    body = re.sub(r'<!--art:([a-z0-9-]+)-->', lambda m: illustration(m[1], 84), body)
    if '<!--setup:' not in body:
        return body
    groups = {g['id']: g for g in setup['groups']}
    slots = {
        'phone-links': phone_links,
        # Home keeps the first four, which streamers ask about most. Fix lists them all.
        'symptoms': lambda: symptoms_html(groups['fix']['cards'][:4] if home else groups['fix']['cards'], share=not home),
        'improve': lambda: improve_html(groups['improve'], home),
        'learn': lambda: learn_html(groups['learn']['cards']),
        'answers': lambda: moved_html(setup),
    }
    return re.sub(r'<!--setup:([a-z-]+)-->', lambda m: slots[m[1]](), body)


# The site's own pages in Help's Guides tab, in this order, each with the part colour of its topic.
HELP_PAGES = {'one-phone': 'sender', 'second-network': 'connections', 'hybrid': 'tools', 'better-picture': 'sender',
              'several-cameras': 'tools', 'cloud': 'receiver', 'more': 'sender', 'satellite': 'connections', 'receiver': 'receiver',
              'into-obs': 'tools', 'build': 'sender', 'ready-made': 'sender', 'live-not-on-platform': 'tools', 'picture-frozen': 'sender',
              'no-sound-or-alerts': 'tools', 'second-link-idle': 'connections',
              'picture-blocky': 'sender', 'sound-out-of-sync': 'tools', 'stuck-on-brb': 'tools', 'data-plans.html': 'connections', 'why-bonding.html': 'connections',
              'something-wrong.html': 'tools', 'protocols.html': 'receiver', 'power.html': 'sender', 'phone-setup.html': 'connections',
              'action-camera.html': 'sender', 'stream-settings.html': 'sender', 'crowds.html': 'connections', 'chat-and-crew.html': 'tools'}
HELP_SKIP = {'a', 'in', 'one', 'the', 'and', 'to', 'your'}


def help_pages(setup: dict) -> list[dict]:
    """Title, one subtitle line and link for each own page: the home card's line, or the summary's first sentence when
    the card line would only repeat the title."""
    cards = {c.get('to') or c.get('href'): c for g in setup['groups'] for c in g['cards']}
    answers = {a['id']: a for a in setup['answers']}
    out = []
    for key, step in HELP_PAGES.items():
        a, c = answers.get(key, {}), cards.get(key, {})
        title = c['title'] if key.endswith('.html') else a['title']
        sub = c.get('text', '')
        words = set(re.findall(r'[a-z]+', title.lower())) - HELP_SKIP
        if not sub or len(words & set(re.findall(r'[a-z]+', sub.lower()))) >= max(1, len(words) * 0.6):
            summary = html.unescape(re.sub(r'<[^>]+>', '', a.get('summary', '')))
            sub = re.split(r'(?<=[.!?])\s', summary)[0] if summary else ''
        out.append({'id': key.removesuffix('.html'), 'title': title, 'sub': sub, 'step': step,
                    'href': key if key.endswith('.html') else page(key)})
    return out


def help_problems(setup: dict) -> list[str]:
    known = {a['id'] for a in setup['answers']}
    return ([f'answer #{i} has no part colour in HELP_PAGES (scripts/setup.py), so Help\'s Guides tab would miss it' for i in sorted(known - set(HELP_PAGES))]
            + [f'HELP_PAGES names #{i}, which is no answer' for i in sorted(set(k for k in HELP_PAGES if not k.endswith('.html')) - known)])


def check(pkg: pathlib.Path, path: pathlib.Path = ROOT / 'content/setup.yaml') -> tuple[dict, list[str]]:
    services = json.loads((pkg / 'data/services.json').read_text())['services']
    schema = json.loads((pkg / 'schema/json/services.schema.json').read_text())
    setup = load_yaml(path)
    folders(setup)
    return setup, problems(setup, services, allowed_values(schema, services)) + help_problems(setup)


if __name__ == '__main__':
    pkg = ROOT / 'node_modules/@irl-commons/data'
    _, found = check(pkg, pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / 'content/setup.yaml')
    print('\n'.join(found) or 'setup.yaml: ok')
    sys.exit(1 if found else 0)


def answer_meta(setup: dict) -> list[dict]:
    """What each answer page's head needs (src/components/Head.astro): its own title and description. scripts/share.py
    adds its share image. The rest of the page around it is Home's."""
    return [{'name': page(a['id']), 'title': f'{a["title"]} · How to IRL',
             'description': plain_text(a['summary']).strip(), 'share_icon': a['icon'],
             'category': 'fix' if a.get('dir') == 'fix' else 'guide',
             'section': f'{a["dir"]}.html' if a.get('dir') else (
                 'index.html' if a['id'] == 'one-phone' else 'index.html#improve')}
            for a in setup['answers']]
