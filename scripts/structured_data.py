"""Schema.org JSON-LD for every built page: Organization and WebSite on Home,
BreadcrumbList on every other page, and HowTo on pages with numbered steps.

Output goes to .generated/structured-data.json as pre-escaped JSON strings, so
src/components/Head.astro emits inert <script type="application/ld+json"> data
blocks that stay valid under the strict CSP (default-src 'none'; script-src 'self').
"""
import html
import json
import pathlib
import re
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "shared"))
from addresses import url as page_url  # noqa: E402

ORG_COMMONS_ID = "https://irlcommons.org/#organization"
ORG_SITE_ID = "https://howtoirl.org/#organization"
WEBSITE_ID = "https://howtoirl.org/#website"

COMMONS_SAME_AS = [
    "https://github.com/irl-commons",
]
SITE_SAME_AS = [
    "https://github.com/irl-commons/howtoirl.org",
    "https://www.instagram.com/howtoirl/",
    "https://www.youtube.com/@howtoirlguides",
    "https://x.com/howtoirl",
]
STEP_TEXT_LIMIT = 240


def plain(fragment: str) -> str:
    """Plain text from an HTML snippet, without tags, hidden prefixes, soft hyphens or permalink marks."""
    text = re.sub(r'<span class="(?:vh|n)"[^>]*>[\s\S]*?</span>', " ", fragment)
    text = re.sub(r'<a class="permalink"[\s\S]*?</a>', "", text)
    text = re.sub(r"<[^>]+>", " ", text)
    text = html.unescape(text).replace("\xad", "")
    return re.sub(r"\s+", " ", text).strip()


def clip(text: str, limit: int = STEP_TEXT_LIMIT) -> str:
    if len(text) <= limit:
        return text
    cut = text[: limit - 1].rsplit(" ", 1)[0] or text[: limit - 1]
    return cut.rstrip(" ,;:") + "…"


def serialize_jsonld(data: dict) -> str:
    """Compact JSON safe inside an HTML <script type="application/ld+json"> element."""
    raw = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    return (
        raw.replace("<", "\\u003c")
        .replace("\u2028", "\\u2028")
        .replace("\u2029", "\\u2029")
    )


def page_h1(body: str, fallback: str) -> str:
    m = re.search(r"<h1\b[^>]*>([\s\S]*?)</h1>", body)
    return plain(m.group(1)) if m else fallback


def page_label(name: str, meta: dict, body: str, site_name: str) -> str:
    title = meta["title"].removesuffix(f" · {site_name}").strip()
    if name in ("index.html", "fix.html", "tips.html", "help.html"):
        return title
    return page_h1(body, title) or title


def breadcrumb_items(
    name: str,
    meta: dict,
    by_name: dict[str, dict],
    rendered: dict[str, str],
    answer_by_page: dict[str, dict],
    domain: str,
    site_name: str,
) -> list[dict]:
    """Ordered breadcrumb trail from Home to this page."""
    trail: list[tuple[str, str]] = [(site_name, page_url(domain, "index.html"))]
    ans = answer_by_page.get(name)
    if name.startswith("fix/"):
        trail.append((page_label("fix.html", by_name["fix.html"], rendered["fix.html"], site_name),
                      page_url(domain, "fix.html")))
    elif name.startswith("tips/"):
        trail.append((page_label("tips.html", by_name["tips.html"], rendered["tips.html"], site_name),
                      page_url(domain, "tips.html")))
    elif meta.get("section") in by_name and meta["section"] != "index.html":
        sec = meta["section"]
        trail.append((page_label(sec, by_name[sec], rendered[sec], site_name),
                      page_url(domain, sec)))
    elif ans and isinstance(ans.get("back"), dict) and "to" in ans["back"]:
        parent_id = ans["back"]["to"]
        parent_name = f"{parent_id}.html"
        if parent_name in by_name:
            trail.append((page_label(parent_name, by_name[parent_name], rendered[parent_name], site_name),
                          page_url(domain, parent_name)))

    trail.append((page_label(name, meta, rendered[name], site_name), page_url(domain, name)))
    return [
        {"@type": "ListItem", "position": idx, "name": label, "item": item_url}
        for idx, (label, item_url) in enumerate(trail, start=1)
    ]


def steps_from_stepblocks(body: str, canonical: str) -> list[dict]:
    """Extract HowToStep entries from rendered numbered <div class="stepblock"> blocks."""
    matches = list(re.finditer(r'<div class="stepblock"([^>]*)>', body))
    if not matches:
        return []
    steps: list[dict] = []
    for idx, m in enumerate(matches):
        start = m.end()
        end = matches[idx + 1].start() if idx + 1 < len(matches) else len(body)
        chunk = body[start:end]
        for stop_marker in ('<details class="golive"', '<div class="golive"', '<details class="more fold sources"'):
            at = chunk.find(stop_marker)
            if at >= 0:
                chunk = chunk[:at]
        h2_m = re.search(r'<h2 class="num"[^>]*>([\s\S]*?)</h2>', chunk)
        if not h2_m:
            continue
        title = plain(h2_m.group(1))
        rest = chunk[h2_m.end():]
        rest_clean = re.sub(r"<details\b[\s\S]*?</details>", " ", rest)
        parts: list[str] = []
        for el in re.finditer(r"<(p|li)\b([^>]*)>([\s\S]*?)</\1>", rest_clean):
            attrs, inner = el.group(2), el.group(3)
            if 'class="go"' in attrs:
                continue
            txt = plain(inner)
            if txt:
                parts.append(txt)
            if sum(len(p) for p in parts) >= STEP_TEXT_LIMIT:
                break
        text = clip(" ".join(parts)) if parts else title
        id_m = re.search(r'\bid="([^"]+)"', m.group(1))
        step: dict = {"@type": "HowToStep", "position": len(steps) + 1, "name": title, "text": text}
        if id_m:
            step["url"] = f"{canonical}#{id_m.group(1)}"
        steps.append(step)
    return steps


def steps_from_ol(body: str, canonical: str) -> list[dict]:
    """Extract HowToStep or HowToSection entries from explicit <ol> step lists in rendered HTML."""
    sections: list[tuple[str | None, str, list[str]]] = []
    for sec in re.finditer(r"<section\b([^>]*)>([\s\S]*?)</section>", body):
        attrs, inner = sec.groups()
        ol_matches = list(re.finditer(r"<ol\b[^>]*>([\s\S]*?)</ol>", inner))
        if not ol_matches:
            continue
        sec_id_m = re.search(r'\bid="([^"]+)"', attrs)
        sec_id = sec_id_m.group(1) if sec_id_m else None
        h2_m = re.search(r"<h2\b[^>]*>([\s\S]*?)</h2>", inner)
        sec_title = plain(h2_m.group(1)) if h2_m else ""
        items: list[str] = []
        for ol in ol_matches:
            for li in re.finditer(r"<li\b[^>]*>([\s\S]*?)</li>", ol.group(1)):
                t = plain(li.group(1))
                if t:
                    items.append(clip(t))
        if items:
            sections.append((sec_id, sec_title, items))

    if not sections:
        return []
    if len(sections) == 1:
        _, _, items = sections[0]
        return [
            {"@type": "HowToStep", "position": idx, "text": text}
            for idx, text in enumerate(items, start=1)
        ]
    out: list[dict] = []
    for sec_idx, (sec_id, sec_title, items) in enumerate(sections, start=1):
        sec_obj: dict = {
            "@type": "HowToSection",
            "position": sec_idx,
            "name": sec_title or f"Part {sec_idx}",
            "itemListElement": [
                {"@type": "HowToStep", "position": idx, "text": text}
                for idx, text in enumerate(items, start=1)
            ],
        }
        if sec_id:
            sec_obj["url"] = f"{canonical}#{sec_id}"
        out.append(sec_obj)
    return out


def build_howto(
    name: str,
    meta: dict,
    body: str,
    canonical: str,
    image_url: str,
    site_name: str,
) -> dict | None:
    steps = steps_from_stepblocks(body, canonical) or steps_from_ol(body, canonical)
    if not steps:
        return None
    return {
        "@type": "HowTo",
        "@id": f"{canonical}#howto",
        "name": page_label(name, meta, body, site_name),
        "description": meta["description"],
        "url": canonical,
        "inLanguage": meta.get("lang", "en"),
        "image": image_url,
        "publisher": {"@id": ORG_SITE_ID},
        "step": steps,
    }


def manifest(
    pages: list[dict],
    rendered: dict[str, str],
    setup: dict,
    share_data: dict,
    cfg: dict,
) -> dict[str, str]:
    """Map each page filename in site.json to its escaped JSON-LD string."""
    domain = cfg["domain"]
    site_name = cfg["name"]
    by_name = {p["name"]: p for p in pages}
    answer_by_page: dict[str, dict] = {}
    for a in setup.get("answers", []):
        pname = f"{a['dir']}/{a['id']}.html" if a.get("dir") else f"{a['id']}.html"
        answer_by_page[pname] = a

    site_card_file = "assets/share/site.png"
    site_logo_url = f"https://{domain}/{site_card_file}?v={share_data['images'][site_card_file]['v']}"
    logo_w, logo_h = share_data["size"]

    out: dict[str, str] = {}
    for name in cfg["pages"]:
        meta = by_name[name]
        canonical = page_url(domain, name)
        file_rel = share_data["pages"][name]
        image_url = f"https://{domain}/{file_rel}?v={share_data['images'][file_rel]['v']}"
        graph: list[dict] = []

        if name == "index.html":
            graph.extend([
                {
                    "@type": "Organization",
                    "@id": ORG_COMMONS_ID,
                    "name": "IRL Commons",
                    "url": "https://irlcommons.org/",
                    "sameAs": COMMONS_SAME_AS,
                },
                {
                    "@type": "Organization",
                    "@id": ORG_SITE_ID,
                    "name": site_name,
                    "url": canonical,
                    "logo": {
                        "@type": "ImageObject",
                        "url": site_logo_url,
                        "width": logo_w,
                        "height": logo_h,
                    },
                    "parentOrganization": {"@id": ORG_COMMONS_ID},
                    "sameAs": SITE_SAME_AS,
                },
                {
                    "@type": "WebSite",
                    "@id": WEBSITE_ID,
                    "name": site_name,
                    "description": meta["description"],
                    "url": canonical,
                    "inLanguage": meta.get("lang", "en"),
                    "publisher": {"@id": ORG_SITE_ID},
                },
            ])
        else:
            graph.append({
                "@type": "BreadcrumbList",
                "@id": f"{canonical}#breadcrumb",
                "itemListElement": breadcrumb_items(
                    name, meta, by_name, rendered, answer_by_page, domain, site_name
                ),
            })
            howto = build_howto(
                name, meta, rendered[name], canonical, image_url, site_name
            )
            if howto is not None:
                graph.append(howto)

        out[name] = serialize_jsonld({"@context": "https://schema.org", "@graph": graph})
    return out
