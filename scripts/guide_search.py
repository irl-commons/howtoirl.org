"""Local search for /fix. Use ordinary links so the site's anchor checks cover every result."""
import html

import category
import render

# Common symptom descriptions that don't appear in the page titles.
SYMPTOMS = {
    'fix/no-sound-or-alerts.html': 'audio microphone muted silent',
    'fix/picture-frozen.html': 'video freeze freezing froze stuck',
    'fix/second-link-idle.html': 'SIM second phone network',
    'fix/live-not-on-platform.html': 'viewers offline not live',
}


def index(pages: list[dict], words: list[dict], services: list[dict]) -> str:
    rows = []

    def add(href: str, title: str, kind: str, keywords: str) -> None:
        rows.append(f'<li data-search="{html.escape(keywords)}"><a href="{html.escape(href)}">'
                    f'<span>{html.escape(title, quote=False)}</span><small>{kind}</small></a></li>')

    for p in pages:
        name = p['name']
        cat = category.of(name, p)
        if cat:
            keywords = (p['description'] + ' ' + SYMPTOMS.get(name, '')).strip()
            add(name, p['title'].removesuffix(' · How to IRL'), category.LABELS[cat], keywords)
    for s in render.help_apps(services):
        keywords = ' '.join([render.ROLE_CHIP[s['role']], *render.help_platforms(s)])
        add('help.html#app-' + s['id'], s['name'], 'App help', keywords)
    for w in words:
        add('glossary.html#' + w['id'], w['term'], 'Glossary', ' '.join(render.word_names(w)[1:]))
    return '\n'.join(rows)
