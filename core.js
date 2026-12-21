/**
 * FETE HCM - lõi xử lý (dùng chung cho Google Apps Script và chế độ demo trên trình duyệt).
 * store cần có: read(table), append(table,obj), update(table,id,obj), remove(table,id),
 *               getSettings(), setSettings(obj), checkPassword(pw), withLock(fn), uploadImage(dataUrl,name), uuid()
 */
var FETE_DEFAULT_SETTINGS = {
  contestName: 'DẤU ẤN 20 - DESIGN OUR JOURNEY',
  intro: 'Hãy xem các bài dự thi và bình chọn cho bài bạn yêu thích nhất!',
  votingOpen: 'true',            // công tắc tổng
  startAt: '',                   // giờ mở chung (hạng mục có thể đặt riêng)
  endAt: '',                     // giờ đóng chung
  maxVotesPerEmail: '1',         // số bài tối đa MỖI NGƯỜI (họ tên + phòng ban) được chọn TRONG MỖI HẠNG MỤC
  allowedEmailDomain: '',        // không còn dùng (bình chọn chỉ cần họ tên + phòng ban)
  publishResults: 'never'        // never | afterClose | always
};
var FETE_DESC_MAX = 350; // giới hạn mô tả tính theo SỐ TỪ
function feteCountWords(t) { t = String(t === null || t === undefined ? '' : t).trim(); return t ? t.split(/\s+/).length : 0; }
var FETE_TABLES = {
  entries: ['id', 'title', 'author', 'department', 'categoryId', 'description', 'imageUrl', 'videoUrl', 'order', 'visible', 'createdAt'],
  votes: ['id', 'time', 'entryId', 'entryTitle', 'categoryId', 'name', 'email', 'userAgent', 'department'],
  categories: ['id', 'name', 'description', 'startAt', 'endAt', 'order']
};

function FeteCore(store) {
  function str(v) { return v === null || v === undefined ? '' : String(v); }
  function normEmail(e) { return str(e).trim().toLowerCase(); }
  // Chuẩn hóa để so trùng: bỏ dấu, chữ thường, gộp khoảng trắng ("Nguyễn  Văn A" = "nguyen van a")
  function normText(t) { return str(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().replace(/\s+/g, ' ').trim(); }
  // Mỗi người bình chọn được nhận diện bằng họ tên + phòng ban (phiếu cũ chưa có phòng ban thì dùng email)
  function voterKey(v) { var d = normText(v.department); return d ? normText(v.name) + '|' + d : 'email:' + normEmail(v.email); }
  function iso(v) { if (!v) return ''; var d = v instanceof Date ? v : new Date(v); return isNaN(d) ? '' : d.toISOString(); }

  function settings() {
    var s = store.getSettings() || {};
    var out = {};
    Object.keys(FETE_DEFAULT_SETTINGS).forEach(function (k) { out[k] = k in s ? str(s[k]) : FETE_DEFAULT_SETTINGS[k]; });
    out.startAt = iso(out.startAt); out.endAt = iso(out.endAt);
    return out;
  }
  function entryOut(r) {
    return {
      id: str(r.id), title: str(r.title), author: str(r.author), department: str(r.department),
      categoryId: str(r.categoryId), description: str(r.description), imageUrl: str(r.imageUrl),
      videoUrl: str(r.videoUrl), order: Number(r.order) || 0, visible: str(r.visible) !== 'false'
    };
  }
  function catOut(r) {
    return { id: str(r.id), name: str(r.name), description: str(r.description), startAt: iso(r.startAt), endAt: iso(r.endAt), order: Number(r.order) || 0 };
  }
  function byOrder(a, b) { return a.order - b.order; }
  function categories() {
    var cats = store.read('categories').map(catOut).sort(byOrder);
    return cats;
  }
  // Hạng mục "chung" cho bài không gắn hạng mục
  // Gán bài có hạng mục không tồn tại về hạng mục chung ('')
  function allCategories(entries) {
    var cats = categories();
    var ids = {}; cats.forEach(function (c) { ids[c.id] = true; });
    entries.forEach(function (e) { if (!ids[e.categoryId]) e.categoryId = ''; });
    if (entries.some(function (e) { return e.categoryId === ''; })) {
      cats.push({ id: '', name: cats.length ? 'Khác' : 'Tất cả bài dự thi', description: '', startAt: '', endAt: '', order: 9999 });
    }
    return cats;
  }
  function catOf(entry, cats) {
    for (var i = 0; i < cats.length; i++) if (cats[i].id === entry.categoryId) return cats[i];
    return null;
  }
  // Trạng thái bình chọn của 1 hạng mục
  function catState(cat, s, now) {
    var start = (cat && cat.startAt) || s.startAt, end = (cat && cat.endAt) || s.endAt;
    var st = { startAt: start, endAt: end, open: false, phase: 'open', reason: '' };
    if (s.votingOpen !== 'true') { st.phase = 'closed'; st.reason = 'Cổng bình chọn đang đóng.'; }
    else if (start && now < new Date(start)) { st.phase = 'upcoming'; st.reason = 'Chưa đến thời gian bình chọn.'; }
    else if (end && now > new Date(end)) { st.phase = 'ended'; st.reason = 'Đã hết thời gian bình chọn.'; }
    else st.open = true;
    st.resultsPublic = s.publishResults === 'always' ||
      (s.publishResults === 'afterClose' && (st.phase === 'ended' || st.phase === 'closed'));
    return st;
  }
  function countVotes(votes) {
    var c = {};
    votes.forEach(function (v) { var id = str(v.entryId); c[id] = (c[id] || 0) + 1; });
    return c;
  }
  function requireAdmin(body) {
    if (!body.password || !store.checkPassword(str(body.password))) throw new Error('Sai mật khẩu admin');
  }

  /* ---------------- Public ---------------- */
  function getPublic() {
    var s = settings(), now = new Date();
    var entries = store.read('entries').map(entryOut).filter(function (e) { return e.visible; }).sort(byOrder);
    var cats = allCategories(entries);
    var anyPublic = false;
    cats.forEach(function (c) { c.state = catState(c, s, now); if (c.state.resultsPublic) anyPublic = true; });
    var counts = anyPublic ? countVotes(store.read('votes')) : {};
    entries.forEach(function (e) {
      var c = catOf(e, cats);
      if (c && c.state.resultsPublic) e.votes = counts[e.id] || 0;
      delete e.author; delete e.department; // tên tác giả chỉ admin xem
    });
    return {
      ok: true, serverTime: now.toISOString(),
      settings: {
        contestName: s.contestName, intro: s.intro, maxVotesPerEmail: s.maxVotesPerEmail,
        allowedEmailDomain: s.allowedEmailDomain, publishResults: s.publishResults
      },
      categories: cats, entries: entries
    };
  }

  function vote(body) {
    var s = settings(), now = new Date();
    var name = str(body.name).trim().replace(/\s+/g, ' ');
    var department = str(body.department).trim().replace(/\s+/g, ' ');
    var entryId = str(body.entryId);
    if (name.length < 2 || name.length > 80) return { ok: false, error: 'Vui lòng nhập họ tên.' };
    if (department.length < 2 || department.length > 80) return { ok: false, error: 'Vui lòng nhập phòng ban.' };
    var key = voterKey({ name: name, department: department });

    var entries = store.read('entries').map(entryOut);
    var cats = allCategories(entries);
    var entry = entries.filter(function (e) { return e.id === entryId && e.visible; })[0];
    if (!entry) return { ok: false, error: 'Không tìm thấy bài dự thi.' };
    var cat = catOf(entry, cats);
    var st = catState(cat, s, now);
    if (!st.open) return { ok: false, error: st.reason };

    return store.withLock(function () {
      var catEntryIds = {};
      entries.forEach(function (e) { if (e.categoryId === entry.categoryId) catEntryIds[e.id] = true; });
      var mine = store.read('votes').filter(function (v) { return voterKey(v) === key; });
      if (mine.some(function (v) { return str(v.entryId) === entryId; })) {
        return { ok: false, error: 'Bạn đã bình chọn cho bài này rồi.' };
      }
      var inCat = mine.filter(function (v) { return catEntryIds[str(v.entryId)]; });
      var max = Math.max(1, parseInt(s.maxVotesPerEmail, 10) || 1);
      if (inCat.length >= max) {
        return { ok: false, error: 'Bạn đã dùng hết ' + max + ' lượt bình chọn' + (cat && cat.id ? ' trong hạng mục "' + cat.name + '"' : '') + '.' };
      }
      store.append('votes', {
        id: store.uuid(), time: new Date(), entryId: entryId, entryTitle: entry.title, categoryId: entry.categoryId,
        name: name, email: '', department: department, userAgent: str(body.userAgent).slice(0, 200)
      });
      return { ok: true, remaining: max - inCat.length - 1 };
    });
  }

  /* ---------------- Admin ---------------- */
  function adminData() {
    var s = settings(), now = new Date();
    var entries = store.read('entries').map(entryOut).sort(byOrder);
    var cats = allCategories(entries);
    cats.forEach(function (c) { c.state = catState(c, s, now); });
    var votes = store.read('votes').map(function (v) {
      return { id: str(v.id), time: iso(v.time), entryId: str(v.entryId), entryTitle: str(v.entryTitle), categoryId: str(v.categoryId), name: str(v.name), email: str(v.email), department: str(v.department) };
    });
    return { ok: true, settings: s, categories: cats, entries: entries, votes: votes, counts: countVotes(votes) };
  }
  function saveEntry(e) {
    if (!e || !str(e.title).trim()) throw new Error('Thiếu tên bài dự thi');
    if (feteCountWords(e.description) > FETE_DESC_MAX) throw new Error('Mô tả tối đa ' + FETE_DESC_MAX + ' từ');
    var rows = store.read('entries');
    var id = str(e.id) || store.uuid();
    var existing = rows.filter(function (r) { return str(r.id) === id; })[0];
    var rec = {
      id: id, title: str(e.title).trim(), author: str(e.author).trim(), department: str(e.department).trim(),
      categoryId: str(e.categoryId), description: str(e.description), imageUrl: str(e.imageUrl).trim(),
      videoUrl: str(e.videoUrl).trim(), order: str(e.order) !== '' ? Number(e.order) : rows.length + 1,
      visible: e.visible === false ? 'false' : 'true', createdAt: existing ? existing.createdAt : new Date()
    };
    if (existing) store.update('entries', id, rec); else store.append('entries', rec);
    return { ok: true, id: id };
  }
  function saveCategory(c) {
    if (!c || !str(c.name).trim()) throw new Error('Thiếu tên hạng mục');
    var rows = store.read('categories');
    var id = str(c.id) || store.uuid();
    var existing = rows.filter(function (r) { return str(r.id) === id; })[0];
    var rec = {
      id: id, name: str(c.name).trim(), description: str(c.description), startAt: iso(c.startAt), endAt: iso(c.endAt),
      order: str(c.order) !== '' ? Number(c.order) : rows.length + 1
    };
    if (existing) store.update('categories', id, rec); else store.append('categories', rec);
    return { ok: true, id: id };
  }
  function deleteCategory(id) {
    var used = store.read('entries').some(function (e) { return str(e.categoryId) === str(id); });
    if (used) throw new Error('Hạng mục còn bài dự thi. Hãy chuyển hoặc xóa các bài trước.');
    store.remove('categories', str(id));
    return { ok: true };
  }
  function saveSettings(ns) {
    var cur = settings();
    Object.keys(FETE_DEFAULT_SETTINGS).forEach(function (k) { if (ns && k in ns) cur[k] = str(ns[k]).trim(); });
    if (['never', 'afterClose', 'always'].indexOf(cur.publishResults) < 0) cur.publishResults = 'never';
    cur.startAt = iso(cur.startAt); cur.endAt = iso(cur.endAt);
    store.setSettings(cur);
    return { ok: true };
  }

  function handleGet(params) {
    var action = (params && params.action) || 'public';
    if (action === 'public') return getPublic();
    return { ok: false, error: 'Hành động không hợp lệ' };
  }
  function handlePost(body) {
    switch (body && body.action) {
      case 'vote': return vote(body);
      case 'adminLogin': requireAdmin(body); return { ok: true };
      case 'adminData': requireAdmin(body); return adminData();
      case 'saveEntry': requireAdmin(body); return saveEntry(body.entry);
      case 'deleteEntry': requireAdmin(body); store.remove('entries', str(body.id)); return { ok: true };
      case 'saveCategory': requireAdmin(body); return saveCategory(body.category);
      case 'deleteCategory': requireAdmin(body); return deleteCategory(body.id);
      case 'deleteVote': requireAdmin(body); return store.withLock(function () { store.remove('votes', str(body.id)); return { ok: true }; });
      case 'saveSettings': requireAdmin(body); return saveSettings(body.settings);
      case 'uploadImage': requireAdmin(body); return { ok: true, url: store.uploadImage(str(body.dataUrl), str(body.fileName)) };
    }
    return { ok: false, error: 'Hành động không hợp lệ' };
  }
  return { handleGet: handleGet, handlePost: handlePost };
}

if (typeof window !== 'undefined') { window.FeteCore = FeteCore; window.FETE_TABLES = FETE_TABLES; window.FETE_DEFAULT_SETTINGS = FETE_DEFAULT_SETTINGS; window.FETE_DESC_MAX = FETE_DESC_MAX; window.feteCountWords = feteCountWords; }
