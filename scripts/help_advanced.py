"""Help → Advanced: building blocks in the part boxes, and how the traffic flows (src/scripts/stack-flow.ts).

The switch is a checkbox, so it works without script: the stylesheet hides everything with the class `adv` until it is
ticked. What an app can send or accept is read from IRL Commons (standards.json and the app's own entry) and written on its
row as data-fl="kind:links"; the few exceptions are in links(). src/pages/[...page].astro draws the examples."""
import html
import re
import sys

import render

EXAMPLES = '<!--flow:examples-->'
# The last row of every part box, for something that isn't in the list: what it does in the chain, what its button adds
# and what it is called until it has a name. It needs script, so it stays hidden without.
OWN = {
    'sender': ('send', 'camera or sender', 'Your own camera or sender'),
    'connections': ('leg', 'connection', 'Another connection'),
    'receiver': ('join', 'receiver', 'Your own receiver'),
    'tools': ('mix', 'program or tool', 'Your own program'),
}
# Protocols that carry the video, by the entries in standards.json that show a part speaks them. An SRTLA receiver
# passes plain SRT on, and the two SRT address formats only make sense with SRT.
CARRIES = {
    'srtla': ['srtla'],
    'bond': [],
    'rist': ['rist'],
    'srt': ['srt', 'srtla', 'srt-url', 'srt-streamid'],
    'whip': ['whip'],
    'rtmp': ['enhanced-rtmp'],
    'stats': ['receiver-stats'],
}
# Not in standards.json yet, but on the maker's page named beside it. A line can go once the data package has it.
ALSO = {
    'doink-tv': 'srtla srt',         # doink.tv/developers
    'irl-com-de': 'rtmp',            # irl.com.de/faq
    'irlbox': 'srt',                 # irlbox.com
    'irlhosting': 'rist rtmp',       # irlhosting.com/plans
    'irlplus-bond': 'bond stats',    # bond.irlplus.cloud
    'irlplus-cast': 'bond',          # irlplus.uk/cast
    'irlrelays': 'rtmp',             # irlrelays.com/guides/rtmp-obs
    'irltoolkit': 'srtla srt rtmp',  # kb.irltoolkit.com/cloudobs/0-QuickStart
    'irlwhatever': 'moblink',        # irlwhatever.com
    'liveu-solo': 'srt',             # solohelp.liveu.tv, "How Can I Setup An SRT Destination?"
    'mediamtx': 'rtmp',              # mediamtx.org/docs/kickoff/introduction
    'nodrop': 'srtla srt rtmp',      # nodrop.irl.run
    'obs-studio': 'rist',            # moo-the-cow.github.io/moo-rist-hosting-native, for what OBS can read
    'open-live': 'srt',              # openlive.apps.osaas.io
    'pocketsrt': 'rist bonds',       # github.com/romestylez/pocketSRT
    'simplestreamer': 'rist rtmp',   # irlhosting.com/plans/simplestreamer
    'swae': 'srtla rist srt',        # swae.live/features
    'vivid': 'srt',                  # github.com/thoser666/Vivid
}
BONDS = {'srtla', 'bond', 'rist'}
MARKS = {
    # Take SRTLA in and nothing else, although they pass plain SRT on: srtla_rec.c in BELABOX/srtla, srtla.go in e04/go-irl.
    'only': {'go-irl', 'srtla'},
    # Receivers that can go live on a platform themselves: irl.com.de/faq, mediamtx.org/docs/features/forward.
    'push': {'irl-com-de', 'mediamtx'},
    # Sends SRT from its maker's cloud, which comes with the bonding: solohelp.liveu.tv, "Is SRT Supported on LiveU Solo?"
    'cloud': {'liveu-solo'},
}
ORDER = [*CARRIES, 'bonds', 'own', 'plan', 'receiver', 'scenes', 'guest', 'spare', 'moblink', 'belabox', *MARKS, 'unknown']


def kind(s: dict, uses: dict[str, list[str]]) -> str:
    """What the app does in the chain, from its catalogue fields. Empty: it isn't part of the chain, such as a shop."""
    step, role, part = render.help_step(s), s['role'], s['part']
    if s['class'] == 'store' or not part:
        return ''
    if part == ['platform']:
        return 'platform'
    if s['class'] == 'building-block':
        return 'join'
    if step == 'sender':
        return 'send' if 'sender' in part else 'camera'
    if step == 'connections' and s['class'] != 'bonding':
        # A service that combines connections does it for everything the device sends; the rest add a connection.
        return 'net' if s['hosting'] == 'service' else 'leg'
    if step in ('connections', 'receiver'):
        return 'hub' if 'platform' in part else 'join'
    if role == 'chat-overlays':
        return 'control' if s['id'] in uses['obs-websocket'] else 'chat'
    if role == 'remote-control':
        return 'control' if 'scene-control' in s['tags'] else 'steer'
    if 'scene-control' in s['tags']:
        return 'control'
    return {'obs-studio': 'mix', 'open-live': 'mix', 'obs-irl-source': 'plugin', 'smooth-media-source': 'plugin',
            'vdo-ninja': 'plugin'}.get(s['id'], '')


def links(s: dict, uses: dict[str, list[str]]) -> list[str]:
    does, words = kind(s, uses), set(s['words'])
    found = {name for name, entries in CARRIES.items() if any(s['id'] in uses[e] for e in entries)} | set(ALSO.get(s['id'], '').split())
    if does in ('join', 'hub'):
        # Some receivers are described with SRTLA or a stats URL but aren't in standards.json for it yet.
        found |= {link for word, link in (('srtla', 'srtla'), ('stats-url', 'stats')) if word in words}
    if s['id'] == 'irl-srt-server':
        # It joins nothing itself: an SRTLA receiver runs in front of it ("via srtla_rec" in its README).
        found.discard('srtla')
    elif s['class'] == 'bonding' and not BONDS & found:
        # A service with a bonding protocol of its own.
        found.add('own')
    found |= {mark for mark, apps in MARKS.items() if s['id'] in apps}
    if does == 'mix':
        # OBS sends WHIP to a server; it doesn't take a stream in that way.
        found.discard('whip')
    if does == 'hub' and 'cloud-obs' not in words or does == 'mix' and s['id'] != 'obs-studio':
        # It isn't OBS and has scenes of its own, so tools and add-ons for OBS don't work in it.
        found.add('scenes')
    if s['id'] == 'vdo-ninja':
        # It brings one more camera into OBS. The stream from outside doesn't pass through it.
        found.add('guest')
    if s['id'] in uses['moblink'] and does in ('send', 'leg'):
        # On a spare phone, Moblink needs its other half where the stream is sent: an app that has it, or Moblink Rust.
        found.add('spare' if s['id'] == 'moblink' else 'moblink')
    if does == 'send':
        # Transmitters and apps that bond by themselves, in their maker's own way. Some makers sell it as an extra.
        if not BONDS & found and ('connections' in s['part'] or 'bonding' in words):
            found.add('own' if 'connections' in s['part'] else 'plan')
        # A backpack encoder that speaks RIST uses it to bond. Not every phone app that speaks it does.
        if s['id'] in uses['rist'] and {'bonding', 'backpack'} & words:
            found.add('bonds')
        # These can't go live on a platform themselves: encoders that only send SRTLA, and an app without RTMP.
        if 'srtla' in found and s['class'] in ('hardware', 'parts'):
            found = {'srtla', 'receiver'}
        elif s['id'] == 'pocketsrt':
            found.add('receiver')
        if s['id'] in uses['belabox-cloud-remote']:
            found.add('belabox')
    return [link for link in ORDER if link in found]


def own_row(step: str) -> str:
    does, what, name = OWN[step]
    return (f'<li class="row adv own" data-id="own-{step}" data-st="{step}" data-pl="Not in the list" data-fl="{does}:unknown" data-name="{name}" hidden>'
            f'<span class="tile sm s-{step}" aria-hidden="true">?</span>'
            '<span class="rn"><span class="rn-n" data-own>My own or custom</span><small>Not in the list</small></span>'
            f'<button type="button" class="tog sm" data-t="own-{step}" aria-pressed="false" aria-label="Add my own {what} to my apps" hidden>+</button></li>')


def once(body: str, anchor: str, new: str) -> str:
    if body.count(anchor) != 1:
        sys.exit(f'scripts/help_advanced.py: Help no longer has {anchor!r} exactly once')
    return body.replace(anchor, new)


def add(body: str, services: list[dict], standards: list[dict]) -> str:
    uses = {x['id']: x['service_ids'] for x in standards}
    unknown = [e for e in [*sum(CARRIES.values(), []), 'obs-websocket', 'moblink', 'belabox-cloud-remote'] if e not in uses]
    if unknown:
        sys.exit('scripts/help_advanced.py: not in IRL Commons: ' + ', '.join(unknown))
    by_id = {s['id']: s for s in services}

    # Building blocks a receiver is made of join that box A-Z, out of sight until Advanced is on.
    blocks = {html.escape(s['name'], quote=False).lower(): render.help_row({**s, 'part': ['receiver']}, 0).replace('<li class="row"', '<li class="row adv"', 1)
              for s in services if s['class'] == 'building-block' and 'receiver' in s['part']}
    box = re.search(r'(<section class="part-box" data-st="receiver"[\s\S]*?<ul class="rows">)([\s\S]*?)(</ul></section>)', body)
    if not box:
        sys.exit('scripts/help_advanced.py: Help has no receiver box')
    rows = {re.search(r'<span class="rn-n">([^<]+)</span>', row)[1].lower(): row for row in re.findall(r'<li class="row"[\s\S]*?</li>', box[2])}
    count = f'</span></span> <span class="bn adv"><span class="vh">(and </span>+{len(blocks)}<span class="vh"> building blocks)</span></span></h2>'
    head = once(box[1], '</span></span></h2>', count)
    body = body.replace(box[0], head + ''.join(row for _, row in sorted({**rows, **blocks}.items())) + box[3])

    for step in OWN:
        body = re.sub(rf'(<section class="part-box" data-st="{step}"[\s\S]*?)(</ul></section>)', lambda m: m[1] + own_row(step) + m[2], body, count=1)

    def flow(m):
        does, found = kind(by_id[m[1]], uses), links(by_id[m[1]], uses)
        return f'{m[0]} data-fl="{does}:{" ".join(found)}"'
    body = re.sub(r'<li class="row(?: adv)?" id="app-([a-z0-9-]+)" data-id="[a-z0-9-]+"', flow, body)

    banner = '<div class="banner" id="shared" hidden>'
    body = once(body, banner,
                '<p class="adv-bar"><label><input type="checkbox" role="switch" id="adv" data-nojs-ok aria-describedby="adv-n"> Advanced</label> '
                '<span id="adv-n">Adds building blocks<span class="own" hidden>, your own parts</span> and a drawing of how the traffic flows.</span></p>' + banner)
    results = '<div id="results" hidden></div>'
    return once(body, results,
                '<section class="flow adv" id="flow" aria-labelledby="flow-h"><h2 id="flow-h" data-permalink="no">How the traffic flows</h2>'
                '<p id="flow-hint" hidden>Add your apps below, and this draws the way your video takes.</p>'
                '<div id="flow-mine" hidden></div>'
                f'<details class="more fold" id="flow-examples" open><summary>Three example setups</summary><div class="flow-exs">{EXAMPLES}</div></details>'
                '</section>' + results)
