"""The real term, once per page: the first "receiver" in the text becomes "receiver (relay server)".

Pages use the site's plain words. Where services and other streamers say something else for the same thing, a reader
needs that word too, to search for it and to ask for help. So the first mention on a page shows it in brackets, as part
of the link. site.json lists the words (realTerms); the term is the label in the data package's naming advice.

Links to the glossary inside a text all get the dotted line (class gl) here, so authors don't have to think of it."""
import re
import sys

TOKEN = re.compile(r'<!--[\s\S]*?-->|<(/?)([a-zA-Z][\w-]*)([^>]*)>|[^<]+')
VOID = {'br', 'hr', 'img', 'input', 'link', 'meta', 'wbr'}
TEXT = {'p', 'li', 'td', 'dd'}
# Not running text: titles, controls, drawings, and lists that are an index, a source or a checklist.
NOT_TEXT = {'h1', 'h2', 'h3', 'h4', 'button', 'code', 'dt', 'figure', 'label', 'nav', 'select', 'summary', 'svg', 'th'}
NOT_TEXT_CLASSES = {'aside', 'gi', 'moved', 'part-chain', 'rows', 'svcs', 'tip-src', 'vh'}
ARTICLES = {'A', 'An', 'The', 'Your', 'Any', 'Every', 'No', 'One'}
OTHER_KINDS = re.compile(r'\b(?:mics?|microphones?|wireless)\b', re.I)
COMPOUND = re.compile(r"['’]s\b|\s+(?:address|readings|settings|side|statistics|stats)\b")


def alone(before: str, after: str) -> bool:
    """Not "mic receiver", "a receiver stick for your microphone" or "moo RIST receiver", which are something else, and
    not "receiver statistics"."""
    sentence = re.split(r'(?<=[.!?:])\s', before)[-1] + '|' + re.split(r'(?<=[.!?:])\s', after)[0]
    previous = re.search(r"([\w'’-]+)\s+$", before)
    named = previous and previous[1] not in ARTICLES and previous[1][0].isupper()
    return not named and not OTHER_KINDS.search(sentence) and not COMPOUND.match(after)


def chosen(words: list[dict], ids: list[str], glossary: list[str]) -> list[tuple[str, str, str, str]]:
    """(id, the site's word, the real term, its plural) for every id in site.json."""
    by_id = {w['id']: w for w in words}
    out = []
    for wid in ids:
        term, naming = by_id.get(wid, {}).get('term', ''), by_id.get(wid, {}).get('naming') or {}
        label = naming.get('label', '')
        if wid not in glossary or not label or term.lower() in label.lower():
            sys.exit(f'site.json realTerms: the glossary has no other name to show for {wid}')
        lower = lambda s: s if s[:2].isupper() else s[0].lower() + s[1:]
        out.append((wid, term, lower(label), lower(naming.get('plural', label + 's'))))
    return out


def walk(body: str):
    """Every opening tag and text in running text: (match, the open elements as (tag, classes, attributes))."""
    opened: list[tuple[str, set[str], str]] = []
    for token in TOKEN.finditer(body):
        closing, tag, attributes = token[1], token[2], token[3] or ''
        if token[0].startswith('<!--'):
            continue
        if tag and closing:
            while opened and opened.pop()[0] != tag:
                pass
            continue
        if tag and tag not in VOID and not attributes.endswith('/'):
            found = re.search(r'class="([^"]*)"', attributes)
            opened.append((tag, set(found[1].split()) if found else set(), attributes))
        tags = {name for name, _, _ in opened}
        listed = any(classes & NOT_TEXT_CLASSES or 'data-search=' in attributes for _, classes, attributes in opened)
        if tags & TEXT and not tags & NOT_TEXT and not listed:
            yield token, opened


def mention(body: str, word: str):
    """The first mention that stands on its own: (start, end, whether it is a link already). Folded details come last."""
    folded = None
    for token, opened in walk(body):
        if token[2]:
            continue
        text = token[0]
        linked = any(tag == 'a' for tag, _, _ in opened)
        for m in re.finditer(rf'\b{word}s?\b', text, re.I):
            # In a link, only one that is about the word and nothing else.
            if not (text.strip() == m[0] if linked else alone(text[:m.start()], text[m.end():])):
                continue
            at = (token.start() + m.start(), token.start() + m.end(), linked)
            if not any(tag == 'details' and 'more' in classes for tag, classes, _ in opened):
                return at
            folded = folded or at
    return folded


def add(body: str, terms: list[tuple[str, str, str, str]]) -> str:
    for wid, word, real, plural in terms:
        found = mention(body, word)
        if not found:
            continue
        start, end, linked = found
        term = plural if body[start:end].lower().endswith('s') else real
        shown = f'<span class="word">{body[start:end]}</span> ({term})'
        if not linked:
            shown = f'<a class="gl" href="glossary.html#{wid}">{shown}</a>'
        body = body[:start] + shown + body[end:]
    dotted = [token for token, opened in walk(body) if token[2] == 'a' and 'href="glossary.html#' in token[0] and 'gl' not in opened[-1][1]]
    for token in reversed(dotted):
        new = re.sub(r'class="', 'class="gl ', token[0], count=1) if 'class="' in token[0] else token[0].replace('<a', '<a class="gl"', 1)
        body = body[:token.start()] + new + body[token.end():]
    return body
