import { formatDate, translate } from '@missal/i18n';
import {
  PDFDocument,
  rgb,
  StandardFonts,
  type PDFFont,
  type PDFPage,
} from 'pdf-lib';

export interface PdfSigner {
  role: 'borrower' | 'guardian';
  name: string | null;
  signedAt: Date | null;
  /** PNG der gezeichneten Unterschrift, null wenn sie noch fehlt. */
  image: Buffer | null;
}

export interface AgreementPdfInput {
  title: string;
  school: string;
  text: string;
  contentSha256: string;
  signers: PdfSigner[];
  /** Entwurf zum Ausdrucken: Unterschriften fehlen noch. */
  draft: boolean;
}

const A4: [number, number] = [595.28, 841.89];
const MARGIN = 56;
const GREY = rgb(0.4, 0.4, 0.4);
const t = (key: string, params?: Record<string, string>) =>
  translate('de', key, params);

/**
 * Leihvertrag als PDF (A4): ausgefüllter Text mit einfachem Markdown
 * (Überschriften, Listen), darunter die Unterschriften und auf jeder Seite die
 * Prüfsumme des Texts. Schrift Helvetica; Zeichen, die sie nicht kennt, werden „?“.
 */
export async function renderAgreementPdf(
  input: AgreementPdfInput,
): Promise<Buffer> {
  const doc = await PDFDocument.create();
  doc.setTitle(input.title);
  doc.setCreator('Missal');
  doc.setProducer('Missal');
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const w = new Writer(doc, regular, bold);

  w.line(input.school, { size: 9, color: GREY });
  if (input.draft) w.line(t('agreements.pdf.draft'), { size: 9, font: bold });
  w.gap(8);

  for (const raw of input.text.replace(/\r/g, '').split('\n')) {
    const line = raw.replace(/\*\*(.+?)\*\*/g, '$1').trimEnd();
    if (!line.trim()) w.gap(6);
    else if (line.startsWith('### '))
      w.para(line.slice(4), { size: 11.5, font: bold, before: 6 });
    else if (line.startsWith('## '))
      w.para(line.slice(3), { size: 13, font: bold, before: 8 });
    else if (line.startsWith('# '))
      w.para(line.slice(2), { size: 17, font: bold, before: 4 });
    else if (/^\s*[-*] /.test(line))
      w.para(line.replace(/^\s*[-*] /, ''), { bullet: true });
    else w.para(line);
  }

  w.gap(18);
  w.para(t('agreements.pdf.signatures'), { size: 13, font: bold });
  for (const s of input.signers) {
    w.need(110);
    w.gap(8);
    const role = t(`loans.agreement.roles.${s.role}`);
    w.para(s.name ? `${role}: ${s.name}` : role, { font: bold });
    if (s.image && s.signedAt) {
      const png = await doc.embedPng(s.image);
      const scale = Math.min(200 / png.width, 64 / png.height);
      w.image(png, png.width * scale, png.height * scale);
      w.para(
        t('agreements.pdf.signedOnScreen', {
          date: formatDate(s.signedAt, 'dateTime'),
        }),
        { size: 9, color: GREY },
      );
    } else {
      w.gap(40);
      w.rule(260);
      w.para(t('agreements.pdf.signHere'), { size: 9, color: GREY });
    }
  }

  // Fußzeile mit Prüfsumme und Seitenzahl auf jeder Seite
  const pages = doc.getPages();
  pages.forEach((page, i) => {
    const footer = `${t('agreements.pdf.checksum')}: ${input.contentSha256}`;
    page.drawText(w.safe(footer, regular), {
      x: MARGIN,
      y: 32,
      size: 7,
      font: regular,
      color: GREY,
    });
    const no = t('agreements.pdf.page', {
      page: String(i + 1),
      pages: String(pages.length),
    });
    page.drawText(no, {
      x: A4[0] - MARGIN - regular.widthOfTextAtSize(no, 7),
      y: 32,
      size: 7,
      font: regular,
      color: GREY,
    });
  });
  return Buffer.from(await doc.save());
}

interface TextOptions {
  size?: number;
  font?: PDFFont;
  color?: ReturnType<typeof rgb>;
  before?: number;
  bullet?: boolean;
}

/** Schreibt von oben nach unten und beginnt bei Bedarf eine neue Seite. */
class Writer {
  private page: PDFPage;
  private y: number;
  private readonly width = A4[0] - 2 * MARGIN;
  private readonly charsets = new Map<PDFFont, Set<number>>();

  constructor(
    private readonly doc: PDFDocument,
    private readonly regular: PDFFont,
    private readonly bold: PDFFont,
  ) {
    this.page = doc.addPage(A4);
    this.y = A4[1] - MARGIN;
  }

  safe(text: string, font: PDFFont): string {
    let set = this.charsets.get(font);
    if (!set) {
      set = new Set(font.getCharacterSet());
      this.charsets.set(font, set);
    }
    const known = set;
    return [...text.replace(/\t/g, '  ')]
      .map((c) => {
        if (known.has(c.codePointAt(0) ?? 0)) return c;
        // Buchstaben mit Akzent, die die Schrift nicht kennt: Grundbuchstabe
        const base = c.normalize('NFD')[0] ?? '';
        return known.has(base.codePointAt(0) ?? 0) ? base : '?';
      })
      .join('');
  }

  need(height: number): void {
    if (this.y - height < MARGIN + 20) {
      this.page = this.doc.addPage(A4);
      this.y = A4[1] - MARGIN;
    }
  }

  gap(height: number): void {
    this.y -= height;
  }

  line(text: string, o: TextOptions = {}): void {
    this.para(text, o);
  }

  para(text: string, o: TextOptions = {}): void {
    const size = o.size ?? 10.5;
    const font = o.font ?? this.regular;
    const indent = o.bullet ? 14 : 0;
    const leading = size * 1.4;
    if (o.before) this.gap(o.before);
    const lines = this.wrap(
      this.safe(text, font),
      font,
      size,
      this.width - indent,
    );
    lines.forEach((l, i) => {
      this.need(leading);
      this.y -= leading;
      if (o.bullet && i === 0) {
        this.page.drawText('•', { x: MARGIN + 2, y: this.y, size, font });
      }
      this.page.drawText(l, {
        x: MARGIN + indent,
        y: this.y,
        size,
        font,
        color: o.color ?? rgb(0, 0, 0),
      });
    });
  }

  image(
    png: Awaited<ReturnType<PDFDocument['embedPng']>>,
    w: number,
    h: number,
  ): void {
    this.need(h + 8);
    this.y -= h + 4;
    this.page.drawImage(png, { x: MARGIN, y: this.y, width: w, height: h });
  }

  rule(length: number): void {
    this.need(4);
    this.page.drawLine({
      start: { x: MARGIN, y: this.y },
      end: { x: MARGIN + length, y: this.y },
      thickness: 0.7,
      color: GREY,
    });
  }

  private wrap(
    text: string,
    font: PDFFont,
    size: number,
    max: number,
  ): string[] {
    const out: string[] = [];
    let current = '';
    for (const word of text.split(' ')) {
      const next = current ? `${current} ${word}` : word;
      if (font.widthOfTextAtSize(next, size) <= max || !current) {
        current = next;
      } else {
        out.push(current);
        current = word;
      }
    }
    out.push(current);
    // Sehr lange Wörter (z. B. Prüfsummen) hart umbrechen
    return out.flatMap((l) => {
      const parts: string[] = [];
      let rest = l;
      while (font.widthOfTextAtSize(rest, size) > max && rest.length > 1) {
        let cut = rest.length - 1;
        while (
          cut > 1 &&
          font.widthOfTextAtSize(rest.slice(0, cut), size) > max
        )
          cut--;
        parts.push(rest.slice(0, cut));
        rest = rest.slice(cut);
      }
      parts.push(rest);
      return parts;
    });
  }
}
