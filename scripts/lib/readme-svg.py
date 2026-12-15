"""The README uses only paths, type and CSS. Check XML with Python's standard library."""
import re
import sys
from pathlib import Path
from xml.etree import ElementTree as ET

SVG = '{http://www.w3.org/2000/svg}'
ELEMENTS = {SVG + t for t in ('svg', 'title', 'desc', 'g', 'path', 'rect', 'text', 'tspan', 'style')}
FONT = re.compile(r'url\(data:font/woff2;base64,[A-Za-z0-9+/]+=*\)')
REDUCED = re.compile(r'@media\s*\(\s*prefers-reduced-motion\s*:\s*reduce\s*\)\s*\{((?:[^{}]|\{[^{}]*\})*)\}', re.I)


def check(path):
    source = path.read_text(encoding='utf-8')
    if re.search(r'<!\s*(?:DOCTYPE|ENTITY)|<\?', source, re.I):
        raise ValueError('declarations and processing instructions are not allowed')
    if re.search(r'https?://', source.replace('xmlns="http://www.w3.org/2000/svg"', ''), re.I):
        raise ValueError('external URL')
    svg = ET.fromstring(source)
    if svg.tag != SVG + 'svg' or not re.fullmatch(r'0 0 830 [1-9]\d*', svg.get('viewBox', '')):
        raise ValueError('expected an SVG with viewBox="0 0 830 H"')
    for tag in ('title', 'desc'):
        if not svg.findtext(SVG + tag, '').strip():
            raise ValueError('missing ' + tag)

    for node in svg.iter():
        if node.tag not in ELEMENTS:
            raise ValueError('unexpected SVG element ' + node.tag)
        for name in node.attrib:
            if name.startswith('{') or name.lower().startswith('on') or name.lower() in ('src', 'href', 'style'):
                raise ValueError('unexpected SVG attribute ' + name)

    # Check decoded XML too. Only embedded fonts may use CSS url().
    css = '\n'.join(''.join(n.itertext()) for n in svg.iter(SVG + 'style'))
    values = '\n'.join(v for n in svg.iter() for v in n.attrib.values())
    if re.search(r'url\s*\(|@import|image-set\s*\(|https?:|//|\\|/[*]', FONT.sub('', css) + '\n' + values, re.I):
        raise ValueError('external resource or unsupported CSS')
    for rule in re.findall(r'steps\s*\(([^)]*)\)', css, re.I):
        if not re.fullmatch(r'\s*[1-9]\d*\s*(?:,\s*(?:start|end)\s*)?', rule):
            raise ValueError('invalid steps(' + rule + ')')
    if not any(re.search(r'animation\s*:\s*none\b', rule) for rule in REDUCED.findall(css)):
        raise ValueError('missing reduced-motion animation override')


for filename in sys.argv[1:]:
    try:
        check(Path(filename))
    except (OSError, ValueError, ET.ParseError) as error:
        sys.exit(f'{filename}: {error}')
