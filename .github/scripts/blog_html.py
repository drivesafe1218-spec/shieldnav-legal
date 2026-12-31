"""HTML helpers for blog_sync.py: clean an article's HTML and add the pieces
around it (table of contents, scrolling tables). Standard library only, so the
Action installs nothing. The browser-side twin is assets/js/blog.js, which only
renders articles that have no saved page yet.
"""
import html
import re
from html.parser import HTMLParser

SITE_HOSTS = ('shieldnav.com', 'www.shieldnav.com')

# Anything not listed is dropped but its text is kept...
ALLOWED = {
    'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'ul', 'ol', 'li', 'dl', 'dt', 'dd', 'a', 'strong', 'em',
    'b', 'i', 'u', 's', 'code', 'pre', 'blockquote', 'br', 'hr', 'img', 'figure', 'figcaption',
    'table', 'caption', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'span', 'div', 'sup', 'sub',
}
# ...except these, which are dropped together with everything inside them.
DROP_WITH_CONTENT = {
    'script', 'style', 'iframe', 'object', 'svg', 'math', 'form', 'button', 'textarea', 'select',
    'template', 'noscript', 'title', 'audio', 'video', 'canvas',
}
VOID = {'br', 'hr', 'img'}
ATTRS = {
    'a': {'href', 'title'},
    'img': {'src', 'alt', 'title', 'width', 'height'},
    'th': {'colspan', 'rowspan', 'scope'},
    'td': {'colspan', 'rowspan'},
    'ol': {'start'},
    'h2': {'id'}, 'h3': {'id'}, 'h4': {'id'}, 'h5': {'id'}, 'h6': {'id'},
}


def _safe_url(url, image=False):
    """True for https/http/mailto/tel and links within the site."""
    u = re.sub(r'[\x00-\x20]', '', url or '').lower()
    if not u:
        return False
    if image:
        return u.startswith('https://') or (u.startswith('/') and not u.startswith('//'))
    scheme = re.match(r'([^/?#]*?):', u)
    return not scheme or scheme.group(1) in ('https', 'http', 'mailto', 'tel')


def _is_external(url):
    m = re.match(r'\s*(?:https?:)?//([^/?#:]+)', url, re.I)
    return bool(m) and m.group(1).lower() not in SITE_HOSTS


class _Cleaner(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.out = []
        self.open = []
        self.skipping = []

    def handle_starttag(self, tag, attrs):
        if self.skipping:
            if tag == self.skipping[-1]:
                self.skipping.append(tag)
            return
        if tag in DROP_WITH_CONTENT:
            self.skipping.append(tag)
            return
        if tag not in ALLOWED:
            return
        kept, seen = [], set()
        for name, value in attrs:
            value = value or ''
            if name in seen or name not in ATTRS.get(tag, ()):
                continue
            if name == 'href' and not _safe_url(value):
                continue
            if name == 'src' and not _safe_url(value, image=True):
                continue
            seen.add(name)
            kept.append('%s="%s"' % (name, html.escape(value, quote=True)))
            if name == 'href' and _is_external(value):
                kept.append('rel="noopener noreferrer"')
        if tag == 'img':
            if 'src' not in seen:
                return
            kept.append('loading="lazy"')
        if tag == 'table':
            self.out.append('<div class="table-scroll">')
        self.out.append('<%s>' % ' '.join([tag] + kept))
        if tag not in VOID:
            self.open.append(tag)

    def handle_startendtag(self, tag, attrs):
        # "<script/>" opens a script in a browser too, so only void tags self-close.
        self.handle_starttag(tag, attrs)

    def handle_endtag(self, tag):
        if self.skipping:
            if tag == self.skipping[-1]:
                self.skipping.pop()
            return
        if tag in self.open:
            while self._close_last() != tag:
                pass

    def _close_last(self):
        tag = self.open.pop()
        self.out.append('</%s>' % tag)
        if tag == 'table':
            self.out.append('</div>')
        return tag

    def handle_data(self, data):
        if not self.skipping:
            self.out.append(html.escape(data, quote=False))

    def result(self):
        self.close()
        while self.open:
            self._close_last()
        return ''.join(self.out).strip()


def clean(raw):
    """The article's HTML with only plain content tags and safe links left."""
    c = _Cleaner()
    c.feed(raw or '')
    return c.result()


def text_of(fragment):
    return html.unescape(re.sub(r'<[^>]+>', '', fragment)).strip()


def add_toc(body):
    """Insert a table of contents: one link per <h2 id> except #faq, right after
    the Key takeaways list (an intro may come before it), else on top. `body`
    must come from clean()."""
    heads = [(i, text_of(t)) for i, t in re.findall(r'<h2 id="([^"]+)">(.*?)</h2>', body, re.S)
             if i != 'faq']
    if not heads:
        return body
    items = ''.join('<li><a href="#%s">%s</a></li>' % (i, html.escape(t, quote=False)) for i, t in heads)
    toc = ('\n<nav class="toc" aria-labelledby="toc-heading"><h2 id="toc-heading">Table of contents</h2>'
           '<ol>%s</ol></nav>\n' % items)
    m = re.search(r'<h2>[^<]*key takeaways[^<]*</h2>\s*(?:<(ul|ol)>.*?</\1>)?', body, re.S | re.I)
    at = m.end() if m else 0
    return body[:at] + toc + body[at:].lstrip('\n')
