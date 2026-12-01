#!/usr/bin/env python3
"""
CBETA's canon → the temple's sutra shelf (the 大藏經 half of the sutra menu).

Reads CBETA's TEI XML (github.com/cbeta-org/xml-p5) and its catalogue data (github.com/DILA-edu/cbeta-metadata) and
writes, under client/public/assets/sutras/cbeta/ (not in the repository: some 700 MB; on the CDN only, like the chant
library: see .gitignore and scripts/upload-assets.mjs):

  catalog.json            the categories (CBETA's 部類, in its order) and every work: title, translator, 卷, length
  <work>/<卷>.md           one 卷's text, in the reader's small Markdown (# 卷 heading, ## chapter heading, verse lines)
  <work>/toc.json         the work's chapters (CBETA's 目錄), each with its 卷

    python3 scripts/cbeta-import.py --xml ../cbeta/xml-p5 --meta ../cbeta/metadata [--only T0251,T0262] [--jobs 8]

The text is CBETA's own (their corrected readings, their punctuation), unchanged in substance: only the page furniture
goes (line and page numbers, the critical apparatus, footnotes). Characters outside Unicode are written as CBETA's
common form of them, or else as its composition ([金*本]). CBETA's terms (cbeta.org/copyright): non-profit use only, and
redistribution with their notice and the version: the reader shows both. Four modern collections are not under those
terms (印順 Y, 呂澂 LC, 太虛 TX, 演培 YP) and are left out.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sys
import xml.etree.ElementTree as ET
from collections import defaultdict
from multiprocessing import Pool
from pathlib import Path

TEI = '{http://www.tei-c.org/ns/1.0}'
CB = '{http://www.cbeta.org/ns/1.0}'
XML = '{http://www.w3.org/XML/1998/namespace}'
NOT_LICENSED = {'Y', 'LC', 'TX', 'YP'}  # (cbeta.org/copyright, 類別 B: not under the CC terms)

FILE = re.compile(r'^([A-Z]+)(\d+)n(.+)\.xml$')
WRAP = re.compile(r'[ \t]*[\r\n]+[ \t]*')  # (the print's line ends: Chinese runs on without a space)
CJK = re.compile(r'[㐀-䶿一-鿿\U00020000-\U0003ffff]')


def local(tag: str) -> str:
    return tag.rsplit('}', 1)[-1] if isinstance(tag, str) else ''


def gaiji(root: ET.Element) -> dict[str, str]:
    """Characters outside the common fonts (<g ref="#CB01234">): what to write for each."""
    out = {}
    for ch in root.iter(TEI + 'char'):
        cid = ch.get(XML + 'id')
        props = {(p.findtext(TEI + 'localName') or ''): (p.findtext(TEI + 'value') or '') for p in ch.findall(TEI + 'charProp')}
        maps = {m.get('type'): (m.text or '') for m in ch.findall(TEI + 'mapping')}
        uni = ''
        for kind in ('unicode', 'normal_unicode'):
            code = maps.get(kind, '')
            if code.startswith('U+'):
                try:
                    uni = uni or (kind, chr(int(code[2:], 16)))
                except ValueError:
                    pass
        best = ''
        if uni and uni[0] == 'unicode' and ord(uni[1]) <= 0xFFFF:
            best = uni[1]  # (a character every phone has)
        best = best or props.get('normalized form') or (uni[1] if uni else '')  # (CBETA's common form before a rare one)
        best = best or props.get('Romanized form in Unicode transcription') or props.get('composition') or '〓'
        out[cid] = best
    return out


class Writer:
    """One work's text as it comes: blocks (paragraphs, headings, verse) gathered 卷 by 卷."""

    def __init__(self, chars: dict[str, str]):
        self.chars = chars
        self.juans: dict[int, list[str]] = defaultdict(list)
        self.juan = 1
        self.buf: list[str] = []
        self.toc: list[tuple[int, str, int]] = []

    def add(self, s: str | None):
        if s:
            s = WRAP.sub('', s)
            if s:
                self.buf.append(s)

    def flush(self, prefix: str = ''):
        text = ''.join(self.buf).strip('\n').strip()
        self.buf = []
        if not text:
            return
        text = text.replace('*', '＊')  # (the reader's Markdown takes *…* for emphasis: compositions like [金*本] have them)
        lines = [ln.strip() for ln in text.split('\n')]
        lines = [('\\' + ln if ln.startswith('#') and not prefix else ln) for ln in lines if ln]
        if lines:
            self.juans[self.juan].append(prefix + '\n'.join(lines))


BLOCKS = {'p', 'byline', 'trailer', 'entry', 'docNumber', 'dialog', 'event', 'sp'}
SKIP = {'teiHeader', 'back', 'rdg', 'sic', 'anchor', 'graphic', 'figDesc', 'docNumber', 'pb', 'ptr'}
INLINE_NOTE = {'inline', 'inline2', 'interlinear'}


def walk(el: ET.Element, w: Writer, ctx: dict):
    """An element and all in it, into the writer."""
    name = local(el.tag)
    if name in SKIP:
        return
    if name == 'milestone':
        if el.get('unit') == 'juan':
            w.flush()
            try:
                w.juan = int(el.get('n') or w.juan)
            except ValueError:
                pass
        return
    if name == 'lb':
        if ctx.get('verse') is not None and ctx['verse']:
            w.buf.append('\n')  # (the print's line: a new line of the verse)
            ctx['verse'] = 0
        return
    if name == 'mulu':  # (CBETA's contents entry: kept for the work's page, not part of the text)
        label = WRAP.sub('', ''.join(el.itertext())).strip()
        kind = el.get('type') or ''
        if label and kind != '卷':
            try:
                level = int(el.get('level') or 1)
            except ValueError:
                level = 1
            w.toc.append((level, label, w.juan))
        return
    if name == 'note':
        place = el.get('place') or ''
        if not (set(place.split()) & INLINE_NOTE):
            return  # (the apparatus and footnotes)
        w.buf.append('（')
        inner(el, w, ctx)
        w.buf.append('）')
        return
    if name == 'foreign' and 'foot' in (el.get('place') or ''):
        return
    if name == 'app':
        for c in el:
            if local(c.tag) == 'lem':
                inner(c, w, ctx)
        return
    if name == 'choice':
        kids = {local(c.tag): c for c in el}
        pick = kids.get('corr') or kids.get('reg') or kids.get('orig') or (list(el)[0] if len(el) else None)
        if pick is not None:
            inner(pick, w, ctx)
        return
    if name == 'tt':  # (a mantra in two scripts side by side: the Chinese one)
        ts = [c for c in el if local(c.tag) == 't']
        zh = [c for c in ts if (c.get(XML + 'lang') or 'zh').startswith('zh')] or ts[:1]
        for c in zh:
            inner(c, w, ctx)
        return
    if name == 'g':
        ref = (el.get('ref') or '').lstrip('#')
        w.buf.append(w.chars.get(ref) or (el.text or '').strip() or '〓')
        return
    if name == 'space':
        try:
            n = int(el.get('quantity') or 1)
        except ValueError:
            n = 1
        w.buf.append('　' * max(0, min(n, 4)))
        return
    if name == 'caesura':
        w.buf.append('　')
        if ctx.get('verse') is not None:
            ctx['verse'] += 1
        return
    if name == 'unclear':
        w.buf.append('▆' if not (el.text or len(el)) else '')
        inner(el, w, ctx)
        return
    if name == 'sg':  # (a small gloss inside a mantra: 二合, 引)
        w.buf.append('（')
        inner(el, w, ctx)
        w.buf.append('）')
        return
    if name == 'lg':
        w.flush()
        sub = dict(ctx, verse=0)
        inner(el, w, sub)
        w.flush()
        return
    if name == 'l':
        verse = ctx.get('verse')
        if verse is not None and verse >= 4:  # (no line ends marked: four to a line)
            w.buf.append('\n')
            ctx['verse'] = 0
        elif verse:
            w.buf.append('　')
        inner(el, w, ctx)
        if verse is not None:
            ctx['verse'] += 1
        return
    if name == 'head':
        parent = ctx.get('parent')
        if parent in ('list', 'table', 'lg', 'item', 'cell'):
            inner(el, w, ctx)
            w.buf.append('\n')
            return
        w.flush()
        inner(el, w, ctx)
        w.flush('## ')
        return
    if name == 'juan':  # (the 卷's own title line, at its head and again at its end)
        w.flush()
        inner(el, w, ctx)
        w.flush('# ' if (el.get('fun') or 'open') == 'open' else '')
        return
    if name in ('list', 'table'):
        w.flush()
        inner(el, w, dict(ctx, parent=name))
        w.flush()
        return
    if name in ('item', 'row'):
        inner(el, w, dict(ctx, parent=name))
        w.buf.append('\n')
        return
    if name == 'cell':
        inner(el, w, dict(ctx, parent=name))
        w.buf.append('　')
        return
    if name in BLOCKS and ctx.get('parent') not in ('item', 'cell', 'row'):
        w.flush()
        inner(el, w, ctx)
        w.flush()
        return
    inner(el, w, ctx if name not in ('div',) else dict(ctx, parent='div'))


def inner(el: ET.Element, w: Writer, ctx: dict):
    w.add(el.text)
    for c in el:
        walk(c, w, ctx)
        w.add(c.tail)


def convert(task):
    """One work (all its volumes' files, in order) → its 卷 files and contents. Returns what the catalogue needs."""
    work, files, out = task
    try:
        merged: dict[int, list[str]] = defaultdict(list)
        toc: list[tuple[int, str, int]] = []
        title = byline = ''
        for f in files:
            root = ET.parse(f).getroot()
            head = root.find(TEI + 'teiHeader')
            if head is not None and not title:
                for t in head.iter(TEI + 'title'):
                    if t.get('level') == 'm' and (t.get(XML + 'lang') or '').startswith('zh'):
                        title = (t.text or '').strip()
                byline = (head.findtext(f'.//{TEI}author') or '').strip()
            w = Writer(gaiji(root))
            body = root.find(f'{TEI}text/{TEI}body')
            if body is None:
                continue
            inner(body, w, {})
            w.flush()
            for j, blocks in w.juans.items():
                merged[j].extend(blocks)
            toc.extend(w.toc)
        d = Path(out) / work
        d.mkdir(parents=True, exist_ok=True)
        chars = 0
        juans = sorted(j for j, b in merged.items() if b)
        for j in juans:
            text = '\n\n'.join(merged[j]) + '\n'
            chars += len(CJK.findall(text))
            (d / f'{j:03d}.md').write_text(text, encoding='utf-8')
        entries = [[lv, label, j] for lv, label, j in toc if lv <= 3]
        if len(entries) > 1:
            (d / 'toc.json').write_text(json.dumps({'toc': entries}, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
        return work, {'title': title, 'byline': byline, 'juans': juans, 'chars': chars, 'toc': len(entries) > 1}, None
    except Exception as e:  # (one bad file mustn't stop the canon)
        return work, None, f'{type(e).__name__}: {e}'


def work_ids(meta: Path) -> dict[str, dict]:
    info = {}
    for f in sorted((meta / 'work-info').glob('*.json')):
        info.update(json.loads(f.read_text(encoding='utf-8')))
    return info


def tree_order(meta: Path, info: dict[str, dict]) -> list[tuple[str, list[str]]]:
    """CBETA's 部類 catalogue: each category's name and its works in the catalogue's order."""
    by_canon: dict[str, list[str]] = defaultdict(list)
    for wid in info:
        by_canon[re.match(r'[A-Z]+', wid).group(0)].append(wid)
    for ids in by_canon.values():
        ids.sort()

    def expand(spec: str) -> list[str]:
        out = []
        for part in spec.split(','):
            part = part.strip()
            if '..' in part:
                a, b = part.split('..')
                ids = by_canon.get(re.match(r'[A-Z]+', a).group(0), [])
                out += [i for i in ids if a <= i <= b + '~']  # (T0128..T0128 takes T0128a and T0128b)
            elif part in info:
                out.append(part)
            else:
                out += [i for i in by_canon.get(re.match(r'[A-Z]+', part).group(0), []) if i.startswith(part)]
        return out

    cats = []
    for node in ET.parse(meta / 'catalog' / 'cbeta.xml').getroot():
        name = re.sub(r'^\d+\s*', '', node.get('name') or '')
        name = re.split(r'\s+[A-Z]', name)[0].strip()  # ("01 阿含部類 T01-02,25,33 etc." → 阿含部類)
        seen, works = set(), []
        for n in node.iter('node'):
            for wid in expand(n.get('work') or '') if n.get('work') else []:
                if wid not in seen:
                    seen.add(wid)
                    works.append(wid)
        cats.append((name, works))
    return cats


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--xml', type=Path, required=True, help='a checkout of cbeta-org/xml-p5')
    ap.add_argument('--meta', type=Path, required=True, help='a checkout of DILA-edu/cbeta-metadata')
    ap.add_argument('--out', type=Path, default=Path(__file__).resolve().parent.parent / 'client/public/assets/sutras/cbeta')
    ap.add_argument('--only', default='', help='just these works (T0251,T0262): a trial; the catalogue then lists only them')
    ap.add_argument('--version', default='', help="the corpus's date (default: the xml checkout's last commit)")
    ap.add_argument('--jobs', type=int, default=max(1, (os.cpu_count() or 2) - 1))
    args = ap.parse_args()

    info = work_ids(args.meta)
    groups: dict[str, list[str]] = defaultdict(list)
    for f in sorted(args.xml.glob('*/*/*.xml')):
        m = FILE.match(f.name)
        if not m or m.group(1) in NOT_LICENSED:
            continue
        canon, _vol, rest = m.groups()
        wid = canon + rest
        if wid not in info and canon + rest[:-1] in info:
            wid = canon + rest[:-1]  # (T05n0220a, T06n0220b…: one work over several volumes)
        groups[wid].append(str(f))
    only = {x.strip() for x in args.only.split(',') if x.strip()}
    if only:
        groups = {k: v for k, v in groups.items() if k in only}
    groups = {k: v for k, v in groups.items() if info.get(k, {}).get('type', 'textbody') == 'textbody'}

    version = args.version
    if not version:
        import subprocess
        version = subprocess.run(['git', '-C', str(args.xml), 'log', '-1', '--format=%cs'], capture_output=True, text=True).stdout.strip() or 'unknown'

    args.out.mkdir(parents=True, exist_ok=True)
    tasks = [(wid, files, str(args.out)) for wid, files in sorted(groups.items())]
    print(f'{len(tasks)} works from {sum(len(t[1]) for t in tasks)} files → {args.out} (CBETA {version})', flush=True)
    done, failed, works = 0, [], {}
    with Pool(args.jobs) as pool:
        for wid, res, err in pool.imap_unordered(convert, tasks, chunksize=4):
            done += 1
            if err or not res or not res['juans']:
                failed.append((wid, err or 'no text'))
            else:
                works[wid] = res
            if done % 500 == 0:
                print(f'  {done}/{len(tasks)}', flush=True)

    # the catalogue: [title, translator, 卷 (a count, or the list where they don't run 1…n), characters, has contents]
    table = {}
    for wid, r in works.items():
        meta = info.get(wid, {})
        juans = r['juans']
        table[wid] = [meta.get('title') or r['title'] or wid, meta.get('byline') or r['byline'] or '', len(juans) if juans == list(range(1, len(juans) + 1)) else juans, r['chars'], 1 if r['toc'] else 0]
    cats, placed = [], set()
    for name, ids in tree_order(args.meta, info):
        ids = [i for i in ids if i in table]
        if ids:
            cats.append({'title': name, 'works': ids})
            placed.update(ids)
    extra: dict[str, list[str]] = defaultdict(list)  # (newer than the catalogue tree: under the 部類 their own record names)
    for wid in sorted(table):
        if wid not in placed:
            extra[(info.get(wid, {}).get('category') or '其他').split(',')[0]].append(wid)
    for name, ids in extra.items():
        hit = next((c for c in cats if c['title'] == name), None)
        if hit:
            hit['works'] += ids
        else:
            cats.append({'title': name, 'works': ids})
    catalog = {'version': version, 'source': 'CBETA 電子佛典集成', 'notice': 'https://www.cbeta.org/copyright', 'categories': cats, 'works': table}
    (args.out / 'catalog.json').write_text(json.dumps(catalog, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    total = sum(v[3] for v in table.values())
    print(f'done: {len(table)} works, {sum(len(r["juans"]) for r in works.values())} 卷, {total / 1e6:.1f} million characters, {len(cats)} categories; {len(failed)} left out')
    for wid, err in failed[:20]:
        print(f'  left out {wid}: {err}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
