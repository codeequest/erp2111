/**
 * Right-to-left PDFs (Arabic) on top of pdfkit.
 *
 * pdfkit shapes Arabic letters through fontkit, but it has no bidi algorithm: mixed lines
 * ("رقم INV-2026-00008") lose spaces and come out in the wrong order. So in an RTL document
 * `installRtl` replaces `doc.text` / `doc.heightOfString`:
 *  - the layout is mirrored: a block the caller places at x (width w) is drawn at
 *    left + right - x - w, and "left" / "right" alignments are swapped;
 *  - each line is wrapped by words and the words are placed one by one in visual order
 *    (right to left, runs of Latin words / numbers kept left to right). A single word is one
 *    script, which fontkit shapes and orders correctly.
 *
 * The callers keep writing their layout left to right: one code path for every language.
 */
import { join } from 'node:path';
import type PDFKit from 'pdfkit';

type Doc = PDFKit.PDFDocument;
type TextOptions = PDFKit.Mixins.TextOptions;

/** Amiri (SIL Open Font License, assets/fonts/OFL.txt): Arabic + Latin glyphs. */
export const RTL_FONTS = {
  regular: join(__dirname, '../../../assets/fonts/Amiri-Regular.ttf'),
  bold: join(__dirname, '../../../assets/fonts/Amiri-Bold.ttf'),
};

const ARABIC = /[֐-ࣿיִ-﷿ﹰ-﻿]/;
const ARABIC_ALL = /[֐-ࣿיִ-﷿ﹰ-﻿]/g;
const STRONG_LTR = /[A-Za-z0-9À-ɏ]/;

/** Paired characters drawn mirrored in a right-to-left word (fontkit reverses the glyphs but does not mirror them). */
const MIRROR: Record<string, string> = { '(': ')', ')': '(', '[': ']', ']': '[', '{': '}', '}': '{', '<': '>', '>': '<', '«': '»', '»': '«' };
const mirror = (word: string) => word.replace(/[()[\]{}<>«»]/g, (c) => MIRROR[c]);

type Dir = 'R' | 'L' | 'N';
const dirOf = (word: string): Dir => (ARABIC.test(word) ? 'R' : STRONG_LTR.test(word) ? 'L' : 'N');

/**
 * Words of one line (logical order) -> visual order, left to right, for a right-to-left line.
 * Latin / number words that follow each other (with neutral words between them) stay in their
 * own order; everything else is reversed, with its brackets mirrored. Exported for tests.
 */
export function visualOrder(words: string[]): string[] {
  const dirs = words.map(dirOf);
  const items: string[][] = [];
  let run: string[] | null = null;
  for (let i = 0; i < words.length; i++) {
    const d = dirs[i];
    if (d === 'L') {
      if (!run) {
        run = [];
        items.push(run);
      }
      run.push(words[i]);
      continue;
    }
    // A neutral word between two Latin words stays inside the Latin run ("12 / 30").
    if (d === 'N' && run && dirs.slice(i + 1).find((x) => x !== 'N') === 'L') {
      run.push(words[i]);
      continue;
    }
    run = null;
    items.push([mirror(words[i])]);
  }
  return items.reverse().flat();
}

const lineHeight = (doc: Doc) => doc.currentLineHeight(true);

/** Greedy word wrap. `lineBreak: false` keeps only what fits on the first line. */
function wrap(doc: Doc, text: string, width: number, lineBreak: boolean): string[][] {
  const space = doc.widthOfString(' ');
  const lines: string[][] = [];
  for (const para of text.split(/\r?\n/)) {
    const words = para.split(/\s+/).filter(Boolean);
    let line: string[] = [];
    let w = 0;
    for (const word of words) {
      const ww = doc.widthOfString(word);
      if (line.length && w + space + ww > width + 0.01) {
        lines.push(line);
        if (!lineBreak) return lines;
        line = [];
        w = 0;
      }
      w += (line.length ? space : 0) + ww;
      line.push(word);
    }
    lines.push(line);
    if (!lineBreak) return lines;
  }
  return lines;
}

/**
 * Makes `doc` an RTL document for the body area [left, right]: Amiri for the two font names the
 * service uses, mirrored text placement, bidi word order. Call once, right after creating it.
 */
export function installRtl(doc: Doc, area: { left: number; right: number }): void {
  doc.registerFont('Helvetica', RTL_FONTS.regular);
  doc.registerFont('Helvetica-Bold', RTL_FONTS.bold);
  // pdfkit loaded the standard Helvetica when the document was created and caches fonts by
  // name: drop that entry so the next doc.font('Helvetica') picks the registered Amiri.
  const families = (doc as unknown as { _fontFamilies: Record<string, unknown> })._fontFamilies;
  delete families['Helvetica'];
  delete families['Helvetica-Bold'];
  doc.font('Helvetica');
  const drawWord = doc.text.bind(doc) as (t: string, x: number, y: number, o: TextOptions) => Doc;
  const space = () => doc.widthOfString(' ');

  const box = (x: unknown, options: TextOptions | undefined) => {
    const sx = typeof x === 'number' ? x : doc.x;
    const width = options?.width ?? area.right - sx;
    return { sx, width };
  };

  (doc as unknown as { text: unknown }).text = (
    text: unknown,
    x?: number | TextOptions,
    y?: number,
    options?: TextOptions,
  ): Doc => {
    if (typeof x === 'object' && x !== null) {
      options = x;
      x = undefined;
      y = undefined;
    }
    const o = options ?? {};
    const { sx, width } = box(x, o);
    const sy = typeof y === 'number' ? y : doc.y;
    const left = area.left + area.right - sx - width;
    // Mirror the alignment: the caller's "left" (start of a line) is the right side in Arabic.
    const align = o.align === 'right' ? 'left' : o.align === 'center' ? 'center' : 'right';
    const lh = lineHeight(doc);
    const lines = wrap(doc, String(text ?? ''), width, o.lineBreak !== false);
    let cy = sy;
    for (const words of lines) {
      const ordered = visualOrder(words);
      const widths = ordered.map((w) => doc.widthOfString(w));
      const total = widths.reduce((a, b) => a + b, 0) + space() * Math.max(ordered.length - 1, 0);
      let cx = align === 'left' ? left : align === 'center' ? left + (width - total) / 2 : left + width - total;
      ordered.forEach((w, i) => {
        drawWord(w, cx, cy, { lineBreak: false });
        cx += widths[i] + space();
      });
      cy += lh;
    }
    doc.x = sx;
    doc.y = sy + (String(text ?? '') === '' ? 0 : lines.length * lh);
    return doc;
  };

  (doc as unknown as { heightOfString: unknown }).heightOfString = (text: string, options?: TextOptions) => {
    const s = String(text ?? '');
    if (!s) return 0;
    const { width } = box(undefined, options);
    return wrap(doc, s, width, options?.lineBreak !== false).length * lineHeight(doc);
  };
}

/**
 * Left-to-right documents keep the built-in Helvetica (WinAnsi): Arabic letters, which
 * `pdfSafe` lets through for RTL documents, are printed as "?" there.
 */
export function installLatinOnly(doc: Doc): void {
  const text = doc.text.bind(doc) as (...a: unknown[]) => Doc;
  const height = doc.heightOfString.bind(doc) as (...a: unknown[]) => number;
  const clean = (t: unknown) => (typeof t === 'string' ? t.replace(ARABIC_ALL, '?') : t);
  (doc as unknown as { text: unknown }).text = (t: unknown, ...rest: unknown[]) => text(clean(t), ...rest);
  (doc as unknown as { heightOfString: unknown }).heightOfString = (t: unknown, ...rest: unknown[]) =>
    height(clean(t), ...rest);
}
