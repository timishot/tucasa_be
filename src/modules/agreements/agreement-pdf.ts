import { join } from 'path';
import PDFDocument from 'pdfkit';
import type { AgreementSection } from './agreement-text';

// Noto Sans has the naira sign and every letter Nigerian names use; the fonts built into PDFs don't.
const FONTS = join(__dirname, '../../assets/fonts');
// The font builds "ṣ" from an s and a dot, which makes every other s copy out of the PDF as "ṣ". This keeps it one letter.
const WHOLE_LETTERS = { ccmp: false } as unknown as PDFKit.Mixins.OpenTypeFeatures[];

export interface AgreementDocument {
  reference: string;
  parties: string;
  /** Set when it no longer stands, or doesn't yet. */
  notice: string | null;
  sections: AgreementSection[];
  /** "Ada Okafor, 14 December 2026, 9:42am" */
  signatures: string[];
  version: number;
}

/** The agreement as an A4 PDF. */
export function agreementPdf(a: AgreementDocument): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 56, bufferPages: true, info: { Title: `Tenancy agreement ${a.reference}`, Author: 'TuCasa' } });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.registerFont('text', join(FONTS, 'NotoSans-Regular.ttf')).registerFont('bold', join(FONTS, 'NotoSans-Bold.ttf'));

    const heading = (text: string) => {
      // Never leave a heading alone at the foot of a page.
      if (doc.y > doc.page.height - 130) doc.addPage();
      doc.moveDown(0.9).font('bold').fontSize(12).text(text, { features: WHOLE_LETTERS }).moveDown(0.2);
    };
    const line = (text: string) => doc.font('text').fontSize(10.5).text(text, { lineGap: 2, features: WHOLE_LETTERS });

    doc.font('bold').fontSize(20).text('Tenancy agreement').moveDown(0.3);
    line(a.parties);
    line(`Booking ${a.reference}`);
    if (a.notice) doc.moveDown(0.4).font('bold').fontSize(10.5).text(a.notice);
    a.sections.forEach((s) => {
      heading(s.title);
      s.text.forEach(line);
    });
    heading('Who agreed');
    a.signatures.forEach(line);

    const pages = doc.bufferedPageRange();
    for (let i = 0; i < pages.count; i++) {
      doc.switchToPage(i);
      // Writing under the margin would otherwise start a new page.
      doc.page.margins.bottom = 0;
      doc.font('text').fontSize(8.5).text(`TuCasa, booking ${a.reference}, wording version ${a.version}. Page ${i + 1} of ${pages.count}`, 56, doc.page.height - 40, { lineBreak: false });
    }
    doc.end();
  });
}
