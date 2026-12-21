// Lớp gọi API: Google Apps Script khi có API_URL, ngược lại chạy bản demo (dùng chung lõi core.js, lưu localStorage).
(function () {
  const API_URL = ((window.FETE_CONFIG && window.FETE_CONFIG.API_URL) || '').trim();
  const DEMO = !API_URL;

  async function realGet() {
    const r = await fetch(API_URL + '?action=public');
    return r.json();
  }

  // Lưu tạm dữ liệu công khai lần trước để lần mở sau hiện ngay, rồi cập nhật ngầm
  const CACHE_KEY = 'fete_public_cache_v1';
  function readCache() {
    try { const c = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null'); return c && c.ok ? c : null; } catch (e) { return null; }
  }
  function writeCache(d) {
    try { if (d && d.ok) localStorage.setItem(CACHE_KEY, JSON.stringify(d)); } catch (e) { /* hết dung lượng: bỏ qua */ }
  }
  async function realPost(body) {
    // text/plain để tránh preflight CORS với Apps Script
    const r = await fetch(API_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body) });
    return r.json();
  }

  // ---------------- DEMO ----------------
  const KEY = 'fete_demo_db_v2';
  function seed() {
    const day = 864e5, now = Date.now();
    return {
      settings: { ...FETE_DEFAULT_SETTINGS, contestName: 'DẤU ẤN 20 - DESIGN OUR JOURNEY (bản demo)', intro: 'Dữ liệu mẫu để xem thử. Kết nối Google Sheet để chạy thật.', maxVotesPerEmail: '2', publishResults: 'afterClose' },
      categories: [
        { id: 'c1', name: 'Ảnh đẹp', description: 'Ảnh chụp về đồng nghiệp và văn phòng', startAt: '', endAt: new Date(now + 3 * day).toISOString(), order: 1 },
        { id: 'c2', name: 'Video sáng tạo', description: 'Video ngắn dưới 3 phút', startAt: new Date(now - 5 * day).toISOString(), endAt: new Date(now - day).toISOString(), order: 2 }
      ],
      entries: [
        { id: 'a1', title: 'Bài mẫu số 1', author: 'Nguyễn Văn A', department: 'Phòng Môi giới', categoryId: 'c1', description: 'Mô tả bài dự thi mẫu.', imageUrl: '', videoUrl: '', order: 1, visible: 'true' },
        { id: 'a2', title: 'Bài mẫu số 2', author: 'Trần Thị B', department: 'Phòng Kế toán', categoryId: 'c1', description: 'Một bài dự thi mẫu khác.', imageUrl: '', videoUrl: '', order: 2, visible: 'true' },
        { id: 'a3', title: 'Video mẫu', author: 'Lê Văn C', department: 'Phòng IT', categoryId: 'c2', description: 'Hạng mục này đã đóng nên công bố kết quả.', imageUrl: '', videoUrl: '', order: 3, visible: 'true' }
      ],
      votes: [
        { id: 'v1', time: new Date(now - 2 * day).toISOString(), entryId: 'a3', entryTitle: 'Video mẫu', categoryId: 'c2', name: 'Phạm D', email: '', department: 'Phòng Kế toán' }
      ]
    };
  }
  const load = () => JSON.parse(localStorage.getItem(KEY) || 'null') || seed();
  function mutate(fn) { const db = load(); const r = fn(db); localStorage.setItem(KEY, JSON.stringify(db)); return r; }
  const LocalStore = {
    read: t => load()[t].map(x => ({ ...x })),
    append: (t, o) => mutate(db => { db[t].push(JSON.parse(JSON.stringify(o))); }),
    update: (t, id, o) => mutate(db => { const i = db[t].findIndex(x => String(x.id) === String(id)); if (i < 0) throw new Error('Không tìm thấy dữ liệu'); db[t][i] = JSON.parse(JSON.stringify(o)); }),
    remove: (t, id) => mutate(db => { const i = db[t].findIndex(x => String(x.id) === String(id)); if (i < 0) throw new Error('Không tìm thấy dữ liệu'); db[t].splice(i, 1); }),
    getSettings: () => load().settings,
    setSettings: o => mutate(db => { db.settings = { ...db.settings, ...o }; }),
    checkPassword: pw => pw === 'admin',
    withLock: fn => fn(),
    uploadImage: dataUrl => dataUrl,
    uuid: () => Math.random().toString(36).slice(2, 12)
  };
  function demoCall(fn) {
    return new Promise(res => setTimeout(() => {
      try { res(fn(FeteCore(LocalStore))); } catch (e) { res({ ok: false, error: e.message }); }
    }, 150));
  }

  window.FeteAPI = {
    demo: DEMO,
    getPublic: async () => { const d = await (DEMO ? demoCall(c => c.handleGet({ action: 'public' })) : realGet()); if (!DEMO) writeCache(d); return d; },
    getCachedPublic: () => (DEMO ? null : readCache()),
    post: body => (DEMO ? demoCall(c => c.handlePost(body)) : realPost(body)),
    resetDemo: () => localStorage.removeItem(KEY)
  };

  // ---------------- Tiện ích dùng chung ----------------
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  window.FeteUtil = {
    esc,
    // Link YouTube / Google Drive -> link nhúng
    embedUrl(url) {
      if (!url) return '';
      let m = url.match(/(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/)|youtu\.be\/)([\w-]{6,})/);
      if (m) return 'https://www.youtube.com/embed/' + m[1];
      m = url.match(/drive\.google\.com\/(?:file\/d\/|open\?id=)([\w-]+)/);
      if (m) return 'https://drive.google.com/file/d/' + m[1] + '/preview';
      return '';
    },
    // Link ảnh Google Drive dạng chia sẻ -> link hiển thị được; ảnh từ YouTube nếu chỉ có video
    // width: bề rộng ảnh Drive cần lấy (thẻ bài dùng ảnh nhỏ, trang chi tiết dùng ảnh lớn)
    imageUrl(url, videoUrl, width) {
      if (!url && videoUrl) {
        const y = String(videoUrl).match(/(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/)|youtu\.be\/)([\w-]{6,})/);
        if (y) return 'https://img.youtube.com/vi/' + y[1] + '/hqdefault.jpg';
        return '';
      }
      if (!url) return '';
      const m = url.match(/drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?(?:export=view&)?id=|thumbnail\?id=)([\w-]+)/);
      if (m) return 'https://drive.google.com/thumbnail?id=' + m[1] + '&sz=w' + (width || 1600);
      return url;
    },
    fmt(d) { return d ? new Date(d).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' }) : ''; },
    // Xuất file Excel .xlsx thật (không cần thư viện ngoài). sheets = [{name, rows:[[...]]}]
    downloadXlsx(fileName, sheets) {
      const enc = new TextEncoder();
      const xmlEsc = s => esc(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
      const col = n => { let s = ''; n++; while (n) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };
      const sheetXml = rows => '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' +
        rows.map((r, i) => `<row r="${i + 1}">` + r.map((v, j) => {
          const ref = col(j) + (i + 1);
          return typeof v === 'number' && isFinite(v) ? `<c r="${ref}"><v>${v}</v></c>` : `<c r="${ref}" t="inlineStr"${i === 0 ? ' s="1"' : ''}><is><t xml:space="preserve">${xmlEsc(v)}</t></is></c>`;
        }).join('') + '</row>').join('') + '</sheetData></worksheet>';
      const names = sheets.map((s, i) => (s.name || 'Sheet' + (i + 1)).replace(/[\\/?*[\]:]/g, ' ').slice(0, 31));
      const files = {
        '[Content_Types].xml': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
          sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('') + '</Types>',
        '_rels/.rels': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
        'xl/workbook.xml': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' +
          names.map((n, i) => `<sheet name="${xmlEsc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('') + '</sheets></workbook>',
        'xl/_rels/workbook.xml.rels': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
          sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('') +
          `<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
        'xl/styles.xml': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf/><xf fontId="1" applyFont="1"/></cellXfs></styleSheet>'
      };
      sheets.forEach((s, i) => { files[`xl/worksheets/sheet${i + 1}.xml`] = sheetXml(s.rows); });
      // ZIP (không nén)
      const crcT = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
      const crc = b => { let c = 0xFFFFFFFF; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
      const parts = [], central = []; let off = 0;
      const u16 = n => [n & 255, (n >> 8) & 255], u32 = n => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255];
      for (const [name, text] of Object.entries(files)) {
        const nb = enc.encode(name), data = enc.encode(text), c = crc(data);
        const common = [...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(c), ...u32(data.length), ...u32(data.length), ...u16(nb.length), ...u16(0)];
        const local = new Uint8Array([...u32(0x04034b50), ...common, ...nb]);
        central.push(new Uint8Array([...u32(0x02014b50), ...u16(20), ...common, ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(off), ...nb]));
        parts.push(local, data); off += local.length + data.length;
      }
      const cdSize = central.reduce((a, b) => a + b.length, 0), n = central.length;
      const end = new Uint8Array([...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(n), ...u16(n), ...u32(cdSize), ...u32(off), ...u16(0)]);
      const blob = new Blob([...parts, ...central, end], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = fileName; document.body.appendChild(a); a.click(); a.remove();
    }
  };
})();
