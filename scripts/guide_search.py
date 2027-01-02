"""One local index for Fix and the site's own rows in Help → Guides."""
import html
import json
import re
from collections import Counter

import category
import render

# Phrases people use before they know the terms in the guides.
HINTS = {
    'fix/no-sound-or-alerts.html': 'audio microphone mic muted silent quiet chat people cannot hear me voice stopped echo music donation tts',
    'fix/picture-frozen.html': 'video image freeze freezing froze stuck stopped not moving still live',
    'fix/second-link-idle.html': 'second phone SIM modem dongle hotspot network idle zero traffic nothing unused',
    'fix/live-not-on-platform.html': 'viewers friends people offline not live phone says live nobody sees it nothing black Twitch YouTube',
    'fix/picture-blocky.html': 'pixelated pixelation blurry walk walking moving blocks artifacts smeared grey bad quality',
    'fix/sound-out-of-sync.html': 'lips desync synced late early delay',
    'fix/stuck-on-brb.html': "BRB scene won't go away switch back NOALBS false",
    'something-wrong.html': 'stream cuts out lag laggy buffering choppy drops stopped disconnected',
    'power.html': 'modem restarts',
    'one-phone.html': 'start first stream beginner not started yet Twitch filming outside',
    'hybrid.html': 'desk and away screen mic muted hear chat phone feed broadcast gaming computer walk outside leave house',
    'more.html': 'phone gives up overheats hot sun shuts down dies battery died empty drains cooler fan',
    'satellite.html': 'no signal at all bars reception Starlink mountains forest sea boat countryside remote nowhere',
    'second-network.html': 'another SIM modem dongle Wi-Fi cellular combine both backup',
    'why-bonding.html': 'full bars reception fast 5G crowd busy festival event city',
    'better-picture.html': 'Sony Canon DSLR dark night quality capture card',
    'several-cameras.html': 'two three multiple second camera angles at once',
    'cloud.html': 'internet router broadband at home went down rent VPS',
    'receiver.html': 'relay server where to send',
    'build.html': 'DIY parts Raspberry Pi make my own',
    'ready-made.html': 'buy rent hire kit complete',
    'action-camera.html': 'GoPro Insta360 Osmo USB webcam video no audio microphone Wi-Fi camera test turn off connect',
    'phone-setup.html': 'two SIMs one iPhone second phone 0% camera switching leave Moblin freezes background Twitch Inspector bitrate picture',
    'data-plans.html': 'GB per hour data usage calculator',
    'into-obs.html': 'phone video feed computer laptop scene switcher stats URL',
    'glossary.html#stats-url': 'scene switcher',
    'stream-settings.html': 'best settings quality 1080p 720p 60fps 30fps kbps Mbps keyframe CBR H.264 encoder',
    'crowds.html': 'concert festival match stadium convention busy venue Wi-Fi no upload full bars',
    'chat-and-crew.html': 'read chat aloud text to speech TTS mod moderator helper remote OBS driving car',
    'tips/do-not-disturb.html': 'phone call rings notification silence focus',
    'tips/put-on-the-wind-cover.html': 'wind noise rumble dead cat windshield outdoors',
    'tips/crop-out-the-stream-key.html': 'screenshot share leaked key secret reset',
    'tips/twitch-disconnect-protection.html': 'stream ended by itself reconnect 90 seconds',
    'tips/watch-the-mic-meter.html': 'chat cannot hear me microphone input',
    'tips/plug-in-before-live.html': 'add power cable while live unplug change battery',
    'tips/clap-sync.html': 'audio delay out of sync lips mouth match voice late early',
    'tips/wave-and-count.html': 'how far behind late lag seconds chat',
    'tips/wipe-the-lens.html': 'blurry smeary foggy glowy dirty fingerprint',
    'tips/twitch-test-mode.html': 'practice rehearse try private nobody watching',
    'tips/power-bank-idle.html': 'switches turns itself off sleep',
}

# Direct a specific question to the relevant part of a long guide. Only
# authored anchors can become destinations. Broader queries open the page.
SECTIONS = {
    'power.html': {'flying': 'plane|flight|airport|luggage|carry', 'cables': 'usb', 'runtime': 'last|size|mah|milliamp|hour'},
    'hybrid.html': {'break': 'brb|break|privacy', 'ending': 'end|finish|ending|stop phone|stop feed|stop streaming|still live'},
    'action-camera.html': {'usb-or-wifi': 'gopro|webcam|usb|sound', 'wifi': 'wifi|hotspot'},
    'phone-setup.html': {'test-where': 'inspector|twitch', 'what-counts': 'sim',
                         'second-alone': 'leave|background|freeze', 'see-shares': 'zero|share'},
    'data-plans.html': {'calculator': 'gb|hour|calculator', 'abroad': 'abroad|country|trip|travel|holiday|esim',
                        'small-print': 'unlimited|slow|throttled', 'use-rules': 'hotspot|tethering|modem',
                        'maps': 'coverage|map'},
    'one-phone.html': {'one-phone-ios': 'iphone|ipad', 'one-phone-android': 'android'},
    'something-wrong.html': {'show-something': 'tunnel|brb|show', 'ask-for-help': 'ask|write',
                             'drops': 'pixelated|blocky|stutter|walk|move'},
    'why-bonding.html': {'shared-cell': 'crowd|crowded|busy|event|festival'},
    'chat-and-crew.html': {'hear-chat': 'aloud|tts|speech', 'driving': 'driving|car', 'remote-obs': 'remote|tailscale'},
    'protocols.html': {'latency': 'latency'},
}


def section_attr(name: str) -> str:
    if name not in SECTIONS:
        return ''
    return f' data-sections="{html.escape(json.dumps(SECTIONS[name]))}"'


# Tag pages with instructions for an app, not every passing mention.
APPS = {
    'one-phone.html': ['moblin', 'irl-pro'],
    'phone-setup.html': ['moblin'],
    'hybrid.html': ['obs-studio'],
    'into-obs.html': ['obs-studio'],
    'fix/no-sound-or-alerts.html': ['moblin', 'obs-studio'],
    'fix/second-link-idle.html': ['moblin'],
    'fix/picture-frozen.html': ['obs-studio'],
    'fix/sound-out-of-sync.html': ['moblin', 'obs-studio'],
    'chat-and-crew.html': ['moblin', 'obs-studio'],
    'tips/watch-the-mic-meter.html': ['moblin'],
}

# Other words for terms the guides use: a page with the term on the left in its search text is also found by the
# words on the right. Phrases that only fit one page belong in HINTS. The build stops when no page has a term.
SYNONYMS = {
    'abroad': 'travel trip holiday vacation foreign overseas',
    'backpack': 'bag rucksack',
    'flight': 'plane airplane airport luggage carry',
    'gb': 'gig gigs gigabytes allowance',
    'mobile data': 'cellular 4g 5g lte',
    'mobile network': 'cellular carrier provider 4g 5g lte',
    'plan': 'carrier provider contract prepaid',
    'power bank': 'battery pack charger portable',
    'private test': 'practice rehearse',
    'spare phone': 'old extra another',
}


def topics(pages: list[dict], groups: list[dict], rendered: dict, services: list[dict]) -> dict[str, str]:
    """Collect headings and card labels at build time. Keep sources and navigation out."""
    labels = {c.get('href') or c['to'] + '.html': c['title'] + ' ' + c.get('text', '')
              for g in groups for c in g['cards']}
    apps = {s['id']: s['name'] for s in render.help_apps(services)}
    result, used = {}, set()
    for p in pages:
        name = p['name']
        if not category.of(name, p):
            continue
        for anchor in SECTIONS.get(name, {}):
            if f'id="{anchor}"' not in rendered[name]:
                raise ValueError(f'Search target {name}#{anchor} is missing')
        headings = re.findall(r'<h[234]\b[^>]*>(.*?)</h[234]>', rendered[name], re.S)
        text = html.unescape(re.sub('<[^>]*>', ' ', ' '.join(h for h in headings if h != 'Still stuck?')))
        terms = ' '.join([p['description'], labels.get(name.removeprefix('fix/'), ''),
                          HINTS.get(name, ''), *SECTIONS.get(name, {}).values(), *(apps[key] for key in APPS.get(name, [])), text])
        terms = terms.lower().replace('|', ' ')
        found = [term for term in SYNONYMS if re.search(rf'\b{re.escape(term)}\b', terms)]
        used.update(found)
        result[name] = ' '.join(dict.fromkeys(' '.join([terms, *(SYNONYMS[term] for term in found)]).split()))
    if unused := sorted(SYNONYMS.keys() - used):
        raise ValueError(f'No page uses these terms with synonyms: {", ".join(unused)}')
    return result


def help_index(body: str, pages: list[dict], keywords: dict) -> str:
    """Enrich the site's rows without changing the shared catalogue renderer."""
    counts = Counter()
    for page in pages:
        href = page['href']
        apps = APPS.get(href, [])
        counts.update(apps)
        row = render.help_own_html(page)
        enhanced = row.replace('data-c=""', f'data-c="{" ".join(apps)}" data-search="{html.escape(keywords[href])}"{section_attr(href)}')
        body = body.replace(row, enhanced)
    def count(m):
        total = int(m[2]) + counts[m[1]]
        return f'data-g="{m[1]}">{total} guide{"s" if total != 1 else ""}'
    return re.sub(r'data-g="([^"]+)">(\d+) guides?', count, body)


def index(pages: list[dict], words: list[dict], services: list[dict], topics: dict) -> str:
    rows = []

    def add(href: str, title: str, kind: str, keywords: str) -> None:
        rows.append(f'<li{section_attr(href)} data-search="{html.escape(keywords)}"><a href="{html.escape(href)}">'
                    f'<span>{html.escape(title, quote=False)}</span><small>{kind}</small></a></li>')

    for p in pages:
        name = p['name']
        cat = category.of(name, p)
        if cat:
            add(name, p['title'].removesuffix(' · How to IRL'), category.LABELS[cat], topics[name])
    for s in render.help_apps(services):
        keywords = ' '.join([render.ROLE_CHIP[s['role']], *render.help_platforms(s)])
        add('help.html#app-' + s['id'], s['name'], 'App help', keywords)
    for w in words:
        href = 'glossary.html#' + w['id']
        add(href, w['term'], 'Glossary', ' '.join([*render.word_names(w)[1:], HINTS.get(href, '')]))
    return '\n'.join(rows)
