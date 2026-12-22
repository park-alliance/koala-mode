// Builds a small Excel file in memory, so no real spreadsheet is kept in the repo.
// sheets: { name: [[cell, ...], ...] }. Dates are { date: 'YYYY-MM-DD' }.
const zlib = require('zlib');

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const serial = iso => (Date.parse(`${iso}T00:00:00Z`) - Date.UTC(1899, 11, 30)) / 864e5;
const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

function cell(v, col, row) {
    const ref = `${String.fromCharCode(65 + col)}${row + 1}`;
    if (v === null) return '';
    if (typeof v === 'number') return `<c r="${ref}"><v>${v}</v></c>`;
    if (v.date) return `<c r="${ref}" s="1"><v>${serial(v.date)}</v></c>`;
    return `<c r="${ref}" t="inlineStr"><is><t>${esc(v)}</t></is></c>`;
}

function zip(files) {
    const parts = [], directory = [];
    let offset = 0;
    for (const [name, text] of Object.entries(files)) {
        const raw = Buffer.from(text), data = zlib.deflateRawSync(raw), nameBytes = Buffer.from(name);
        const fields = Buffer.alloc(26); // from "version needed" to the extra field length
        fields.writeUInt16LE(20, 0);
        fields.writeUInt16LE(8, 4); // deflate
        fields.writeUInt32LE(zlib.crc32(raw), 10);
        fields.writeUInt32LE(data.length, 14);
        fields.writeUInt32LE(raw.length, 18);
        fields.writeUInt16LE(nameBytes.length, 22);
        parts.push(Buffer.from('PK\x03\x04'), fields, nameBytes, data);
        const tail = Buffer.alloc(14);
        tail.writeUInt32LE(offset, 10);
        directory.push(Buffer.from('PK\x01\x02\x14\x00', 'latin1'), fields, tail, nameBytes);
        offset += 30 + nameBytes.length + data.length;
    }
    const dir = Buffer.concat(directory), end = Buffer.alloc(22), count = Object.keys(files).length;
    end.write('PK\x05\x06', 'latin1');
    end.writeUInt16LE(count, 8);
    end.writeUInt16LE(count, 10);
    end.writeUInt32LE(dir.length, 12);
    end.writeUInt32LE(offset, 16);
    return Buffer.concat([...parts, dir, end]);
}

module.exports = function makeXlsx(sheets) {
    const names = Object.keys(sheets);
    const files = {
        'xl/workbook.xml': `<workbook xmlns="${NS}" xmlns:r="${REL}"><sheets>${names.map((n, i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`,
        'xl/_rels/workbook.xml.rels': `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${names.map((n, i) => `<Relationship Id="rId${i + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}</Relationships>`,
        'xl/styles.xml': `<styleSheet xmlns="${NS}"><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="14"/></cellXfs></styleSheet>`,
    };
    names.forEach((n, i) => {
        files[`xl/worksheets/sheet${i + 1}.xml`] = `<worksheet xmlns="${NS}"><sheetData>${sheets[n].map((row, r) => `<row r="${r + 1}">${row.map((v, c) => cell(v, c, r)).join('')}</row>`).join('')}</sheetData></worksheet>`;
    });
    return zip(files);
};
