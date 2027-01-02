"""One local index for Fix and the site's own rows in Help → Guides."""
import html
import json
import re
from collections import Counter

import category
import render

# Phrases people use before they know the terms in the guides.
HINTS = {
    'fix/no-sound-or-alerts.html': 'audio microphone mic muted silent chat cannot hear me stopped echo',
    'fix/picture-frozen.html': 'video freeze freezing froze stuck stopped still live',
    'fix/second-link-idle.html': 'second phone SIM network idle zero traffic',
    'fix/live-not-on-platform.html': 'viewers offline not live phone says live nobody sees it Twitch YouTube',
    'fix/picture-blocky.html': 'pixelated pixelation blurry walk walking moving blocks artifacts smeared grey bad quality',
    'fix/sound-out-of-sync.html': 'lips desync synced late early delay',
    'fix/stuck-on-brb.html': "BRB scene won't go away switch back NOALBS false",
    'something-wrong.html': 'stream cuts out lag laggy buffering choppy drops stopped disconnected',
    'power.html': 'modem restarts',
    'one-phone.html': 'start first stream beginner not started yet Twitch',
    'first-backpack.html': 'parts list shopping kit encoder board modems first time DIY assemble',
    'hybrid.html': 'desk and away screen mic muted hear chat phone feed broadcast',
    'more.html': 'phone gives up overheats shuts down battery died',
    'satellite.html': 'no signal at all',
    'multistream.html': 'multistream simulcast restream TikTok portrait 9:16 same time two platforms',
    'action-camera.html': 'GoPro USB webcam video no audio microphone Wi-Fi camera test turn off',
    'filming-in-public.html': 'legal law privacy faces consent police allowed permission driving drone location safety',
    'phone-setup.html': 'two SIMs one iPhone second phone 0% camera switching leave Moblin freezes background Twitch Inspector bitrate picture',
    'bike.html': 'bicycle cycling ride helmet handlebar mount route motorbike',
    'data-plans.html': 'GB per hour data usage calculator',
    'into-obs.html': 'scene switcher stats URL',
    'solo-pro.html': 'liveu solo pro lrt versus vs belabox yolobox teradek alternative compare buy',
    'glossary.html#stats-url': 'scene switcher',
    'stream-settings.html': 'best settings quality 1080p 720p 60fps 30fps kbps Mbps keyframe CBR H.264 encoder HEVC H.265 recording',
    'crowds.html': 'concert festival match stadium convention busy venue Wi-Fi no upload full bars login page captive portal event rules music',
    'chat-and-crew.html': 'read chat aloud text to speech TTS mod moderator helper remote OBS driving car Tailscale alerts crew',
    'tips/do-not-disturb.html': 'phone call rings notification silence focus',
    'tips/put-on-the-wind-cover.html': 'wind noise rumble dead cat windshield outdoors',
    'tips/crop-out-the-stream-key.html': 'screenshot share leaked key secret reset',
    'tips/twitch-disconnect-protection.html': 'stream ended by itself reconnect 90 seconds',
    'tips/watch-the-mic-meter.html': 'chat cannot hear me microphone input',
    'tips/plug-in-before-live.html': 'add power cable while live unplug change battery',
    'tips/clap-sync.html': 'audio delay out of sync',
}

# Direct a specific question to the relevant part of a long guide. Only
# authored anchors can become destinations. Broader queries open the page.
SECTIONS = {
    'hybrid.html': {'break': 'brb|break|privacy', 'ending': 'end|finish|ending|stop phone|stop feed|stop streaming|still live'},
    'action-camera.html': {'usb-or-wifi': 'gopro|webcam|usb|sound', 'wifi': 'wifi|hotspot'},
    'phone-setup.html': {'test-where': 'inspector|twitch', 'what-counts': 'sim',
                         'second-alone': 'leave|background|freeze', 'see-shares': 'zero|share'},
    'chat-and-crew.html': {'hear-chat': 'aloud|tts|speech', 'driving': 'driving|car', 'remote-obs': 'remote|tailscale'},
    'data-plans.html': {'calculator': 'gb|hour|calculator'},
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


def topics(pages: list[dict], groups: list[dict], rendered: dict, services: list[dict]) -> dict[str, str]:
    """Collect headings and card labels at build time. Keep sources and navigation out."""
    labels = {c.get('href') or c['to'] + '.html': c['title'] + ' ' + c.get('text', '')
              for g in groups for c in g['cards']}
    apps = {s['id']: s['name'] for s in render.help_apps(services)}
    result = {}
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
        result[name] = ' '.join(dict.fromkeys(terms.lower().replace('|', ' ').split()))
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
