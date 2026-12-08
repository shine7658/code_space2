let BOOK = {};
let STATS = { total_likes: 0, total_comments: 0, top_channels: [] };
let CHANNELS = [];
let matchedIds = [];
let isAdmin = false;
let pages = [{ t: "cover" }, { t: "pref" }, { t: "toc" }, { t: "back" }];
let allPlat = [];
let allTags = [];
let maxS = 0;

let cur = 0, filter = null, pf = null, q = "", busy = false, showAdd = false, sortByLikes = false;
let editingId = null;

// ===== 持久化狀態：按讚紀錄、閱讀書籤、上次頁碼、主題與音效 =====
const likedSet = new Set(JSON.parse(localStorage.getItem("liked_channels") || "[]"));
const saveLiked = () => localStorage.setItem("liked_channels", JSON.stringify([...likedSet]));

const bookmarkSet = new Set(JSON.parse(localStorage.getItem("bookmarked_channels") || "[]"));
const saveBookmarks = () => localStorage.setItem("bookmarked_channels", JSON.stringify([...bookmarkSet]));

let lastSavedPage = +(localStorage.getItem("last_read_page") || 0);
const saveProgress = p => {
  if (p > 0 && pages[p]?.t !== "back") {
    lastSavedPage = p;
    localStorage.setItem("last_read_page", String(p));
  }
};

let themeMode = localStorage.getItem("reader_theme") || (matchMedia("(prefers-color-scheme:dark)").matches ? "dark" : "light");
const applyTheme = () => {
  document.documentElement.dataset.theme = themeMode;
  const btn = $("theme-btn");
  if (btn) btn.textContent = themeMode === "dark" ? "☀️" : "🌙";
};

let soundOn = localStorage.getItem("reader_sound") !== "off";
let audioCtx = null;
function playPageSound() {
  if (!soundOn) return;
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    if (!audioCtx) audioCtx = new Ctx();
    if (audioCtx.state === "suspended") audioCtx.resume();

    const dur = 0.22;
    const len = Math.floor(audioCtx.sampleRate * dur);
    const buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      const env = Math.sin((i / len) * Math.PI);
      data[i] = (Math.random() * 2 - 1) * env * 0.25;
    }

    const src = audioCtx.createBufferSource();
    src.buffer = buf;

    const filt = audioCtx.createBiquadFilter();
    filt.type = "bandpass";
    filt.frequency.setValueAtTime(1100, audioCtx.currentTime);
    filt.frequency.exponentialRampToValueAtTime(2600, audioCtx.currentTime + dur);
    filt.Q.value = 1.4;

    const gain = audioCtx.createGain();
    gain.gain.setValueAtTime(0.01, audioCtx.currentTime);
    gain.gain.linearRampToValueAtTime(0.28, audioCtx.currentTime + 0.05);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + dur);

    src.connect(filt).connect(gain).connect(audioCtx.destination);
    src.start();
  } catch (_) {}
}

const esc = s => String(s ?? "").replace(/[&<>"']/g, m => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));

const mq = matchMedia("(min-width:768px) and (min-height:540px)");
let spread = mq.matches;
const $ = id => document.getElementById(id);
const splitP = s => s.split(/\s*\/\s*/);
const pad = n => String(n).padStart(2, "0");

const chipsHTML = () => {
  const row = (l, arr, c, a) => `<div class="chips"><span class="lbl">${l}</span>${["全部", ...arr].map(t => `<span class="chip ${(t === "全部" && !c) || t === c ? "on" : ""}" ${a}="${esc(t)}">${esc(t)}</span>`).join("")}</div>`;
  return row("平台", allPlat, pf, "data-plat") + row("標籤", allTags, filter, "data-tag");
};

function listHTML() {
  const byId = new Map(CHANNELS.map((c, i) => [c.id, { c, i }]));
  return matchedIds
    .map(id => byId.get(id))
    .filter(Boolean)
    .map(({ c, i }) => {
      const bm = bookmarkSet.has(c.id) ? "🔖 " : "";
      return `<li data-go="${i + 3}"><span class="no">${pad(i + 1)}</span><span class="nm">${bm}${esc(c.name)}</span><span class="tg">${esc(c.tags.join("・"))} · 👍${c.likes}</span><span class="dots"></span><span class="pg">${i + 4}</span></li>`;
    })
    .join("") || '<div class="empty">沒有符合的頻道</div>';
}

const backIdx = () => pages.length - 1;
const spreadOf = p => {
  if (p <= 0) return -1;
  if (p >= backIdx()) return Math.floor((backIdx() - 1) / 2) + 1;
  return Math.floor((p - 1) / 2);
};
const leftOf = s => {
  if (s < 0) return null;
  if (s >= maxS) return backIdx();
  return 1 + 2 * s;
};
const rightOf = s => {
  if (s < 0) return 0;
  if (s >= maxS) return null;
  return 2 + 2 * s;
};
const isBackPage = p => p != null && pages[p]?.t === "back";
const isBackSpread = s => spread && s >= maxS;

function pageHTML(p) {
  if (p == null) return "";
  if (p >= pages.length) return `<div class="run"><span>The End</span><span>全書完</span></div><div class="endp">📖<br><br>感謝閱讀</div>`;
  const t = pages[p].t;

  if (t === "cover") {
    const canResume = lastSavedPage > 0 && lastSavedPage < backIdx();
    const resumeBtn = canResume ? `<button id="resume-read" style="margin-top:10px;font-size:12px;padding:7px 20px;opacity:.9;">🔖 繼續閱讀（第 ${lastSavedPage + 1} 頁）</button>` : "";
    return `<div class="cover"><div class="orn">✦ ✦ ✦</div><h1>${esc(BOOK.title)}</h1><div class="en">${esc(BOOK.en)}</div><div class="sub">${esc(BOOK.subtitle)}</div><button id="open">翻 開 本 書</button>${resumeBtn}<div class="by">${esc(BOOK.author)}</div></div>`;
  }

  if (t === "back") {
    return `<div class="back-cover">
      <div>
        <div class="orn">✦ ✦ ✦</div>
        <div class="end-title">全 書 完</div>
        <div class="end-en">Colophon &amp; Back Cover</div>
      </div>
      <div class="blurb">學習的起點，往往來自一個好問題與一位好引路人。<br>願這本頻道選集，陪你在自學的路上走得更遠。</div>
      <div class="colophon">
        <div>收錄規模：${CHANNELS.length} 個精選頻道 · ${allPlat.length} 大平台</div>
        <div>讀者互動：累計 ${STATS.total_likes} 次推薦 · ${STATS.total_comments} 則學習筆記</div>
        <div>編撰團隊：${esc(BOOK.author)}</div>
      </div>
      <div class="actions">
        <button id="back-toc">翻 回 目 錄</button>
        <button id="back-cover-btn">重 回 封 面</button>
        <button id="admin-toggle-btn">${isAdmin ? "🔓 登出管理員" : "🔑 管理員模式"}</button>
      </div>
      <div class="isbn">CURATED LEARNING CHANNELS · FIRST EDITION</div>
    </div>`;
  }

  if (t === "pref") {
    const topMax = Math.max(1, ...(STATS.top_channels || []).map(x => x.likes));
    const topBars = (STATS.top_channels || []).map((tc, idx) => {
      const chIndex = CHANNELS.findIndex(x => x.id === tc.id);
      const pct = Math.round((tc.likes / topMax) * 100);
      return `<div class="stat-row" data-go="${chIndex + 3}">
        <div class="stat-head">
          <span><span class="stat-rank">#${idx + 1}</span><strong>${esc(tc.name)}</strong></span>
          <span class="stat-likes">👍 ${tc.likes}</span>
        </div>
        <div class="stat-track"><div class="stat-fill" style="width:${pct}%;"></div></div>
      </div>`;
    }).join("");

    const savedBms = CHANNELS.map((c, i) => ({ c, i })).filter(({ c }) => bookmarkSet.has(c.id));
    const bmSection = savedBms.length
      ? `<h3>我的閱讀書籤</h3><div class="chips" style="margin-bottom:14px;">${savedBms.map(({ c, i }) => `<span class="chip on" data-go="${i + 3}">🔖 ${esc(c.name)}</span>`).join("")}</div>`
      : "";

    return `<div class="run"><span>Preface</span><span>簡介與統計</span></div>
      <h2 class="rule">簡介</h2>
      <p class="lead">網路上的學習資源很多，但好內容往往散落在各個平台。本書收錄 YouTube、B站等平台上的優質教育頻道，每個頻道附上簡介、推薦理由與標籤，讓你依興趣快速找到適合自己的學習來源。</p>
      <p class="meta">收錄 <strong>${CHANNELS.length}</strong> 個頻道 · <strong>${allPlat.length}</strong> 個平台 · 累計 <strong>${STATS.total_likes}</strong> 個推薦 · <strong>${STATS.total_comments}</strong> 則筆記</p>
      <h3>熱門推薦榜（即時資料庫統計）</h3>
      <div class="stat-card">${topBars}</div>
      ${bmSection}
      <h3>主題標籤索引</h3>
      <div class="chips">${allTags.map(x => `<span class="chip" data-jump="${esc(x)}">#${esc(x)}</span>`).join("")}</div>`;
  }

  if (t === "toc") {
    const addForm = showAdd ? `
      <form id="add-form" class="book-form">
        <div class="form-row">
          <input class="search" name="url" placeholder="貼上頻道網址（可自動抓取標題與簡介）">
          <button type="button" id="fetch-meta-btn" style="font-size:12px;white-space:nowrap;border-color:var(--acc);color:var(--acc);">⚡ 自動抓取</button>
        </div>
        <input class="search" name="name" placeholder="頻道名稱（必填）" required>
        <input class="search" name="platform" placeholder="平台，如 YouTube / B站（必填）" required>
        <input class="search" name="tags" placeholder="標籤，用逗號分隔（如：程式, 中文）">
        <input class="search" name="intro" placeholder="頻道簡介（必填）" required>
        <input class="search" name="why" placeholder="推薦理由（選填）">
        <div class="form-actions">
          <button type="button" id="cancel-add">取消</button>
          <button type="submit" style="border-color:var(--acc);color:var(--acc);">送出並存入資料庫</button>
        </div>
      </form>` : "";
    return `<div class="run"><span>Contents · SQL 動態檢索</span><span>目錄</span></div>
      <div class="toc-header">
        <h2 class="rule">目錄</h2>
        <div class="toc-tools">
          <button id="admin-toc-btn" style="font-size:12px;${isAdmin ? "border-color:var(--acc);color:var(--acc);" : ""}">${isAdmin ? "🔓 管理員" : "🔑 管理"}</button>
          <button id="toggle-sort" style="font-size:12px;${sortByLikes ? "border-color:var(--acc);color:var(--acc);" : ""}">${sortByLikes ? "✓ 熱門排序" : "⇅ 按讚排序"}</button>
          <button id="toggle-add" style="font-size:12px;">${showAdd ? "收起表單" : "＋ 推薦頻道"}</button>
        </div>
      </div>
      ${addForm}
      <input class="search" id="q" placeholder="後端 SQL 搜尋頻道、標籤或關鍵字…" value="${esc(q)}">
      ${chipsHTML()}
      <ul class="toc" id="list">${listHTML()}</ul>`;
  }

  const i = pages[p].i, c = CHANNELS[i];
  const rel = CHANNELS.map((o, j) => ({ o, j, s: o.tags.filter(x => c.tags.includes(x)).length })).filter(x => x.j !== i && x.s > 0).sort((a, b) => b.s - a.s).slice(0, 2);

  if (editingId === c.id && isAdmin) {
    return `<div class="run"><span>Editing Chapter ${pad(i + 1)}</span><span>編輯資料</span></div>
      <h2 class="rule">編輯頻道</h2>
      <form class="edit-form book-form" data-cid="${c.id}">
        <input class="search" name="name" value="${esc(c.name)}" required>
        <input class="search" name="platform" value="${esc(c.platform)}" required>
        <input class="search" name="tags" value="${esc(c.tags.join(", "))}">
        <input class="search" name="url" value="${esc(c.url)}">
        <textarea class="search" name="intro" required>${esc(c.intro)}</textarea>
        <textarea class="search" name="why">${esc(c.why)}</textarea>
        <div class="form-actions">
          <button type="button" class="cancel-edit">取消</button>
          <button type="submit" style="border-color:var(--acc);color:var(--acc);">儲存變更</button>
        </div>
      </form>`;
  }

  const isLiked = likedSet.has(c.id);
  const isBm = bookmarkSet.has(c.id);
  const adminBtns = isAdmin
    ? `<button class="btn-edit" data-cid="${c.id}" style="padding:2px 10px;font-size:12px;">編輯</button>
       <button class="btn-del" data-cid="${c.id}" style="padding:2px 10px;font-size:12px;color:#b84a39;border-color:#b84a39;">刪除</button>`
    : "";

  const commentsHTML = (c.comments || []).map(cm => `
    <div class="comment-item">
      <div class="comment-head"><strong>${esc(cm.nickname)}</strong><span>${esc(cm.created_at)}</span></div>
      <div class="comment-body">${esc(cm.content)}</div>
    </div>`).join("") || `<div style="color:var(--sub);font-size:13px;">尚無讀者心得，成為第一個留言的人吧！</div>`;

  return `<div class="run">
      <span>Chapter ${pad(i + 1)} · ${esc(c.platform)}</span>
      <span class="run-actions">
        <button class="btn-bm" data-cid="${c.id}" style="padding:2px 10px;font-size:12px;${isBm ? "border-color:var(--acc);color:var(--acc);" : ""}">${isBm ? "🔖 已夾書籤" : "🏷️ 夾書籤"}</button>
        ${adminBtns}
      </span>
    </div>
    <div class="num">${pad(i + 1)}</div>
    <h2 class="rule">${esc(c.name)}</h2>
    <div class="ch-meta-bar">
      <span class="badge">${esc(c.platform)}</span>
      <div class="chips" style="margin:0;">${c.tags.map(x => `<span class="chip" data-jump="${esc(x)}">#${esc(x)}</span>`).join("")}</div>
    </div>
    <h3>頻道簡介</h3><p>${esc(c.intro)}</p>
    ${c.why ? `<h3>推薦理由</h3><div class="quote"><p>${esc(c.why)}</p></div>` : ""}
    <div class="ch-cta-row">
      <a class="go" href="${esc(c.url)}" target="_blank" rel="noopener">前往頻道 →</a>
      <button class="btn-like ${isLiked ? "liked" : ""}" data-cid="${c.id}">${isLiked ? "👍 已推薦" : "👍 推薦"} (${c.likes})</button>
    </div>
    ${rel.length ? `<h3>延伸閱讀</h3><div class="rel">${rel.map(x => `<div data-go="${x.j + 3}">${esc(x.o.name)}<small>${esc(x.o.tags.join("・"))}</small></div>`).join("")}</div>` : ""}
    <h3>讀者學習筆記 (${(c.comments || []).length})</h3>
    <div class="comment-list">${commentsHTML}</div>
    <form class="comment-form" data-cid="${c.id}">
      <input class="search" name="nickname" placeholder="暱稱">
      <input class="search" name="content" placeholder="寫下學習心得或推薦影片…" required>
      <button type="submit" style="font-size:13px;">送出</button>
    </form>`;
}

async function handleAdminToggle() {
  if (isAdmin) {
    await fetch("/api/admin", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ logout: true }) });
    editingId = null;
    await fetchChannels(false);
  } else {
    const pw = prompt("請輸入管理員密碼（預設為 1234）：");
    if (!pw) return;
    const res = await fetch("/api/admin", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password: pw }) });
    if (res.ok) {
      await fetchChannels(false);
    } else {
      alert("密碼錯誤，無法進入管理員模式");
    }
  }
}

let searchTimer = null;

function bind(el, p) {
  el.querySelectorAll("[data-go]").forEach(n => n.onclick = () => { editingId = null; go(+n.dataset.go); });
  el.querySelectorAll("[data-tag]").forEach(n => n.onclick = () => { filter = n.dataset.tag === "全部" ? null : n.dataset.tag; fetchChannels(false); });
  el.querySelectorAll("[data-plat]").forEach(n => n.onclick = () => { pf = n.dataset.plat === "全部" ? null : n.dataset.plat; fetchChannels(false); });
  el.querySelectorAll("[data-jump]").forEach(n => n.onclick = () => { editingId = null; filter = n.dataset.jump; fetchChannels(false).then(() => go(2)); });
  el.querySelectorAll(".badge").forEach(n => { n.style.cursor = "pointer"; n.onclick = () => { editingId = null; pf = splitP(CHANNELS[pages[p].i].platform)[0]; fetchChannels(false).then(() => go(2)); }; });

  const o = el.querySelector("#open"); if (o) o.onclick = () => go(1);
  const rr = el.querySelector("#resume-read"); if (rr) rr.onclick = () => go(lastSavedPage);
  const bt = el.querySelector("#back-toc"); if (bt) bt.onclick = () => go(2);
  const bc = el.querySelector("#back-cover-btn"); if (bc) bc.onclick = () => go(0);

  const adm1 = el.querySelector("#admin-toggle-btn"); if (adm1) adm1.onclick = handleAdminToggle;
  const adm2 = el.querySelector("#admin-toc-btn"); if (adm2) adm2.onclick = handleAdminToggle;

  const s = el.querySelector("#q");
  if (s) {
    s.oninput = () => {
      q = s.value;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(async () => {
        await fetchChannels(false, true);
        const l = el.querySelector("#list");
        if (l) { l.innerHTML = listHTML(); bind(l, p); }
      }, 250);
    };
  }

  const sortBtn = el.querySelector("#toggle-sort");
  if (sortBtn) sortBtn.onclick = () => { sortByLikes = !sortByLikes; fetchChannels(false); };

  const toggleBtn = el.querySelector("#toggle-add");
  if (toggleBtn) toggleBtn.onclick = () => { showAdd = !showAdd; draw(); };
  const cancelBtn = el.querySelector("#cancel-add");
  if (cancelBtn) cancelBtn.onclick = () => { showAdd = false; draw(); };

  const fetchMetaBtn = el.querySelector("#fetch-meta-btn");
  const addForm = el.querySelector("#add-form");
  if (fetchMetaBtn && addForm) {
    fetchMetaBtn.onclick = async () => {
      const urlVal = addForm.url.value.trim();
      if (!urlVal) return alert("請先貼上頻道或網頁網址！");
      fetchMetaBtn.disabled = true;
      fetchMetaBtn.textContent = "擷取中…";
      try {
        const res = await fetch("/api/fetch-meta", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ url: urlVal })
        });
        const text = await res.text();
        let meta = {};
        try { meta = JSON.parse(text); } catch (_) { meta = { error: "伺服器回應異常，請手動填寫" }; }
        if (res.ok) {
          if (meta.name && !addForm.name.value) addForm.name.value = meta.name;
          if (meta.platform && !addForm.platform.value) addForm.platform.value = meta.platform;
          if (meta.intro && !addForm.intro.value) addForm.intro.value = meta.intro;
        } else {
          alert(meta.error || "無法抓取此網址資訊");
        }
      } finally {
        fetchMetaBtn.disabled = false;
        fetchMetaBtn.textContent = "⚡ 自動抓取";
      }
    };
  }

  if (addForm) {
    addForm.onsubmit = async e => {
      e.preventDefault();
      const payload = Object.fromEntries(new FormData(addForm).entries());
      const res = await fetch("/api/channels", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      if (res.ok) {
        showAdd = false;
        await fetchChannels(false);
      } else {
        alert("新增失敗，請檢查必填欄位");
      }
    };
  }

  el.querySelectorAll(".btn-bm").forEach(btn => {
    btn.onclick = () => {
      const cid = +btn.dataset.cid;
      if (bookmarkSet.has(cid)) bookmarkSet.delete(cid); else bookmarkSet.add(cid);
      saveBookmarks();
      draw();
    };
  });

  el.querySelectorAll(".btn-like").forEach(btn => {
    btn.onclick = async () => {
      const cid = +btn.dataset.cid;
      const unlike = likedSet.has(cid);
      const res = await fetch(`/api/channels/${cid}/like`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ unlike })
      });
      if (res.ok) {
        if (unlike) likedSet.delete(cid); else likedSet.add(cid);
        saveLiked();
        await fetchChannels(false);
      }
    };
  });

  el.querySelectorAll(".btn-del").forEach(btn => {
    btn.onclick = async () => {
      const cid = +btn.dataset.cid;
      if (!confirm("確定要從資料庫永久刪除這個頻道嗎？")) return;
      const res = await fetch(`/api/channels/${cid}`, { method: "DELETE" });
      if (res.ok) {
        cur = 2;
        await fetchChannels(false);
      } else {
        alert("權限不足，請先登入管理員模式");
      }
    };
  });

  el.querySelectorAll(".btn-edit").forEach(btn => {
    btn.onclick = () => { editingId = +btn.dataset.cid; draw(); };
  });
  el.querySelectorAll(".cancel-edit").forEach(btn => {
    btn.onclick = () => { editingId = null; draw(); };
  });
  el.querySelectorAll(".edit-form").forEach(form => {
    form.onsubmit = async e => {
      e.preventDefault();
      const cid = +form.dataset.cid;
      const payload = Object.fromEntries(new FormData(form).entries());
      const res = await fetch(`/api/channels/${cid}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      if (res.ok) {
        editingId = null;
        await fetchChannels(false);
      } else {
        alert("權限不足，請先登入管理員模式");
      }
    };
  });

  el.querySelectorAll(".comment-form").forEach(form => {
    form.onsubmit = async e => {
      e.preventDefault();
      const cid = +form.dataset.cid;
      const payload = Object.fromEntries(new FormData(form).entries());
      const res = await fetch(`/api/channels/${cid}/comments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      if (res.ok) {
        await fetchChannels(false);
      }
    };
  });
}

function fill(el, p) { el.innerHTML = pageHTML(p); el.scrollTop = 0; if (p != null && p < pages.length) bind(el, p); }

function nav() {
  let pos = "", prog, pd, nd;
  if (spread) {
    const s = spreadOf(cur), l = leftOf(s), r = rightOf(s);
    pos = (s < 0 || isBackSpread(s)) ? "" : `— ${l + 1}${r != null && r < backIdx() ? ` · ${r + 1}` : ""} —`;
    prog = (s + 1) / (maxS + 1); pd = s < 0; nd = s >= maxS;
  } else {
    pos = (cur > 0 && !isBackPage(cur)) ? `— ${cur + 1} —` : "";
    prog = cur / (pages.length - 1); pd = cur === 0; nd = cur === pages.length - 1;
  }
  $("pos").textContent = pos; $("bar").style.width = prog * 100 + "%"; $("prev").disabled = pd; $("next").disabled = nd;
}

function draw() {
  saveProgress(cur);
  const b = $("book");
  b.style.transform = "";
  b.classList.toggle("spread", spread);
  if (spread) {
    const s = spreadOf(cur);
    b.classList.toggle("is-cover", s < 0);
    b.classList.toggle("is-back", isBackSpread(s));
    fill($("pageL"), leftOf(s)); fill($("page"), rightOf(s));
  } else {
    b.classList.toggle("is-cover", pages[cur].t === "cover");
    b.classList.toggle("is-back", isBackPage(cur));
    $("pageL").innerHTML = ""; fill($("page"), cur);
  }
  nav();
}

function mk(html, cov, cls) { const d = document.createElement("div"); d.className = "sheet" + (cov ? " cov" : ""); d.innerHTML = `<div class="page ${cls || ""}">${html}</div>`; return d; }

function flip1(oldHTML, oldCov, dir) {
  playPageSound();
  const st = $("stage"), back = dir === "b", newCov = pages[cur].t === "cover" || isBackPage(cur);
  const leaf = document.createElement("div"); leaf.className = "leaf" + (back ? " lb" : "");
  const f = back ? mk($("page").innerHTML, newCov) : mk(oldHTML, oldCov); f.classList.add("f");
  const b = document.createElement("div"); b.className = "b"; leaf.append(f, b);
  let under = null;
  if (back) { under = mk(oldHTML, oldCov); under.classList.add("under"); st.append(under); }
  st.append(leaf); busy = true;
  let done = false; const end = () => { if (done) return; done = true; leaf.remove(); if (under) under.remove(); busy = false; };
  leaf.addEventListener("animationend", end); setTimeout(end, 1300);
}

function flip2(s0, s1, oL, oR) {
  playPageSound();
  const fwd = s1 > s0, st = $("stage"), b = $("book"), L = $("pageL"), R = $("page");
  const l1 = leftOf(s1), r1 = rightOf(s1);
  b.classList.toggle("is-cover", s1 < 0);
  b.classList.toggle("is-back", isBackSpread(s1));
  const leaf = document.createElement("div"); leaf.className = "leaf" + (fwd ? "" : " lb");
  const f = mk(fwd ? oR : pageHTML(r1), fwd ? s0 < 0 : s1 < 0, "pgR"); f.classList.add("f");
  const bk = mk(fwd ? pageHTML(l1) : oL, fwd ? isBackSpread(s1) : isBackSpread(s0), "pgL"); bk.classList.add("b");
  leaf.append(f, bk);
  if (fwd) fill(R, r1); else fill(L, l1);
  st.append(leaf); busy = true; nav();
  let done = false;
  const end = () => { if (done) return; done = true; leaf.remove(); if (fwd) fill(L, l1); else fill(R, r1); busy = false; };
  leaf.addEventListener("animationend", end); setTimeout(end, 1300);
}

function go(n) {
  if (busy) return;
  const m = Math.max(0, Math.min(pages.length - 1, n));
  if (!spread) {
    if (m === cur) return;
    const d = m < cur ? "b" : "f", old = $("page").innerHTML, oc = pages[cur].t === "cover" || isBackPage(cur);
    cur = m; draw(); flip1(old, oc, d); return;
  }
  const s0 = spreadOf(cur), s1 = spreadOf(m);
  if (s0 === s1) { cur = s1 < 0 ? 0 : leftOf(s1); draw(); return; }
  const oL = $("pageL").innerHTML, oR = $("page").innerHTML;
  cur = s1 < 0 ? 0 : leftOf(s1);
  saveProgress(cur);
  flip2(s0, s1, oL, oR);
}

const step = d => { if (spread) { const s = Math.max(-1, Math.min(maxS, spreadOf(cur) + d)); go(s < 0 ? 0 : leftOf(s)); } else go(cur + d); };
$("prev").onclick = () => step(-1); $("next").onclick = () => step(1); $("toc").onclick = () => { editingId = null; go(2); };
$("theme-btn").onclick = () => { themeMode = themeMode === "dark" ? "light" : "dark"; localStorage.setItem("reader_theme", themeMode); applyTheme(); };
$("sound-btn").onclick = () => { soundOn = !soundOn; localStorage.setItem("reader_sound", soundOn ? "on" : "off"); $("sound-btn").textContent = soundOn ? "🔊" : "🔇"; if (soundOn) playPageSound(); };

addEventListener("keydown", e => { if (["INPUT", "TEXTAREA"].includes(e.target.tagName)) return; if (e.key === "ArrowLeft") step(-1); if (e.key === "ArrowRight") step(1); });
mq.addEventListener("change", () => { spread = mq.matches; busy = false; document.querySelectorAll(".leaf,.under").forEach(n => n.remove()); draw(); });

// ===== 絲滑跟隨拖曳翻頁 =====
(() => {
  const stage = $("stage");
  const book = $("book");
  let drag = null;

  const shiftOf = s => (s < 0 ? -25 : isBackSpread(s) ? 25 : 0);

  stage.addEventListener("pointerdown", e => {
    if (e.button !== 0 || busy || editingId !== null || drag) return;
    if (e.target.closest("input, textarea, button, a, .chip, [data-go], [data-jump], .badge")) return;

    const rect = stage.getBoundingClientRect();
    drag = {
      startX: e.clientX,
      startY: e.clientY,
      width: rect.width,
      active: false,
      dir: null,
      leaf: null,
      under: null,
      s0: spreadOf(cur),
      s1: null
    };
  });

  window.addEventListener("pointermove", e => {
    if (!drag) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;

    if (!drag.active) {
      if (Math.hypot(dx, dy) < 18) return;
      if (Math.abs(dx) < Math.abs(dy) * 1.5) { drag = null; return; }

      const dir = dx < 0 ? 1 : -1;
      if ((dir === 1 && $("next").disabled) || (dir === -1 && $("prev").disabled)) {
        drag = null;
        return;
      }

      drag.active = true;
      drag.dir = dir;
      busy = true;
      stage.classList.add("dragging");

      if (!spread) {
        const target = cur + dir;
        const leaf = document.createElement("div");
        leaf.className = "leaf manual";
        if (dir === 1) {
          const f = mk($("page").innerHTML, pages[cur].t === "cover" || isBackPage(cur)); f.classList.add("f");
          const b = document.createElement("div"); b.className = "b";
          leaf.append(f, b);
          fill($("page"), target);
          book.classList.toggle("is-cover", pages[target].t === "cover");
          book.classList.toggle("is-back", isBackPage(target));
        } else {
          const under = mk($("page").innerHTML, pages[cur].t === "cover" || isBackPage(cur)); under.classList.add("under");
          stage.append(under);
          drag.under = under;
          const f = mk(pageHTML(target), pages[target].t === "cover" || isBackPage(target)); f.classList.add("f");
          const b = document.createElement("div"); b.className = "b";
          leaf.append(f, b);
        }
        stage.append(leaf);
        drag.leaf = leaf;
      } else {
        const s0 = drag.s0;
        const s1 = s0 + dir;
        drag.s1 = s1;
        const l1 = leftOf(s1), r1 = rightOf(s1);
        const leaf = document.createElement("div");
        leaf.className = "leaf manual";
        book.style.transition = "none";
        if (dir === 1) {
          const f = mk($("page").innerHTML, s0 < 0, "pgR"); f.classList.add("f");
          const bk = mk(pageHTML(l1), isBackSpread(s1), "pgL"); bk.classList.add("b");
          leaf.append(f, bk);
          fill($("page"), r1);
          book.classList.toggle("is-cover", s1 < 0);
          book.classList.toggle("is-back", isBackSpread(s1));
        } else {
          const f = mk(pageHTML(r1), s1 < 0, "pgR"); f.classList.add("f");
          const bk = mk($("pageL").innerHTML, isBackSpread(s0), "pgL"); bk.classList.add("b");
          leaf.append(f, bk);
          fill($("pageL"), l1);
        }
        stage.append(leaf);
        drag.leaf = leaf;
      }
    }

    const span = spread ? drag.width * 0.5 : drag.width * 0.8;
    const progress = drag.dir === 1
      ? Math.max(0, Math.min(1, -dx / span))
      : Math.max(0, Math.min(1, 1 - dx / span));

    drag.progress = progress;
    const angle = -180 * progress;
    const shadow = Math.sin(progress * Math.PI) * 0.45;
    drag.leaf.style.transform = `rotateY(${angle}deg)`;
    drag.leaf.style.boxShadow = `-18px 0 48px rgba(0,0,0,${shadow.toFixed(2)})`;

    if (spread) {
      const fromShift = drag.dir === 1 ? shiftOf(drag.s0) : shiftOf(drag.s1);
      const toShift = drag.dir === 1 ? shiftOf(drag.s1) : shiftOf(drag.s0);
      if (fromShift !== toShift) {
        const curShift = fromShift + (toShift - fromShift) * progress;
        book.style.transform = `translateX(${curShift.toFixed(2)}%)`;
      }
    }
  });

  const endDrag = () => {
    if (!drag) return;
    const d = drag;
    drag = null;
    stage.classList.remove("dragging");

    if (!d.active) return;

    const commit = d.dir === 1 ? (d.progress || 0) > 0.3 : (d.progress || 1) < 0.7;
    const targetAngle = d.dir === 1 ? (commit ? -180 : 0) : (commit ? 0 : -180);
    if (commit) playPageSound();

    book.style.transition = "";
    if (spread) {
      const finalS = commit ? d.s1 : d.s0;
      book.style.transform = `translateX(${shiftOf(finalS)}%)`;
    }

    d.leaf.classList.add("snap");
    d.leaf.style.transform = `rotateY(${targetAngle}deg)`;
    d.leaf.style.boxShadow = "0 0 0 rgba(0,0,0,0)";

    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      d.leaf.remove();
      if (d.under) d.under.remove();
      if (commit) {
        if (!spread) cur += d.dir;
        else cur = d.s1 < 0 ? 0 : leftOf(d.s1);
      }
      busy = false;
      draw();
    };
    d.leaf.addEventListener("transitionend", finish, { once: true });
    setTimeout(finish, 400);
  };

  window.addEventListener("pointerup", endDrag);
  window.addEventListener("pointercancel", endDrag);
})();

async function fetchChannels(resetPage = true, skipDraw = false) {
  try {
    const params = new URLSearchParams();
    if (q.trim()) params.set("q", q.trim());
    if (pf) params.set("platform", pf);
    if (filter) params.set("tag", filter);
    if (sortByLikes) params.set("sort", "likes");

    const res = await fetch(`/api/channels?${params.toString()}`);
    const data = await res.json();
    BOOK = data.book;
    STATS = data.stats || STATS;
    CHANNELS = data.channels;
    matchedIds = data.matched_ids || CHANNELS.map(c => c.id);
    isAdmin = Boolean(data.is_admin);

    pages = [{ t: "cover" }, { t: "pref" }, { t: "toc" }, ...CHANNELS.map((c, i) => ({ t: "ch", i })), { t: "back" }];
    allPlat = [...new Set(CHANNELS.flatMap(c => splitP(c.platform)))];
    allTags = [...new Set(CHANNELS.flatMap(c => c.tags))];
    maxS = spreadOf(pages.length - 1);

    if (cur >= pages.length) cur = Math.max(0, pages.length - 1);
    if (resetPage) cur = 0;
    if (!skipDraw) draw();
  } catch (err) {
    console.error("無法載入後端資料：", err);
    $("page").innerHTML = `<div class="empty">資料載入失敗，請確認 Flask 後端伺服器已啟動</div>`;
  }
}

applyTheme();
$("sound-btn").textContent = soundOn ? "🔊" : "🔇";
fetchChannels(true);