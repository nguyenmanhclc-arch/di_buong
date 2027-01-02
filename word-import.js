/**
 * Đi buồng — Word (.doc / .docx) & Paste Clinical Importer
 * Zero-dependency browser parser supporting:
 *   1. .docx (OOXML ZIP + word/document.xml via native DecompressionStream)
 *   2. .doc HTML / MHTML (including Word quoted-printable UTF-8 re-saves) & WordprocessingML XML
 *   3. Legacy binary Word 97–2003 .doc (OLE2 CFBF + WordDocument FIB/CLX Piece Table)
 *   4. Direct Copy-Paste from Word / Excel (HTML table or TSV text)
 *
 * Extracts:
 *   - Table 1: Vitals (BP, HR, RR, SpO2, Temp, Note) at any timestamp
 *   - Table 2A: Capillary Blood Glucose (detailed rows with timestamp & treatment)
 *   - Table 2B: Capillary Blood Glucose (horizontal 4-slot 06:00 / 11:00 / 17:00 / 21:00 / Bất kỳ)
 */

(function (global) {
  "use strict";

  const S = global.MedTrackStorage;

  // ===========================================================================
  // 1. STRING & CLINICAL VALUE NORMALIZERS
  // ===========================================================================
  function stripAccents(str) {
    return String(str || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/đ/g, "d")
      .replace(/Đ/g, "D")
      .toLowerCase()
      .replace(/\s+/g, " ")
      .trim();
  }

  function cleanCellText(str) {
    return String(str || "")
      .replace(/\u00a0/g, " ")
      .replace(/[\r\n\t]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function parseNumberVN(raw) {
    if (raw == null) return null;
    const s = String(raw).trim().replace(",", ".");
    const m = s.match(/-?\d+(?:\.\d+)?/);
    if (!m) return null;
    const n = Number(m[0]);
    return Number.isFinite(n) ? n : null;
  }

  function parseDateToISO(raw, fallbackISO) {
    const s = cleanCellText(raw);
    if (!s) return fallbackISO || S.formatDateISO(new Date());
    // YYYY-MM-DD or YYYY/MM/DD
    let m = s.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})$/);
    if (m) {
      return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
    }
    // DD/MM/YYYY or DD-MM-YYYY or DD.MM.YYYY
    m = s.match(/^(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{2,4})$/);
    if (m) {
      let y = Number(m[3]);
      if (y < 100) y += 2000;
      const mo = Number(m[2]);
      const d = Number(m[1]);
      if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) {
        return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      }
    }
    // DD/MM (assume year from fallback or current year)
    m = s.match(/^(\d{1,2})[\/\-\.](\d{1,2})$/);
    if (m) {
      const refYear = fallbackISO ? fallbackISO.slice(0, 4) : String(new Date().getFullYear());
      const mo = Number(m[2]);
      const d = Number(m[1]);
      if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) {
        return `${refYear}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      }
    }
    return fallbackISO || S.formatDateISO(new Date());
  }

  function parseTimeHM(raw) {
    const s = cleanCellText(raw).toLowerCase();
    if (!s) return "";
    // 07:30, 7:5, 7h30, 7g30, 07h00, 6h
    const m = s.match(/^(\d{1,2})\s*(?::|h|g)\s*(\d{1,2})?(?:p|ph|m)?$/i);
    if (m) {
      const h = Number(m[1]);
      const min = m[2] != null ? Number(m[2]) : 0;
      if (h >= 0 && h <= 23 && min >= 0 && min <= 59) {
        return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
      }
    }
    // Bare hour integer like "6", "11", "17", "21"
    const mHour = s.match(/^(\d{1,2})$/);
    if (mHour) {
      const h = Number(mHour[1]);
      if (h >= 0 && h <= 23) return `${String(h).padStart(2, "0")}:00`;
    }
    return "";
  }

  function parseBpPair(raw) {
    const s = cleanCellText(raw);
    if (!s) return null;
    const m = s.match(/(\d{2,3})\s*[\/\\\-]\s*(\d{2,3})/);
    if (!m) return null;
    const sys = Number(m[1]);
    const dia = Number(m[2]);
    if (sys >= 40 && sys <= 300 && dia >= 20 && dia <= 200) {
      return { sys, dia };
    }
    return null;
  }

  function mapGlucoseSlotFromTime(timeHM) {
    if (timeHM === "06:00" || timeHM === "11:00" || timeHM === "17:00" || timeHM === "21:00") {
      return timeHM;
    }
    return "Bất kỳ";
  }

  function parseTreatmentType(raw) {
    const norm = stripAccents(raw);
    if (!norm || /^(khong|none|ko|-|—|0)$/.test(norm)) return "none";
    const hasInj = /(tiem|insulin|actrapid|lantus|novorapid|mixtard|ui|dv|don vi)/.test(norm);
    const hasOral = /(vien|uong|thuoc vien|metformin|diamicron|gliclazide|glimepiride|jardiance|forxiga|sitagliptin)/.test(norm);
    if (hasInj && hasOral) return "both";
    if (hasInj) return "injection";
    if (hasOral) return "oral";
    return "none";
  }

  function parseCompactGlucoseCell(rawCell, defaultSlot) {
    const raw = cleanCellText(rawCell);
    if (!raw || /^(-|—|x|khong)$/i.test(raw)) return null;

    let work = raw;
    let time = defaultSlot && defaultSlot !== "Bất kỳ" ? defaultSlot : "";
    let slot = defaultSlot || "Bất kỳ";

    // Handle leading timestamp in "Bất kỳ" column: "14:30: 11.2" or "14h30 - 11.2"
    const timePrefix = work.match(/^(\d{1,2}\s*(?::|h|g)\s*\d{0,2})\s*(?::|-|–|\s)\s*(.+)$/i);
    if (timePrefix) {
      const parsedT = parseTimeHM(timePrefix[1]);
      if (parsedT) {
        time = parsedT;
        if (!defaultSlot || defaultSlot === "Bất kỳ") slot = mapGlucoseSlotFromTime(parsedT);
        work = timePrefix[2].trim();
      }
    }

    // Extract numeric value
    const numMatch = work.match(/(\d+(?:[.,]\d+)?)/);
    if (!numMatch) return null;
    let val = Number(numMatch[1].replace(",", "."));
    if (!Number.isFinite(val) || val <= 0) return null;
    const isMgDl = /mg\/?dl/i.test(work) || val > 35;
    if (isMgDl) val = S.toMmolL(val, "mg/dL");
    else val = Math.round(val * 10) / 10;

    // Extract optional parenthetical or trailing treatment detail e.g. "12.8 (Tiêm 6UI)"
    const rest = work.slice(numMatch.index + numMatch[0].length).replace(/^\s*(mmol\/?l|mg\/?dl)?\s*/i, "").trim();
    const cleanedRest = rest.replace(/^\((.*)\)$/, "$1").trim();
    let treatmentType = "none";
    let treatmentDetail = "";
    let note = "";
    if (cleanedRest) {
      const tx = parseTreatmentType(cleanedRest);
      if (tx !== "none") {
        treatmentType = tx;
        treatmentDetail = cleanedRest
          .replace(/^(thuốc\s*viên\s*\+\s*tiêm|thuoc\s*vien\s*\+\s*tiem|thuốc\s*viên|thuoc\s*vien|tiêm|tiem)\s*[:\-]?\s*/i, "")
          .trim() || cleanedRest;
      } else {
        note = cleanedRest;
      }
    }

    return {
      time: time || "06:00",
      slot,
      value: val,
      unit: "mmol/L",
      treatmentType,
      treatmentDetail,
      note,
    };
  }

  // ===========================================================================
  // 2. FILE FORMAT DECODERS (.docx ZIP, HTML/MHTML .doc, Binary OLE2 .doc)
  // ===========================================================================
  function decodeQuotedPrintableUtf8(str) {
    const unfolded = str.replace(/=\r?\n/g, "");
    const bytes = [];
    for (let i = 0; i < unfolded.length; i++) {
      if (unfolded[i] === "=" && i + 2 < unfolded.length && /^[0-9A-Fa-f]{2}$/.test(unfolded.slice(i + 1, i + 3))) {
        bytes.push(parseInt(unfolded.slice(i + 1, i + 3), 16));
        i += 2;
      } else {
        const code = unfolded.charCodeAt(i);
        if (code < 128) {
          bytes.push(code);
        } else {
          const encoded = new TextEncoder().encode(unfolded[i]);
          for (let j = 0; j < encoded.length; j++) bytes.push(encoded[j]);
        }
      }
    }
    return new TextDecoder("utf-8", { fatal: false }).decode(new Uint8Array(bytes));
  }

  function decodeBytesToText(bytes) {
    if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
      return new TextDecoder("utf-16le").decode(bytes.subarray(2));
    }
    if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
      return new TextDecoder("utf-16be").decode(bytes.subarray(2));
    }
    if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
      return new TextDecoder("utf-8").decode(bytes.subarray(3));
    }
    return new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  }

  function extractHtmlFromMhtml(rawText) {
    if (!/MIME-Version:/i.test(rawText) && !/Content-Transfer-Encoding:\s*quoted-printable/i.test(rawText)) {
      return rawText;
    }
    // Find HTML MIME part if multipart
    const boundaryMatch = rawText.match(/boundary="?([^"\r\n;]+)"?/i);
    if (boundaryMatch) {
      const parts = rawText.split("--" + boundaryMatch[1]);
      for (const part of parts) {
        if (/Content-Type:\s*text\/html/i.test(part)) {
          const isQP = /Content-Transfer-Encoding:\s*quoted-printable/i.test(part);
          const bodyIdx = part.search(/\r?\n\r?\n/);
          const body = bodyIdx >= 0 ? part.slice(bodyIdx).trim() : part;
          return isQP ? decodeQuotedPrintableUtf8(body) : body;
        }
      }
    }
    if (/Content-Transfer-Encoding:\s*quoted-printable/i.test(rawText)) {
      return decodeQuotedPrintableUtf8(rawText);
    }
    return rawText;
  }

  function extractTablesFromHtmlString(htmlStr) {
    const cleanHtml = extractHtmlFromMhtml(htmlStr);
    const parser = new DOMParser();
    const doc = parser.parseFromString(cleanHtml, "text/html");
    const tables = [];
    doc.querySelectorAll("table").forEach((tbl) => {
      // Ignore nested layout tables if parent is already a data table
      if (tbl.parentElement && tbl.parentElement.closest("table")) return;
      const rows = [];
      tbl.querySelectorAll("tr").forEach((tr) => {
        if (tr.closest("table") !== tbl) return;
        const row = [];
        tr.querySelectorAll("th, td").forEach((cell) => {
          if (cell.closest("tr") !== tr) return;
          const span = Math.max(1, parseInt(cell.getAttribute("colspan") || "1", 10) || 1);
          const text = cleanCellText(cell.textContent || "");
          row.push(text);
          for (let k = 1; k < span; k++) row.push("");
        });
        if (row.some((c) => c !== "")) rows.push(row);
      });
      if (rows.length >= 2) tables.push(rows);
    });
    return tables;
  }

  function extractTablesFromWordXml(xmlStr) {
    const parser = new DOMParser();
    const doc = parser.parseFromString(xmlStr, "application/xml");
    const tables = [];
    const allEls = doc.getElementsByTagName("*");
    const tblEls = [];
    for (let i = 0; i < allEls.length; i++) {
      if (allEls[i].localName === "tbl") tblEls.push(allEls[i]);
    }
    for (const tbl of tblEls) {
      // Skip nested tables
      let parent = tbl.parentNode;
      let isNested = false;
      while (parent) {
        if (parent.localName === "tbl") {
          isNested = true;
          break;
        }
        parent = parent.parentNode;
      }
      if (isNested) continue;

      const rows = [];
      for (let i = 0; i < tbl.childNodes.length; i++) {
        const tr = tbl.childNodes[i];
        if (!tr || tr.localName !== "tr") continue;
        const row = [];
        for (let j = 0; j < tr.childNodes.length; j++) {
          const tc = tr.childNodes[j];
          if (!tc || tc.localName !== "tc") continue;
          let gridSpan = 1;
          const tcEls = tc.getElementsByTagName("*");
          const pTexts = [];
          let currentP = null;
          let buf = [];
          for (let k = 0; k < tcEls.length; k++) {
            const el = tcEls[k];
            if (el.localName === "gridSpan") {
              const val = el.getAttribute("w:val") || el.getAttribute("val");
              if (val) gridSpan = Math.max(1, parseInt(val, 10) || 1);
            } else if (el.localName === "p") {
              if (currentP && buf.length) pTexts.push(buf.join(""));
              currentP = el;
              buf = [];
            } else if (el.localName === "t") {
              buf.push(el.textContent || "");
            } else if (el.localName === "br" || el.localName === "tab") {
              buf.push(" ");
            }
          }
          if (buf.length) pTexts.push(buf.join(""));
          const text = cleanCellText(pTexts.join(" "));
          row.push(text);
          for (let s = 1; s < gridSpan; s++) row.push("");
        }
        if (row.some((c) => c !== "")) rows.push(row);
      }
      if (rows.length >= 2) tables.push(rows);
    }
    return tables;
  }

  // ---- Pure JS ZIP Reader for .docx ----
  async function inflateRawBytes(compressed) {
    if (typeof DecompressionStream === "undefined") {
      throw new Error("Trình duyệt không hỗ trợ giải nén .docx trực tiếp. Vui lòng lưu file dưới dạng .doc (Web/HTML) hoặc dán bảng trực tiếp.");
    }
    const ds = new DecompressionStream("deflate-raw");
    const writer = ds.writable.getWriter();
    writer.write(compressed);
    writer.close();
    const reader = ds.readable.getReader();
    const chunks = [];
    let total = 0;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      chunks.push(value);
      total += value.length;
    }
    const out = new Uint8Array(total);
    let offset = 0;
    for (const c of chunks) {
      out.set(c, offset);
      offset += c.length;
    }
    return out;
  }

  async function extractEntryFromZip(bytes, targetPath) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    // Find End of Central Directory (PK\x05\x06)
    const minPos = Math.max(0, bytes.length - 65557);
    let eocdPos = -1;
    for (let i = bytes.length - 22; i >= minPos; i--) {
      if (dv.getUint32(i, true) === 0x06054b50) {
        eocdPos = i;
        break;
      }
    }
    if (eocdPos < 0) throw new Error("File .docx không hợp lệ (không tìm thấy cấu trúc ZIP).");

    const cdCount = dv.getUint16(eocdPos + 10, true);
    let pos = dv.getUint32(eocdPos + 16, true);
    const dec = new TextDecoder("utf-8");

    for (let i = 0; i < cdCount; i++) {
      if (pos + 46 > bytes.length || dv.getUint32(pos, true) !== 0x02014b50) break;
      const method = dv.getUint16(pos + 10, true);
      const compSize = dv.getUint32(pos + 20, true);
      const nameLen = dv.getUint16(pos + 28, true);
      const extraLen = dv.getUint16(pos + 30, true);
      const commentLen = dv.getUint16(pos + 32, true);
      const localHeaderOffset = dv.getUint32(pos + 42, true);
      const name = dec.decode(bytes.subarray(pos + 46, pos + 46 + nameLen));

      if (name.toLowerCase() === targetPath.toLowerCase()) {
        if (dv.getUint32(localHeaderOffset, true) !== 0x04034b50) {
          throw new Error("Không đọc được nội dung word/document.xml.");
        }
        const lNameLen = dv.getUint16(localHeaderOffset + 26, true);
        const lExtraLen = dv.getUint16(localHeaderOffset + 28, true);
        const dataStart = localHeaderOffset + 30 + lNameLen + lExtraLen;
        const payload = bytes.subarray(dataStart, dataStart + compSize);
        if (method === 0) return payload;
        if (method === 8) return await inflateRawBytes(payload);
        throw new Error(`Phương thức nén ZIP (${method}) chưa được hỗ trợ.`);
      }
      pos += 46 + nameLen + extraLen + commentLen;
    }
    return null;
  }

  async function extractTablesFromDocxBytes(bytes) {
    const xmlBytes = await extractEntryFromZip(bytes, "word/document.xml");
    if (!xmlBytes) throw new Error("Không tìm thấy word/document.xml trong file .docx.");
    const xmlStr = new TextDecoder("utf-8").decode(xmlBytes);
    return extractTablesFromWordXml(xmlStr);
  }

  // ---- Pure JS Legacy Word 97-2003 Binary .doc Reader (OLE2 CFBF + CLX Piece Table) ----
  function extractTablesFromBinaryDocBytes(bytes) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const sectorShift = dv.getUint16(30, true);
    const miniSectorShift = dv.getUint16(32, true);
    const sectorSize = 1 << sectorShift;
    const miniSectorSize = 1 << miniSectorShift;
    const firstDirSect = dv.getInt32(48, true);
    const miniCutoff = dv.getUint32(56, true);
    const firstMiniFatSect = dv.getInt32(60, true);
    const firstDifatSect = dv.getInt32(68, true);

    const ENDOFCHAIN = -2;
    const FREESECT = -1;

    const readSector = (secId) => {
      const off = (secId + 1) * sectorSize;
      if (off < 0 || off + sectorSize > bytes.length) return new Uint8Array(sectorSize);
      return bytes.subarray(off, off + sectorSize);
    };

    // Build DIFAT -> FAT
    const difat = [];
    for (let i = 0; i < 109; i++) {
      const s = dv.getInt32(76 + i * 4, true);
      if (s >= 0) difat.push(s);
    }
    let nextDifat = firstDifatSect;
    let guard = 0;
    while (nextDifat >= 0 && nextDifat !== ENDOFCHAIN && guard++ < 512) {
      const sec = readSector(nextDifat);
      const sdv = new DataView(sec.buffer, sec.byteOffset, sec.byteLength);
      const count = sectorSize / 4 - 1;
      for (let i = 0; i < count; i++) {
        const s = sdv.getInt32(i * 4, true);
        if (s >= 0) difat.push(s);
      }
      nextDifat = sdv.getInt32(count * 4, true);
    }

    const fat = [];
    for (const fSec of difat) {
      const sec = readSector(fSec);
      const sdv = new DataView(sec.buffer, sec.byteOffset, sec.byteLength);
      for (let i = 0; i < sectorSize / 4; i++) fat.push(sdv.getInt32(i * 4, true));
    }

    const readChain = (startSect, maxLen) => {
      const parts = [];
      let cur = startSect;
      let total = 0;
      const visited = new Set();
      while (cur >= 0 && cur !== ENDOFCHAIN && cur !== FREESECT && !visited.has(cur) && visited.size < 200000) {
        visited.add(cur);
        const sec = readSector(cur);
        parts.push(sec);
        total += sec.length;
        if (maxLen != null && total >= maxLen) break;
        cur = fat[cur] != null ? fat[cur] : ENDOFCHAIN;
      }
      const len = maxLen != null ? Math.min(total, maxLen) : total;
      const out = new Uint8Array(len);
      let off = 0;
      for (const p of parts) {
        const copyLen = Math.min(p.length, len - off);
        if (copyLen <= 0) break;
        out.set(p.subarray(0, copyLen), off);
        off += copyLen;
      }
      return out;
    };

    // MiniFAT
    const miniFatBytes = firstMiniFatSect >= 0 ? readChain(firstMiniFatSect, null) : new Uint8Array(0);
    const miniFat = [];
    if (miniFatBytes.length >= 4) {
      const mdv = new DataView(miniFatBytes.buffer, miniFatBytes.byteOffset, miniFatBytes.byteLength);
      for (let i = 0; i < miniFatBytes.length / 4; i++) miniFat.push(mdv.getInt32(i * 4, true));
    }

    // Directory entries
    const dirBytes = readChain(firstDirSect, null);
    const entries = {};
    let rootMiniStream = null;
    for (let off = 0; off + 128 <= dirBytes.length; off += 128) {
      const nameLen = dirBytes[off + 64] | (dirBytes[off + 65] << 8);
      if (nameLen < 2 || nameLen > 64) continue;
      const name = new TextDecoder("utf-16le").decode(dirBytes.subarray(off, off + nameLen - 2));
      const objType = dirBytes[off + 66];
      const edv = new DataView(dirBytes.buffer, dirBytes.byteOffset + off, 128);
      const startSect = edv.getInt32(116, true);
      const size = edv.getUint32(120, true);
      if (objType === 5) {
        rootMiniStream = readChain(startSect, size);
      } else if (objType === 2) {
        entries[name] = { startSect, size };
      }
    }

    const readStream = (entry) => {
      if (!entry) return null;
      if (entry.size < miniCutoff && rootMiniStream) {
        const out = new Uint8Array(entry.size);
        let cur = entry.startSect;
        let off = 0;
        const seen = new Set();
        while (cur >= 0 && cur !== ENDOFCHAIN && !seen.has(cur) && off < entry.size) {
          seen.add(cur);
          const mOff = cur * miniSectorSize;
          const copyLen = Math.min(miniSectorSize, entry.size - off, rootMiniStream.length - mOff);
          if (copyLen <= 0) break;
          out.set(rootMiniStream.subarray(mOff, mOff + copyLen), off);
          off += copyLen;
          cur = miniFat[cur] != null ? miniFat[cur] : ENDOFCHAIN;
        }
        return out;
      }
      return readChain(entry.startSect, entry.size);
    };

    const wordDoc = readStream(entries["WordDocument"]);
    if (!wordDoc || wordDoc.length < 0x200) {
      throw new Error("Không tìm thấy luồng WordDocument trong file .doc.");
    }
    const wdv = new DataView(wordDoc.buffer, wordDoc.byteOffset, wordDoc.byteLength);
    const flags = wdv.getUint16(0x000a, true);
    const isEncrypted = (flags & 0x0100) !== 0;
    if (isEncrypted) {
      throw new Error("File .doc đang được bảo vệ bằng mật khẩu.");
    }
    const tableName = (flags & 0x0200) !== 0 ? "1Table" : "0Table";
    const tableStream = readStream(entries[tableName]);
    if (!tableStream) {
      throw new Error(`Không tìm thấy luồng ${tableName} trong file .doc.`);
    }

    // Locate fcClx / lcbClx in FibRgFcLcb97 (offset 0x01A2 / 0x01A6)
    const fcClx = wdv.getUint32(0x01a2, true);
    const lcbClx = wdv.getUint32(0x01a6, true);
    let fullText = "";

    if (lcbClx > 0 && fcClx + lcbClx <= tableStream.length) {
      let clxPos = fcClx;
      const clxEnd = fcClx + lcbClx;
      const tdv = new DataView(tableStream.buffer, tableStream.byteOffset, tableStream.byteLength);
      // Skip Prc blocks (0x01)
      while (clxPos < clxEnd && tableStream[clxPos] === 0x01) {
        const cbGrpprl = tdv.getInt16(clxPos + 1, true);
        clxPos += 3 + Math.max(0, cbGrpprl);
      }
      if (clxPos < clxEnd && tableStream[clxPos] === 0x02) {
        const lcb = tdv.getUint32(clxPos + 1, true);
        const plcStart = clxPos + 5;
        const pieceCount = Math.floor((lcb - 4) / 12);
        const cpEnd = plcStart + (pieceCount + 1) * 4;
        const dec16 = new TextDecoder("utf-16le");
        const decLatin = new TextDecoder("windows-1252");
        const chunks = [];
        for (let i = 0; i < pieceCount; i++) {
          const cp0 = tdv.getUint32(plcStart + i * 4, true);
          const cp1 = tdv.getUint32(plcStart + (i + 1) * 4, true);
          const charCount = cp1 - cp0;
          if (charCount <= 0) continue;
          const pcdOff = cpEnd + i * 8;
          const fcRaw = tdv.getUint32(pcdOff + 2, true);
          const isCompressed = (fcRaw & 0x40000000) !== 0;
          if (isCompressed) {
            const byteOff = (fcRaw & 0x3fffffff) >>> 1;
            if (byteOff + charCount <= wordDoc.length) {
              chunks.push(decLatin.decode(wordDoc.subarray(byteOff, byteOff + charCount)));
            }
          } else {
            const byteOff = fcRaw & 0x3fffffff;
            const byteLen = charCount * 2;
            if (byteOff + byteLen <= wordDoc.length) {
              chunks.push(dec16.decode(wordDoc.subarray(byteOff, byteOff + byteLen)));
            }
          }
        }
        fullText = chunks.join("");
      }
    }

    if (!fullText) {
      throw new Error("Không trích xuất được bảng từ file .doc nhị phân. Hãy lưu lại thành .docx hoặc copy-dán bảng trực tiếp.");
    }

    // Strip Word binary field instructions (\x13 ... \x14 visible \x15)
    let cleaned = "";
    let fieldDepth = 0;
    let inFieldCode = false;
    for (let i = 0; i < fullText.length; i++) {
      const ch = fullText.charCodeAt(i);
      if (ch === 0x13) {
        fieldDepth++;
        inFieldCode = true;
      } else if (ch === 0x14) {
        inFieldCode = false;
      } else if (ch === 0x15) {
        fieldDepth = Math.max(0, fieldDepth - 1);
        inFieldCode = false;
      } else if (!inFieldCode) {
        cleaned += fullText[i];
      }
    }

    // Reconstruct tables from Word binary \x07 cell / row-end markers
    // In Word binary .doc, each cell ends with \x07 and each row ends with an extra \x07 (row mark).
    // Empty cells inside a row also produce consecutive \x07\x07, so we detect colCount from the
    // non-empty header row and slice every subsequent row by exact (colCount + 1) \x07-tokens.
    const tables = [];
    const segments = cleaned.split("\r");
    let rawTableTokens = [];
    let pendingCellText = "";

    const flushTableTokens = () => {
      if (rawTableTokens.length < 4) {
        rawTableTokens = [];
        return;
      }
      // First non-empty sequence up to the row-end "" token defines colCount
      let idx = 0;
      while (idx < rawTableTokens.length && rawTableTokens[idx] === "") idx++;
      const headerRow = [];
      while (idx < rawTableTokens.length && rawTableTokens[idx] !== "") {
        headerRow.push(rawTableTokens[idx]);
        idx++;
      }
      // Consume header row-end marker ""
      if (idx < rawTableTokens.length && rawTableTokens[idx] === "") idx++;

      const colCount = headerRow.length;
      if (colCount < 2) {
        rawTableTokens = [];
        return;
      }

      const tbl = [headerRow];
      while (idx + colCount <= rawTableTokens.length) {
        const row = rawTableTokens.slice(idx, idx + colCount);
        idx += colCount;
        // Consume row-end marker ""
        if (idx < rawTableTokens.length && rawTableTokens[idx] === "") idx++;
        if (row.some((c) => c !== "")) tbl.push(row);
      }
      if (tbl.length >= 2) tables.push(tbl);
      rawTableTokens = [];
    };

    for (const seg of segments) {
      if (seg.includes("\x07")) {
        const parts = seg.split("\x07");
        for (let k = 0; k < parts.length - 1; k++) {
          let txt = parts[k].replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, "");
          if (k === 0 && pendingCellText) {
            txt = `${pendingCellText} ${txt}`;
            pendingCellText = "";
          }
          rawTableTokens.push(cleanCellText(txt));
        }
        const tail = cleanCellText(parts[parts.length - 1].replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, ""));
        if (tail) {
          // Tail text after last \x07 in this \r-segment: either start of multi-line cell or new paragraph
          pendingCellText = tail;
        }
      } else {
        const cleanSeg = cleanCellText(seg.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, ""));
        if (rawTableTokens.length > 0) {
          flushTableTokens();
        }
        pendingCellText = "";
        void cleanSeg;
      }
    }
    if (rawTableTokens.length > 0) flushTableTokens();
    return tables;
  }

  async function extractTablesFromFile(file) {
    const buf = await file.arrayBuffer();
    const bytes = new Uint8Array(buf);
    if (bytes.length < 4) throw new Error("File rỗng hoặc không hợp lệ.");

    // 1. .docx (ZIP magic PK\x03\x04)
    if (bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) {
      return { format: "docx", tables: await extractTablesFromDocxBytes(bytes) };
    }

    // 2. Legacy Binary .doc (OLE2 CFBF magic D0 CF 11 E0 A1 B1 1A E1)
    if (
      bytes.length >= 8 &&
      bytes[0] === 0xd0 &&
      bytes[1] === 0xcf &&
      bytes[2] === 0x11 &&
      bytes[3] === 0xe0 &&
      bytes[4] === 0xa1 &&
      bytes[5] === 0xb1 &&
      bytes[6] === 0x1a &&
      bytes[7] === 0xe1
    ) {
      return { format: "doc-binary", tables: extractTablesFromBinaryDocBytes(bytes) };
    }

    // 3. HTML .doc / MHTML .doc / WordprocessingML XML .doc
    const text = decodeBytesToText(bytes);
    if (/<w:tbl[\s>]/i.test(text)) {
      return { format: "word-xml", tables: extractTablesFromWordXml(text) };
    }
    if (/<table[\s>]/i.test(text) || /<html/i.test(text) || /MIME-Version:/i.test(text)) {
      return { format: "doc-html", tables: extractTablesFromHtmlString(text) };
    }

    // 4. Plain TSV fallback
    const tsvTables = extractTablesFromPlainText(text);
    if (tsvTables.length > 0) return { format: "text", tables: tsvTables };

    throw new Error("Không nhận diện được bảng dữ liệu trong file này. Hãy dùng file mẫu .doc / .docx hoặc dán bảng trực tiếp.");
  }

  function extractTablesFromPlainText(text) {
    const rawLines = String(text || "").split(/\r?\n/);
    const tables = [];
    let cur = [];
    for (const ln of rawLines) {
      const trimmed = ln.trim();
      if (!trimmed) {
        if (cur.length >= 2) tables.push(cur);
        cur = [];
        continue;
      }
      if (ln.includes("\t")) {
        cur.push(ln.split("\t").map((c) => cleanCellText(c)));
      } else if (trimmed.includes("|")) {
        const cells = trimmed
          .replace(/^\|/, "")
          .replace(/\|$/, "")
          .split("|")
          .map((c) => cleanCellText(c));
        // Skip markdown separator row --- | ---
        if (cells.every((c) => /^:?-+:?$/.test(c))) continue;
        cur.push(cells);
      } else if (cur.length > 0) {
        if (cur.length >= 2) tables.push(cur);
        cur = [];
      }
    }
    if (cur.length >= 2) tables.push(cur);
    return tables;
  }

  function extractTablesFromPaste(htmlData, textData) {
    if (htmlData && /<table[\s>]/i.test(htmlData)) {
      const tbls = extractTablesFromHtmlString(htmlData);
      if (tbls.length > 0) return tbls;
    }
    if (textData) {
      return extractTablesFromPlainText(textData);
    }
    return [];
  }

  // ===========================================================================
  // 3. CLINICAL TABLE CLASSIFIER, PATIENT MATCHER & DUPLICATE CHECKER
  // ===========================================================================
  function normRoomCode(roomStr) {
    return cleanCellText(roomStr)
      .replace(/^(phòng|phong|p\.?)\s*/i, "")
      .trim()
      .toLowerCase();
  }

  function normBedCode(bedStr) {
    return cleanCellText(bedStr)
      .replace(/^(giường|giuong|g\.?)\s*/i, "")
      .trim()
      .toLowerCase();
  }

  function matchPatient(rawBed, rawRoom, rawName, patients, getEffectiveBedFn, fixedPatientId) {
    const bed = normBedCode(rawBed);
    const room = normRoomCode(rawRoom);
    const nameNorm = stripAccents(rawName);

    // If single-patient mode (opened from Patient Detail) and row has no identifier -> use fixed patient
    if (fixedPatientId && !bed && !room && !nameNorm) {
      const fixedPt = patients.find((p) => p.id === fixedPatientId);
      if (fixedPt) return { patient: fixedPt, reason: "Hồ sơ đang mở" };
    }

    // 1. Exact Room + Bed
    if (bed && room) {
      const hit = patients.find((p) => {
        const pRoom = normRoomCode(p.room);
        const pBed = normBedCode(getEffectiveBedFn ? getEffectiveBedFn(p) : p.bed);
        const pRawBed = normBedCode(p.bed);
        return pRoom === room && (pBed === bed || pRawBed === bed);
      });
      if (hit) return { patient: hit, reason: "Khớp Giường + Phòng" };
    }

    // 2. Exact unique Bed across ward
    if (bed) {
      const hits = patients.filter((p) => {
        const pBed = normBedCode(getEffectiveBedFn ? getEffectiveBedFn(p) : p.bed);
        const pRawBed = normBedCode(p.bed);
        return pBed === bed || pRawBed === bed;
      });
      if (hits.length === 1) return { patient: hits[0], reason: "Khớp Giường" };
      if (hits.length > 1 && nameNorm) {
        const refined = hits.find((p) => {
          const pn = stripAccents(p.name);
          return pn === nameNorm || pn.endsWith(" " + nameNorm) || nameNorm.endsWith(" " + pn);
        });
        if (refined) return { patient: refined, reason: "Khớp Giường + Tên" };
      }
    }

    // 3. Exact Full Name (accent-insensitive)
    if (nameNorm) {
      const exactHits = patients.filter((p) => stripAccents(p.name) === nameNorm);
      if (exactHits.length === 1) return { patient: exactHits[0], reason: "Khớp Họ tên" };
      if (exactHits.length > 1 && room) {
        const rHit = exactHits.find((p) => normRoomCode(p.room) === room);
        if (rHit) return { patient: rHit, reason: "Khớp Họ tên + Phòng" };
      }

      // 4. Short Name / Last Token Match (e.g. "Nhẫn" matches "Nguyễn Văn Nhẫn" or vice versa)
      const partialHits = patients.filter((p) => {
        const pn = stripAccents(p.name);
        return pn.endsWith(" " + nameNorm) || nameNorm.endsWith(" " + pn);
      });
      if (partialHits.length === 1) return { patient: partialHits[0], reason: "Khớp Tên" };
      if (partialHits.length > 1 && room) {
        const rHit = partialHits.find((p) => normRoomCode(p.room) === room);
        if (rHit) return { patient: rHit, reason: "Khớp Tên + Phòng" };
      }
    }

    // Fallback to fixed patient if opened from Patient Detail and name matches loosely or was not specified
    if (fixedPatientId) {
      const fixedPt = patients.find((p) => p.id === fixedPatientId);
      if (fixedPt && !bed && !room) {
        return { patient: fixedPt, reason: "Hồ sơ đang mở" };
      }
    }

    return { patient: null, reason: "Chưa khớp BN" };
  }

  function detectColumns(headerRow) {
    const map = {};
    const slotCols = []; // { idx, slot }

    headerRow.forEach((cell, idx) => {
      const h = stripAccents(cell);
      if (!h) return;

      // Glucose 4-slot columns
      if (/^(0?6\s*[:h]\s*00|6h|sang\s*6h)$/.test(h)) {
        slotCols.push({ idx, slot: "06:00" });
        return;
      }
      if (/^(11\s*[:h]\s*00|11h|trua\s*11h)$/.test(h)) {
        slotCols.push({ idx, slot: "11:00" });
        return;
      }
      if (/^(17\s*[:h]\s*00|17h|chieu\s*17h)$/.test(h)) {
        slotCols.push({ idx, slot: "17:00" });
        return;
      }
      if (/^(21\s*[:h]\s*00|21h|toi\s*21h)$/.test(h)) {
        slotCols.push({ idx, slot: "21:00" });
        return;
      }
      if (/^(bat ky|khac|gio khac)$/.test(h)) {
        slotCols.push({ idx, slot: "Bất kỳ" });
        return;
      }

      if (map.bed == null && /^(giuong|so giuong|g)$/.test(h)) map.bed = idx;
      else if (map.room == null && /^(phong|buong|p)$/.test(h)) map.room = idx;
      else if (map.roomBed == null && /(phong.*giuong|giuong.*phong)/.test(h)) map.roomBed = idx;
      else if (map.name == null && /(ho.*ten|benh nhan|ten bn|ho ten)/.test(h)) map.name = idx;
      else if (map.date == null && /^(ngay|ngay do|ngay thu|date)$/.test(h)) map.date = idx;
      else if (map.time == null && /^(gio|gio do|gio thu|thoi gian|thoi diem|time)$/.test(h)) map.time = idx;
      else if (map.session == null && /^(buoi|ca)$/.test(h)) map.session = idx;
      else if (map.sys == null && /(tam thu|hatt|sys)/.test(h)) map.sys = idx;
      else if (map.dia == null && /(tam truong|hattr|dia)/.test(h)) map.dia = idx;
      else if (map.bp == null && /(huyet ap|^ha\b|^bp\b)/.test(h)) map.bp = idx;
      else if (map.hr == null && /(^mach\b|nhip tim|^hr\b)/.test(h)) map.hr = idx;
      else if (map.rr == null && /(nhip tho|^nt\b|^rr\b)/.test(h)) map.rr = idx;
      else if (map.spo2 == null && /(spo2|oxy)/.test(h)) map.spo2 = idx;
      else if (map.temp == null && /(nhiet do|^t\b|temp)/.test(h)) map.temp = idx;
      else if (map.glucose == null && /(duong mau|duong huyet|dmmm|glucose|^dm\b)/.test(h)) map.glucose = idx;
      else if (map.txDetail == null && /(chi tiet|lieu|thuoc xu tri)/.test(h)) map.txDetail = idx;
      else if (map.txType == null && /(xu tri|can thiep)/.test(h)) map.txType = idx;
      else if (map.note == null && /(ghi chu|trieu chung|dien bien|note)/.test(h)) map.note = idx;
    });

    let type = null;
    const namedSlots = slotCols.filter((x) => x.slot !== "Bất kỳ").length;
    if (namedSlots >= 2) {
      type = "glucose_horizontal";
    } else if (map.glucose != null) {
      type = "glucose_vertical";
    } else if (map.bp != null || (map.sys != null && map.dia != null) || map.hr != null) {
      type = "vitals";
    }

    return { type, map, slotCols };
  }

  function splitRoomBedCell(val) {
    const s = cleanCellText(val);
    if (!s) return { bed: "", room: "" };
    let bed = "";
    let room = "";
    const mBed = s.match(/(?:giường|giuong|g\.?)\s*(\d+(?:\.\d+)?)/i);
    const mRoom = s.match(/(?:phòng|phong|p\.?)\s*(\d+)/i);
    if (mBed) bed = mBed[1];
    if (mRoom) room = mRoom[1];
    return { bed, room };
  }

  function parseClinicalTables(tables, db, options) {
    const opts = options || {};
    const defaultDate = opts.defaultDate || S.formatDateISO(new Date());
    const fixedPatientId = opts.fixedPatientId || "";
    const patients = (db && db.patients) || [];
    const existingVitals = (db && db.vitals) || [];
    const existingGlucose = (db && db.glucoseLogs) || [];
    const getEffBed = opts.getEffectiveBedFn || null;

    const records = [];
    const seenVitalKeys = new Set();
    const seenGlucoseKeys = new Set();
    let recognizedTables = 0;

    for (const table of tables) {
      // Find header row within first 3 rows
      let headerIdx = -1;
      let detected = null;
      for (let r = 0; r < Math.min(3, table.length); r++) {
        const d = detectColumns(table[r]);
        if (d.type) {
          headerIdx = r;
          detected = d;
          break;
        }
      }
      if (headerIdx < 0 || !detected) continue;
      recognizedTables++;

      const { type, map, slotCols } = detected;
      let lastBed = "";
      let lastRoom = "";
      let lastName = "";
      let lastDate = defaultDate;

      for (let r = headerIdx + 1; r < table.length; r++) {
        const row = table[r];
        const get = (idx) => (idx != null && idx < row.length ? cleanCellText(row[idx]) : "");

        let rawBed = get(map.bed);
        let rawRoom = get(map.room);
        if ((!rawBed || !rawRoom) && map.roomBed != null) {
          const sp = splitRoomBedCell(get(map.roomBed));
          if (!rawBed) rawBed = sp.bed;
          if (!rawRoom) rawRoom = sp.room;
        }
        let rawName = get(map.name);
        const rawDate = get(map.date);

        // Determine if row has any clinical payload before inheriting
        let hasPayload = false;
        if (type === "vitals") {
          hasPayload = Boolean(get(map.bp) || get(map.sys) || get(map.hr) || get(map.spo2) || get(map.temp));
        } else if (type === "glucose_vertical") {
          hasPayload = Boolean(get(map.glucose));
        } else if (type === "glucose_horizontal") {
          hasPayload = slotCols.some((sc) => Boolean(get(sc.idx)));
        }

        // Track identity even if a row is blank payload? Only update when identity is present
        if (rawBed || rawRoom || rawName) {
          lastBed = rawBed;
          lastRoom = rawRoom;
          lastName = rawName;
        }
        if (rawDate) {
          lastDate = parseDateToISO(rawDate, defaultDate);
        }

        if (!hasPayload) continue;

        const effBed = rawBed || lastBed;
        const effRoom = rawRoom || lastRoom;
        const effName = rawName || lastName;
        const dateISO = rawDate ? parseDateToISO(rawDate, defaultDate) : lastDate || defaultDate;

        const matched = matchPatient(effBed, effRoom, effName, patients, getEffBed, fixedPatientId);
        const patientId = matched.patient ? matched.patient.id : "";
        const rawLabel = [effName, effBed ? `G${normBedCode(effBed)}` : "", effRoom ? `P.${normRoomCode(effRoom)}` : ""].filter(Boolean).join(" - ") || "(Không ghi tên/giường)";

        if (type === "vitals") {
          let sys = null;
          let dia = null;
          if (map.bp != null) {
            const pair = parseBpPair(get(map.bp));
            if (pair) {
              sys = pair.sys;
              dia = pair.dia;
            }
          }
          if (sys == null && map.sys != null) sys = parseNumberVN(get(map.sys));
          if (dia == null && map.dia != null) dia = parseNumberVN(get(map.dia));
          const hr = parseNumberVN(get(map.hr));
          const rr = parseNumberVN(get(map.rr));
          const spo2 = parseNumberVN(get(map.spo2));
          const temp = parseNumberVN(get(map.temp));
          const note = get(map.note);
          const time = parseTimeHM(get(map.time)) || "07:00";
          const session = get(map.session) || S.guessSession(time);

          if (!sys || !dia) continue;
          const validHr = hr && hr >= 25 && hr <= 250 ? Math.round(hr) : 75;
          const hrMissing = !(hr && hr >= 25 && hr <= 250);

          const vitalData = {
            date: dateISO,
            time,
            session,
            sys: Math.round(sys),
            dia: Math.round(dia),
            hr: validHr,
            rr: rr != null && rr >= 5 && rr <= 70 ? Math.round(rr) : null,
            spo2: spo2 != null && spo2 >= 50 && spo2 <= 100 ? Math.round(spo2) : null,
            temp: temp != null && temp >= 32 && temp <= 43 ? Math.round(temp * 10) / 10 : null,
            note,
          };

          const vKey = patientId ? `${patientId}|${dateISO}|${time}|${vitalData.sys}|${vitalData.dia}|${vitalData.hr}` : "";
          let dupStatus = "new";
          let conflictNote = "";
          if (patientId) {
            if (seenVitalKeys.has(vKey)) {
              dupStatus = "duplicate";
              conflictNote = "Trùng dòng trong cùng file";
            } else {
              const conf = S.inspectVitalConflict(
                existingVitals,
                Object.assign({ patientId }, vitalData)
              );
              dupStatus = conf.status;
              if (conf.existing) {
                conflictNote = `Đã có lúc ${conf.existing.time || ""}: ${conf.existing.sys}/${conf.existing.dia} · M ${conf.existing.hr}`;
              }
            }
          }
          if (vKey) seenVitalKeys.add(vKey);
          const isDuplicate = dupStatus === "duplicate";

          records.push({
            id: `imp_${records.length}_${Date.now().toString(36)}`,
            kind: "vital",
            selected: Boolean(patientId) && dupStatus !== "duplicate",
            isDuplicate,
            dupStatus,
            conflictNote,
            patientId,
            matchReason: matched.reason,
            rawLabel,
            hrMissing,
            data: vitalData,
          });
        } else if (type === "glucose_vertical") {
          const rawVal = get(map.glucose);
          const numVal = parseNumberVN(rawVal);
          if (!numVal || numVal <= 0) continue;
          const isMgDl = /mg\/?dl/i.test(rawVal) || numVal > 35;
          const mmolVal = isMgDl ? S.toMmolL(numVal, "mg/dL") : Math.round(numVal * 10) / 10;
          const time = parseTimeHM(get(map.time)) || "06:00";
          const slot = mapGlucoseSlotFromTime(time);
          const rawTx = get(map.txType);
          const txDetail = get(map.txDetail);
          let txType = parseTreatmentType(rawTx);
          if (txType === "none" && txDetail) txType = parseTreatmentType(txDetail);
          const note = get(map.note);

          const glData = {
            date: dateISO,
            time,
            slot,
            value: mmolVal,
            unit: "mmol/L",
            treatmentType: txType,
            treatmentDetail: txDetail,
            note,
          };

          const gKey = patientId ? `${patientId}|${dateISO}|${time}|${mmolVal.toFixed(1)}` : "";
          let dupStatus = "new";
          let conflictNote = "";
          if (patientId) {
            if (seenGlucoseKeys.has(gKey)) {
              dupStatus = "duplicate";
              conflictNote = "Trùng dòng trong cùng file";
            } else {
              const conf = S.inspectGlucoseConflict(
                existingGlucose,
                Object.assign({ patientId }, glData)
              );
              dupStatus = conf.status;
              if (conf.existing) {
                conflictNote = `Đã có lúc ${conf.existing.time || ""}: ${S.toMmolL(conf.existing.value, conf.existing.unit)} mmol/L`;
              }
            }
          }
          if (gKey) seenGlucoseKeys.add(gKey);
          const isDuplicate = dupStatus === "duplicate";

          records.push({
            id: `imp_${records.length}_${Date.now().toString(36)}`,
            kind: "glucose",
            selected: Boolean(patientId) && dupStatus !== "duplicate",
            isDuplicate,
            dupStatus,
            conflictNote,
            patientId,
            matchReason: matched.reason,
            rawLabel,
            data: glData,
          });
        } else if (type === "glucose_horizontal") {
          const rowNote = get(map.note);
          for (const sc of slotCols) {
            const cellVal = get(sc.idx);
            if (!cellVal) continue;
            const parsed = parseCompactGlucoseCell(cellVal, sc.slot);
            if (!parsed) continue;
            const note = [parsed.note, rowNote].filter(Boolean).join(" · ");

            const glData = {
              date: dateISO,
              time: parsed.time,
              slot: parsed.slot,
              value: parsed.value,
              unit: "mmol/L",
              treatmentType: parsed.treatmentType,
              treatmentDetail: parsed.treatmentDetail,
              note,
            };

            const gKey = patientId ? `${patientId}|${dateISO}|${parsed.time}|${parsed.value.toFixed(1)}` : "";
            let dupStatus = "new";
            let conflictNote = "";
            if (patientId) {
              if (seenGlucoseKeys.has(gKey)) {
                dupStatus = "duplicate";
                conflictNote = "Trùng dòng trong cùng file";
              } else {
                const conf = S.inspectGlucoseConflict(
                  existingGlucose,
                  Object.assign({ patientId }, glData)
                );
                dupStatus = conf.status;
                if (conf.existing) {
                  conflictNote = `Đã có lúc ${conf.existing.time || ""}: ${S.toMmolL(conf.existing.value, conf.existing.unit)} mmol/L`;
                }
              }
            }
            if (gKey) seenGlucoseKeys.add(gKey);
            const isDuplicate = dupStatus === "duplicate";

            records.push({
              id: `imp_${records.length}_${Date.now().toString(36)}`,
              kind: "glucose",
              selected: Boolean(patientId) && dupStatus !== "duplicate",
              isDuplicate,
              dupStatus,
              conflictNote,
              patientId,
              matchReason: matched.reason,
              rawLabel,
              data: glData,
            });
          }
        }
      }
    }

    return {
      recognizedTables,
      totalTables: tables.length,
      records,
    };
  }

  // ===========================================================================
  // 4. LIVE .DOC TEMPLATE GENERATOR (PRE-FILLED WITH CURRENT WARD PATIENTS)
  // ===========================================================================
  function escHtml(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function buildWordTemplateInnerHtml(patients, options) {
    const opts = options || {};
    const dateISO = opts.dateISO || S.formatDateISO(new Date());
    const dateVN = S.formatDateVN(dateISO);
    const getEffBed = opts.getEffectiveBedFn || ((p) => p.bed || "");
    const cleanRoom = (r) => String(r || "").replace(/^(phòng|phong|p\.?)\s*/i, "").trim();
    const isSinglePatient = Boolean(opts.singlePatient);

    const list = Array.isArray(patients) && patients.length > 0 ? patients : null;

    let vitalsRowsHtml = "";
    let glucose4RowsHtml = "";
    let glucoseDetailRowsHtml = "";

    if (isSinglePatient && list && list.length === 1) {
      const p = list[0];
      const bed = getEffBed(p);
      const room = cleanRoom(p.room);
      const slotsV = ["07:00", "14:00", "20:00"];
      vitalsRowsHtml = slotsV
        .map(
          (t, i) => `
          <tr>
            <td class="c">${i === 0 ? escHtml(bed) : ""}</td>
            <td class="c">${i === 0 ? escHtml(room) : ""}</td>
            <td>${i === 0 ? escHtml(p.name) : ""}</td>
            <td class="c">${dateVN}</td>
            <td class="c">${t}</td>
            <td class="c"></td>
            <td class="c"></td>
            <td class="c"></td>
            <td class="c"></td>
            <td class="c"></td>
            <td></td>
          </tr>`
        )
        .join("");

      const slotsG = ["06:00", "11:00", "17:00", "21:00"];
      glucoseDetailRowsHtml = slotsG
        .map(
          (t, i) => `
          <tr>
            <td class="c">${i === 0 ? escHtml(bed) : ""}</td>
            <td class="c">${i === 0 ? escHtml(room) : ""}</td>
            <td>${i === 0 ? escHtml(p.name) : ""}</td>
            <td class="c">${dateVN}</td>
            <td class="c">${t}</td>
            <td class="c"></td>
            <td class="c"></td>
            <td></td>
            <td></td>
          </tr>`
        )
        .join("");
    } else if (list) {
      vitalsRowsHtml = list
        .map((p) => {
          const bed = getEffBed(p);
          const room = cleanRoom(p.room);
          return `
          <tr>
            <td class="c">${escHtml(bed)}</td>
            <td class="c">${escHtml(room)}</td>
            <td>${escHtml(p.name)}</td>
            <td class="c">${dateVN}</td>
            <td class="c">07:00</td>
            <td class="c"></td>
            <td class="c"></td>
            <td class="c"></td>
            <td class="c"></td>
            <td class="c"></td>
            <td></td>
          </tr>`;
        })
        .join("");

      glucose4RowsHtml = list
        .map((p) => {
          const bed = getEffBed(p);
          const room = cleanRoom(p.room);
          return `
          <tr>
            <td class="c">${escHtml(bed)}</td>
            <td class="c">${escHtml(room)}</td>
            <td>${escHtml(p.name)}</td>
            <td class="c">${dateVN}</td>
            <td class="c"></td>
            <td class="c"></td>
            <td class="c"></td>
            <td class="c"></td>
            <td class="c"></td>
          </tr>`;
        })
        .join("");

      glucoseDetailRowsHtml = `
        <tr>
          <td class="c">${escHtml(getEffBed(list[0]))}</td>
          <td class="c">${escHtml(cleanRoom(list[0].room))}</td>
          <td>${escHtml(list[0].name)}</td>
          <td class="c">${dateVN}</td>
          <td class="c">06:00</td>
          <td class="c"></td>
          <td class="c">Không</td>
          <td></td>
          <td></td>
        </tr>`;
    } else {
      vitalsRowsHtml = `
        <tr>
          <td class="c">41</td><td class="c">303</td><td>Nguyễn Văn A</td>
          <td class="c">${dateVN}</td><td class="c">07:00</td>
          <td class="c">140/85</td><td class="c">80</td><td class="c">18</td><td class="c">98</td><td class="c">36.7</td><td></td>
        </tr>`;
      glucose4RowsHtml = `
        <tr>
          <td class="c">41</td><td class="c">303</td><td>Nguyễn Văn A</td>
          <td class="c">${dateVN}</td><td class="c">7.2</td><td class="c">11.5 (Tiêm 6UI)</td><td class="c">8.9</td><td class="c">7.8</td><td class="c"></td>
        </tr>`;
      glucoseDetailRowsHtml = `
        <tr>
          <td class="c">41</td><td class="c">303</td><td>Nguyễn Văn A</td>
          <td class="c">${dateVN}</td><td class="c">06:00</td>
          <td class="c">7.2</td><td class="c">Không</td><td></td><td></td>
        </tr>`;
    }

    return `
      <h1>MẪU NHẬP HUYẾT ÁP – MẠCH &amp; ĐƯỜNG MÁU MAO MẠCH</h1>
      <div class="meta">Ngày: <strong>${dateVN}</strong>${isSinglePatient && list ? ` · Bệnh nhân: <strong>${escHtml(list[0].name)}</strong>` : list ? ` · Tổng số: <strong>${list.length} bệnh nhân</strong>` : ""}</div>
      <div class="summary">
        <strong>Hướng dẫn nhanh:</strong> Điền chỉ số vào bảng rồi lưu lại (<strong>.doc</strong> hoặc <strong>.docx</strong>) và mở <strong>Nhập Word</strong> trong công cụ <strong>Đi buồng</strong>.
        Các cột không bắt buộc (Nhịp thở, SpO2, Nhiệt độ, Ghi chú) có thể để trống. Muốn nhập nhiều mốc giờ cho cùng 1 bệnh nhân, chỉ cần chèn thêm dòng bên dưới và điền cột Giờ + Chỉ số.
      </div>

      <h2 style="font-size:12pt;color:#0b4f8a;margin:10pt 0 4pt;">BẢNG 1. DẤU HIỆU SINH TỒN (HUYẾT ÁP – MẠCH – DHST)</h2>
      <table>
        <thead>
          <tr>
            <th style="width:7%;">Giường</th>
            <th style="width:8%;">Phòng</th>
            <th style="width:18%;">Họ và tên</th>
            <th style="width:11%;">Ngày</th>
            <th style="width:7%;">Giờ</th>
            <th style="width:11%;">Huyết áp</th>
            <th style="width:7%;">Mạch</th>
            <th style="width:7%;">Nhịp thở</th>
            <th style="width:6%;">SpO2</th>
            <th style="width:7%;">Nhiệt độ</th>
            <th style="width:11%;">Ghi chú</th>
          </tr>
        </thead>
        <tbody>${vitalsRowsHtml}</tbody>
      </table>

      ${
        glucose4RowsHtml
          ? `
      <h2 style="font-size:12pt;color:#0b4f8a;margin:12pt 0 4pt;">BẢNG 2. ĐƯỜNG MÁU MAO MẠCH — 4 CỮ TRONG NGÀY (mmol/L)</h2>
      <table>
        <thead>
          <tr>
            <th style="width:8%;">Giường</th>
            <th style="width:8%;">Phòng</th>
            <th style="width:20%;">Họ và tên</th>
            <th style="width:12%;">Ngày</th>
            <th style="width:10%;">06:00</th>
            <th style="width:10%;">11:00</th>
            <th style="width:10%;">17:00</th>
            <th style="width:10%;">21:00</th>
            <th style="width:12%;">Bất kỳ</th>
          </tr>
        </thead>
        <tbody>${glucose4RowsHtml}</tbody>
      </table>`
          : ""
      }

      <h2 style="font-size:12pt;color:#0b4f8a;margin:12pt 0 4pt;">BẢNG ${glucose4RowsHtml ? "3 (TÙY CHỌN)" : "2"}. ĐƯỜNG MÁU MAO MẠCH — CHI TIẾT TỪNG MỐC GIỜ &amp; XỬ TRÍ</h2>
      <table>
        <thead>
          <tr>
            <th style="width:7%;">Giường</th>
            <th style="width:8%;">Phòng</th>
            <th style="width:18%;">Họ và tên</th>
            <th style="width:11%;">Ngày</th>
            <th style="width:8%;">Giờ</th>
            <th style="width:11%;">Đường máu</th>
            <th style="width:11%;">Xử trí</th>
            <th style="width:15%;">Chi tiết xử trí</th>
            <th style="width:11%;">Ghi chú</th>
          </tr>
        </thead>
        <tbody>${glucoseDetailRowsHtml}</tbody>
      </table>
    `;
  }

  global.DiBuongWordImport = {
    extractTablesFromFile,
    extractTablesFromPaste,
    parseClinicalTables,
    buildWordTemplateInnerHtml,
  };
})(window);
