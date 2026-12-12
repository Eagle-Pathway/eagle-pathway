import { inflateRawSync } from 'zlib';

/**
 * Locate and decompress a named entry from a ZIP buffer via its Central Directory.
 * Reading from the Central Directory handles entries written with data descriptors (bit 3).
 */
function readZipEntry(zipBuffer: Buffer, targetFileName: string): Buffer | null {
  const minOffset = Math.max(0, zipBuffer.length - 65557);
  let eocdOffset = -1;
  for (let i = zipBuffer.length - 22; i >= minOffset; i--) {
    if (zipBuffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) return null;

  const totalEntries = zipBuffer.readUInt16LE(eocdOffset + 10);
  let cdOffset = zipBuffer.readUInt32LE(eocdOffset + 16);

  for (let i = 0; i < totalEntries && cdOffset + 46 <= zipBuffer.length; i++) {
    if (zipBuffer.readUInt32LE(cdOffset) !== 0x02014b50) break;

    const compressionMethod = zipBuffer.readUInt16LE(cdOffset + 10);
    const compressedSize = zipBuffer.readUInt32LE(cdOffset + 20);
    const fileNameLen = zipBuffer.readUInt16LE(cdOffset + 28);
    const extraLen = zipBuffer.readUInt16LE(cdOffset + 30);
    const commentLen = zipBuffer.readUInt16LE(cdOffset + 32);
    const localHeaderOffset = zipBuffer.readUInt32LE(cdOffset + 42);

    const fileName = zipBuffer
      .slice(cdOffset + 46, cdOffset + 46 + fileNameLen)
      .toString('utf8');

    if (fileName === targetFileName) {
      if (localHeaderOffset + 30 > zipBuffer.length) return null;
      if (zipBuffer.readUInt32LE(localHeaderOffset) !== 0x04034b50) return null;

      const lhNameLen = zipBuffer.readUInt16LE(localHeaderOffset + 26);
      const lhExtraLen = zipBuffer.readUInt16LE(localHeaderOffset + 28);
      const dataStart = localHeaderOffset + 30 + lhNameLen + lhExtraLen;
      const compressedData = zipBuffer.slice(dataStart, dataStart + compressedSize);

      if (compressionMethod === 0) return compressedData;
      if (compressionMethod === 8) return inflateRawSync(compressedData);
      return null;
    }

    cdOffset += 46 + fileNameLen + extraLen + commentLen;
  }

  return null;
}

function decodeXmlEntities(input: string): string {
  return input
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#([0-9]+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function extractParagraphText(pXml: string): { text: string; isHeading: boolean; isListItem: boolean } {
  const styleMatch = pXml.match(/<w:pStyle[^>]*w:val="([^"]+)"/i);
  const styleVal = (styleMatch?.[1] || '').toLowerCase();
  const isHeading = styleVal.includes('heading') || styleVal === 'title' || styleVal === 'subtitle';
  const isListItem = /<w:numPr\b/.test(pXml) || styleVal.includes('list');

  // Preserve soft breaks as spaces and extract text runs cleanly
  const normalized = pXml
    .replace(/<w:tab\s*\/>/g, ' ')
    .replace(/<w:br\s*\/>/g, '\n');

  const chunks: string[] = [];
  const tRegex = /<w:t(?:\s+[^>]*)?>([\s\S]*?)<\/w:t>/g;
  let match: RegExpExecArray | null;
  while ((match = tRegex.exec(normalized)) !== null) {
    chunks.push(decodeXmlEntities(match[1]));
  }

  // Also capture standalone newlines injected by <w:br/>
  const text = chunks
    .join('')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .trim();

  return { text, isHeading, isListItem };
}

function extractTableMarkdown(tblXml: string): string {
  const rowMatches = tblXml.match(/<w:tr\b[\s\S]*?<\/w:tr>/g) || [];
  if (rowMatches.length === 0) return '';

  const rows: string[][] = rowMatches.map((trXml) => {
    const cellMatches = trXml.match(/<w:tc\b[\s\S]*?<\/w:tc>/g) || [];
    return cellMatches.map((tcXml) => {
      const pMatches = tcXml.match(/<w:p\b[\s\S]*?<\/w:p>/g) || [];
      return pMatches
        .map((p) => extractParagraphText(p).text)
        .filter(Boolean)
        .join(' • ')
        .replace(/\|/g, '\\|');
    });
  });

  const maxCols = Math.max(...rows.map((r) => r.length));
  if (maxCols <= 1 || rows.length < 2) {
    // Banner or single-cell layout box: emit as readable lines
    return rows
      .map((r) => r.filter(Boolean).join(' — '))
      .filter(Boolean)
      .join('\n\n');
  }

  const paddedRows = rows.map((r) => {
    const copy = [...r];
    while (copy.length < maxCols) copy.push('');
    return copy;
  });

  const header = `| ${paddedRows[0].join(' | ')} |`;
  const separator = `| ${paddedRows[0].map(() => '---').join(' | ')} |`;
  const body = paddedRows.slice(1).map((r) => `| ${r.join(' | ')} |`);

  return [header, separator, ...body].join('\n');
}

/**
 * Convert a DOCX file buffer into clean Markdown (preserving Amharic/Unicode text, headings, lists, and tables).
 */
export function extractDocxToMarkdown(buffer: Buffer): string {
  const xmlBuf = readZipEntry(buffer, 'word/document.xml');
  if (!xmlBuf) {
    throw new Error('Could not read word/document.xml from this DOCX file.');
  }

  const xml = xmlBuf.toString('utf8');
  const bodyMatch = xml.match(/<w:body\b[^>]*>([\s\S]*)<\/w:body>/);
  const body = bodyMatch ? bodyMatch[1] : xml;

  const blocks: string[] = [];
  let cursor = 0;

  // Walk top-level <w:p> and <w:tbl> blocks in sequential document order without nested table collision
  while (cursor < body.length) {
    const nextP = body.indexOf('<w:p', cursor);
    const nextTbl = body.indexOf('<w:tbl', cursor);

    if (nextP === -1 && nextTbl === -1) break;

    if (nextTbl !== -1 && (nextP === -1 || nextTbl < nextP)) {
      const endTbl = body.indexOf('</w:tbl>', nextTbl);
      if (endTbl === -1) break;
      const tblXml = body.slice(nextTbl, endTbl + 8);
      const mdTable = extractTableMarkdown(tblXml);
      if (mdTable) blocks.push(mdTable);
      cursor = endTbl + 8;
    } else {
      const tagEnd = body.indexOf('>', nextP);
      if (tagEnd === -1) break;
      // Self-closing <w:p/>
      if (body[tagEnd - 1] === '/') {
        cursor = tagEnd + 1;
        continue;
      }
      const endP = body.indexOf('</w:p>', tagEnd);
      if (endP === -1) break;
      const pXml = body.slice(nextP, endP + 6);
      const { text, isHeading, isListItem } = extractParagraphText(pXml);
      if (text) {
        if (isHeading) {
          blocks.push(`## ${text}`);
        } else if (isListItem && !text.startsWith('-') && !text.startsWith('•')) {
          blocks.push(`- ${text}`);
        } else {
          blocks.push(text);
        }
      }
      cursor = endP + 6;
    }
  }

  return blocks.join('\n\n').trim();
}
