import html
from html.parser import HTMLParser
import json
import os
import re
import sqlite3
import urllib.parse
import urllib.request
from datetime import datetime
from flask import Flask, jsonify, render_template, request, session

app = Flask(__name__)
app.secret_key = os.environ.get("SECRET_KEY", "curated-channels-secret-2026")
ADMIN_PASSWORD = os.environ.get("ADMIN_PASSWORD", "1234")
DB_PATH = "channels.db"


def get_db():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def normalize_url(url: str) -> str:
    u = (url or "").strip()
    if not u or u == "#":
        return "#"
    if not u.startswith(("http://", "https://")):
        return "https://" + u
    return u


def init_db():
    with get_db() as conn:
        conn.execute("""
            CREATE TABLE IF NOT EXISTS channels (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                platform TEXT NOT NULL,
                tags TEXT NOT NULL,
                intro TEXT NOT NULL,
                why TEXT,
                url TEXT NOT NULL,
                likes INTEGER DEFAULT 0
            )
        """)
        conn.execute("""
            CREATE TABLE IF NOT EXISTS comments (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                channel_id INTEGER NOT NULL,
                nickname TEXT NOT NULL,
                content TEXT NOT NULL,
                created_at TEXT NOT NULL,
                FOREIGN KEY (channel_id) REFERENCES channels(id) ON DELETE CASCADE
            )
        """)

        count = conn.execute("SELECT COUNT(*) FROM channels").fetchone()[0]
        if count == 0:
            raw_channels = [
                ("泛科學 PanSci", "YouTube", ["科學", "台灣", "綜合"], "台灣最大的科學傳播平台之一，以輕鬆的方式解說科學新知、時事與生活中的科學。", "中文內容、貼近台灣生活，非常適合當作科學入門。", "https://www.youtube.com/results?search_query=泛科學", 12),
                ("3Blue1Brown", "YouTube", ["數學", "視覺化", "英文"], "以精美的動畫講解線性代數、微積分與神經網路等數學概念，著重直覺理解。", "把抽象的數學變成看得見的畫面，是理解公式背後意義的最佳選擇。", "https://www.youtube.com/results?search_query=3Blue1Brown", 18),
                ("Kurzgesagt", "YouTube", ["科學", "動畫", "英文"], "用獨特的插畫動畫，探討宇宙、生命、科技與人類未來等大哉問。", "畫面精緻、敘事流暢，看完會想繼續思考。", "https://www.youtube.com/results?search_query=Kurzgesagt", 15),
                ("Crash Course", "YouTube", ["綜合", "學科入門", "英文"], "涵蓋歷史、化學、哲學、心理學等多個學科的系列入門課程，適合自學。", "系列完整，像是一學期的大學通識課。", "https://www.youtube.com/results?search_query=Crash+Course", 9),
                ("李永樂老師", "B站 / YouTube", ["科學", "數學", "中文"], "以黑板講解的方式，說明科學原理與社會時事背後的數理邏輯。", "講解一步一步，邏輯清楚，像在上一堂小型家教課。", "https://search.bilibili.com/all?keyword=李永樂老師", 14),
                ("毕导THU", "B站", ["科學", "中文", "幽默"], "清華背景的科普 UP 主，以幽默風格拆解生活中的偽科學與流行說法。", "培養批判思考，也很好笑。", "https://search.bilibili.com/all?keyword=毕导THU", 11),
                ("TED-Ed", "YouTube", ["綜合", "動畫", "英文"], "短小精悍的教育動畫，主題涵蓋科學、文學、歷史與哲學。", "每支只有幾分鐘，很適合利用零碎時間學習。", "https://www.youtube.com/results?search_query=TED-Ed", 8),
                ("Veritasium", "YouTube", ["科學", "物理", "英文"], "透過實驗與訪談，探討物理、工程與各種反直覺的科學現象。", "擅長從「大家以為的答案」切入，帶你看到真正的原理。", "https://www.youtube.com/results?search_query=Veritasium", 16),
                ("Vsauce", "YouTube", ["科學", "思考", "英文"], "從日常小問題出發，延伸到物理、心理與哲學，培養好奇心與跳脫框架的思考。", "一個問題能帶你想到很遠的地方。", "https://www.youtube.com/results?search_query=Vsauce", 10),
                ("Numberphile", "YouTube", ["數學", "英文"], "邀請數學家在紙上親自演算，介紹各種有趣的數字、定理與數學故事。", "讓人看到數學家為什麼覺得數學有趣。", "https://www.youtube.com/results?search_query=Numberphile", 7),
                ("Mark Rober", "YouTube", ["工程", "科學", "英文"], "前 NASA 工程師，用大型實驗與創意發明，把工程與科學原理變成有趣的挑戰。", "證明學科學與工程可以非常好玩。", "https://www.youtube.com/results?search_query=Mark+Rober", 13),
                ("CS50 哈佛電腦科學", "YouTube", ["程式", "學科入門", "英文"], "哈佛大學的電腦科學入門課，從零開始教你程式設計與運算思維。", "完整的大學課程，免費就能學。", "https://www.youtube.com/results?search_query=CS50", 21),
                ("freeCodeCamp", "YouTube", ["程式", "學科入門", "英文"], "提供長篇完整的程式教學影片，涵蓋網頁開發、資料分析與演算法等主題。", "想學特定技術時，通常可以找到完整的教學。", "https://www.youtube.com/results?search_query=freeCodeCamp", 19),
                ("阿滴英文", "YouTube", ["語言學習", "台灣", "中文"], "以台灣學習者的角度，分享英文學習方法、生活用語與文化差異。", "用中文解說，生活化又好記。", "https://www.youtube.com/results?search_query=阿滴英文", 9),
                ("志祺七七", "YouTube", ["時事", "台灣", "中文"], "用輕鬆的方式整理時事、社會與生活議題，幫助觀眾快速掌握重點。", "複雜新聞三分鐘看懂。", "https://www.youtube.com/results?search_query=志祺七七", 10),
                ("回形針 PaperClip", "B站", ["科學", "人文", "中文"], "以精緻的圖像動畫，解說科學、社會與生活中的各種現象。", "資料紮實、畫面清楚，適合入門深度主題。", "https://search.bilibili.com/all?keyword=回形针PaperClip", 14),
                ("罗翔说刑法", "B站", ["法律", "人文", "中文"], "法學教授透過生活案例講解刑法與法律思維，也探討道德與人性的問題。", "把法律講得生動，也教你思考「對」與「錯」。", "https://search.bilibili.com/all?keyword=罗翔说刑法", 17),
                ("中科院物理所", "B站", ["物理", "科學", "中文"], "由中國科學院物理研究所經營，用淺顯的方式介紹前沿物理與科研趣聞。", "由研究單位直接製作，內容可信度高。", "https://search.bilibili.com/all?keyword=中科院物理所", 8),
                ("何同学", "B站", ["科技", "工程", "中文"], "以創意實驗與產品體驗，探索各種科技與生活應用。", "從使用者角度理解科技，也能啟發做專題的靈感。", "https://search.bilibili.com/all?keyword=何同学", 12),
                ("戴建业", "B站", ["人文", "中文"], "文學教授講解古典文學與詩詞，風格風趣、口音獨特，在年輕人之間很受歡迎。", "讓古典文學不再枯燥。", "https://search.bilibili.com/all?keyword=戴建业", 9),
                ("Khan Academy 可汗學院", "Khan Academy", ["綜合", "學科入門", "英文"], "非營利的線上學習平台，提供數學、科學、經濟等科目的課程與練習題。", "有練習題與學習進度，適合有系統地自學。", "https://www.khanacademy.org/", 15),
                ("TED Talks", "TED 官網", ["綜合", "英文"], "邀請各領域專家，用十幾分鐘分享具有啟發性的想法與研究。", "快速接觸各領域的新觀點。", "https://www.ted.com/talks", 11),
                ("科技島讀", "Podcast", ["科技", "台灣", "中文"], "每集用口語方式整理科技產業與商業趨勢，適合通勤時收聽。", "不用看畫面，就能持續吸收科技新知。", "https://www.google.com/search?q=科技島讀+podcast", 7),
                ("百靈果 NEWS", "Podcast", ["時事", "台灣", "中文", "幽默"], "以輕鬆幽默的方式討論國內外時事與社會議題的 Podcast 節目。", "嚴肅議題也能聽得很輕鬆。", "https://www.google.com/search?q=百靈果NEWS+podcast", 10),
            ]
            seed = [
                (name, platform, json.dumps(tags, ensure_ascii=False), intro, why, url, likes)
                for name, platform, tags, intro, why, url, likes in raw_channels
            ]
            conn.executemany(
                "INSERT INTO channels (name, platform, tags, intro, why, url, likes) VALUES (?, ?, ?, ?, ?, ?, ?)",
                seed,
            )
            now = datetime.now().strftime("%Y-%m-%d %H:%M")
            conn.executemany(
                "INSERT INTO comments (channel_id, nickname, content, created_at) VALUES (?, ?, ?, ?)",
                [
                    (1, "資管大二生", "這頻道的日常科學系列超適合配飯看！", now),
                    (2, "線代苦主", "看完 Essence of linear algebra 終於懂矩陣乘法在幹嘛了。", now),
                ],
            )


@app.route("/")
def index():
    return render_template("index.html")


@app.route("/api/admin", methods=["POST"])
def admin_auth():
    data = request.get_json(silent=True) or {}
    if data.get("logout"):
        session.pop("is_admin", None)
        return jsonify({"is_admin": False})
    if data.get("password") == ADMIN_PASSWORD:
        session["is_admin"] = True
        return jsonify({"is_admin": True})
    return jsonify({"error": "管理員密碼錯誤"}), 401


class MetaParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.in_title = False
        self.title_parts = []
        self.desc = ""

    def handle_starttag(self, tag, attrs):
        t = tag.lower()
        if t == "title":
            self.in_title = True
        elif t == "meta" and not self.desc:
            attr_dict = {k.lower(): (v or "") for k, v in attrs}
            name = (attr_dict.get("name") or attr_dict.get("property") or "").lower()
            if name in ("og:description", "description"):
                self.desc = attr_dict.get("content", "").strip()

    def handle_endtag(self, tag):
        if tag.lower() == "title":
            self.in_title = False

    def handle_data(self, data):
        if self.in_title:
            self.title_parts.append(data)


@app.route("/api/fetch-meta", methods=["POST"])
def fetch_meta():
    try:
        data = request.get_json(silent=True) or {}
        raw_url = normalize_url(data.get("url", ""))
        if raw_url == "#":
            return jsonify({"error": "請先輸入有效網址"}), 400

        parts = urllib.parse.urlsplit(raw_url)
        safe_url = urllib.parse.urlunsplit((
            parts.scheme,
            parts.netloc,
            urllib.parse.quote(parts.path, safe="/:@!$&'()*+,;=-._~"),
            urllib.parse.quote(parts.query, safe="=&?/:@!$'()*+,;-._~%"),
            "",
        ))

        low = safe_url.lower()
        headers = {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
            "Accept-Language": "zh-TW,zh;q=0.9,en;q=0.8",
        }

        # 1. YouTube 影片/短片走官方 oEmbed
        if "youtube.com/watch" in low or "youtu.be/" in low or "youtube.com/shorts/" in low:
            oembed_api = "https://www.youtube.com/oembed?format=json&url=" + urllib.parse.quote(safe_url, safe="")
            req = urllib.request.Request(oembed_api, headers=headers)
            with urllib.request.urlopen(req, timeout=6) as resp:
                info = json.loads(resp.read().decode("utf-8", errors="ignore"))
            author = info.get("author_name", "").strip()
            title = info.get("title", "").strip()
            return jsonify({
                "name": (author or title)[:80],
                "intro": f"YouTube 頻道「{author}」精選內容：{title}"[:220] if author and title else title[:220],
                "platform": "YouTube",
            })

        # 2. YouTube 頻道主頁（/@handle）直接解析名稱
        if "youtube.com/@" in low:
            handle = urllib.parse.unquote(parts.path.split("/@")[-1].split("/")[0])
            return jsonify({
                "name": handle[:80],
                "intro": f"YouTube 教育頻道 @{handle} 的精選學習內容。",
                "platform": "YouTube",
            })

        # 3. 一般網頁使用 HTMLParser 線性解析（徹底避免 Regex 卡死）
        req = urllib.request.Request(safe_url, headers=headers)
        with urllib.request.urlopen(req, timeout=6) as resp:
            raw = resp.read(120000).decode("utf-8", errors="ignore")

        parser = MetaParser()
        parser.feed(raw)
        title = html.unescape(re.sub(r"\s+", " ", "".join(parser.title_parts)).strip())
        title = re.sub(r"\s*[-–|]\s*(YouTube|哔哩哔哩.*|Bilibili.*)$", "", title, flags=re.I)
        desc = html.unescape(re.sub(r"\s+", " ", parser.desc).strip())

        platform = ""
        if "youtube.com" in low or "youtu.be" in low:
            platform = "YouTube"
        elif "bilibili.com" in low:
            platform = "B站"
        elif "ted.com" in low:
            platform = "TED 官網"
        elif "khanacademy.org" in low:
            platform = "Khan Academy"

        if not title and not desc:
            return jsonify({"error": "目標網站阻擋雲端讀取，請手動填寫名稱與簡介"}), 422

        return jsonify({"name": title[:80], "intro": desc[:220], "platform": platform})
    except Exception as e:
        return jsonify({"error": f"擷取失敗（{type(e).__name__}），請手動填寫"}), 422


@app.route("/api/channels", methods=["GET"])
def get_channels():
    q = (request.args.get("q") or "").strip()
    platform = (request.args.get("platform") or "").strip()
    tag = (request.args.get("tag") or "").strip()
    sort = (request.args.get("sort") or "id").strip()

    with get_db() as conn:
        all_rows = conn.execute("SELECT * FROM channels ORDER BY id ASC").fetchall()
        comment_rows = conn.execute("SELECT * FROM comments ORDER BY id DESC").fetchall()
        total_likes = conn.execute("SELECT COALESCE(SUM(likes), 0) FROM channels").fetchone()[0]
        top_rows = conn.execute("SELECT id, name, likes FROM channels ORDER BY likes DESC, id ASC LIMIT 3").fetchall()

        # 後端 SQL 動態檢索條件（供目錄搜尋與篩選使用）
        where, params = [], []
        if q:
            like_q = f"%{q}%"
            where.append("(name LIKE ? OR intro LIKE ? OR platform LIKE ? OR tags LIKE ?)")
            params.extend([like_q, like_q, like_q, like_q])
        if platform:
            where.append("platform LIKE ?")
            params.append(f"%{platform}%")
        if tag:
            where.append("tags LIKE ?")
            params.append(f'%"{tag}"%')

        sql = "SELECT id FROM channels"
        if where:
            sql += " WHERE " + " AND ".join(where)
        sql += " ORDER BY likes DESC, id ASC" if sort == "likes" else " ORDER BY id ASC"
        matched_ids = [r["id"] for r in conn.execute(sql, params).fetchall()]

    comments_map = {}
    for c in comment_rows:
        comments_map.setdefault(c["channel_id"], []).append({
            "id": c["id"],
            "nickname": c["nickname"],
            "content": c["content"],
            "created_at": c["created_at"],
        })

    channels = [
        {
            "id": r["id"],
            "name": r["name"],
            "platform": r["platform"],
            "tags": json.loads(r["tags"]),
            "intro": r["intro"],
            "why": r["why"] or "",
            "url": r["url"],
            "likes": r["likes"],
            "comments": comments_map.get(r["id"], []),
        }
        for r in all_rows
    ]
    return jsonify({
        "is_admin": bool(session.get("is_admin")),
        "book": {
            "title": "優質教育頻道選集",
            "en": "Curated Learning Channels",
            "subtitle": "跨平台 · 精選 · 自學指南",
            "author": "第十組：徐瑞穎、劉宇崴、林建宇、林哲旭",
        },
        "stats": {
            "total_likes": total_likes,
            "total_comments": len(comment_rows),
            "top_channels": [{"id": t["id"], "name": t["name"], "likes": t["likes"]} for t in top_rows],
        },
        "matched_ids": matched_ids,
        "channels": channels,
    })


@app.route("/api/channels", methods=["POST"])
def add_channel():
    data = request.get_json()
    if not data or not data.get("name", "").strip() or not data.get("platform", "").strip():
        return jsonify({"error": "頻道名稱與平台為必填"}), 400

    tags = data.get("tags", [])
    if isinstance(tags, str):
        tags = [t.strip() for t in tags.split(",") if t.strip()]

    with get_db() as conn:
        cur = conn.execute(
            "INSERT INTO channels (name, platform, tags, intro, why, url, likes) VALUES (?, ?, ?, ?, ?, ?, 0)",
            (
                data["name"].strip(),
                data["platform"].strip(),
                json.dumps(tags, ensure_ascii=False),
                data.get("intro", "").strip(),
                data.get("why", "").strip(),
                normalize_url(data.get("url", "#")),
            ),
        )
        new_id = cur.lastrowid

    return jsonify({"message": "新增成功", "id": new_id}), 201


@app.route("/api/channels/<int:cid>", methods=["PUT"])
def update_channel(cid):
    if not session.get("is_admin"):
        return jsonify({"error": "需登入管理員權限才能編輯"}), 403
    data = request.get_json()
    tags = data.get("tags", [])
    if isinstance(tags, str):
        tags = [t.strip() for t in tags.split(",") if t.strip()]

    with get_db() as conn:
        conn.execute(
            "UPDATE channels SET name=?, platform=?, tags=?, intro=?, why=?, url=? WHERE id=?",
            (
                data["name"].strip(),
                data["platform"].strip(),
                json.dumps(tags, ensure_ascii=False),
                data.get("intro", "").strip(),
                data.get("why", "").strip(),
                normalize_url(data.get("url", "#")),
                cid,
            ),
        )
    return jsonify({"message": "更新成功"})


@app.route("/api/channels/<int:cid>", methods=["DELETE"])
def delete_channel(cid):
    if not session.get("is_admin"):
        return jsonify({"error": "需登入管理員權限才能刪除"}), 403
    with get_db() as conn:
        conn.execute("DELETE FROM channels WHERE id=?", (cid,))
    return jsonify({"message": "刪除成功"})


@app.route("/api/channels/<int:cid>/like", methods=["POST"])
def like_channel(cid):
    data = request.get_json(silent=True) or {}
    delta = -1 if data.get("unlike") else 1
    with get_db() as conn:
        conn.execute("UPDATE channels SET likes = MAX(0, likes + ?) WHERE id=?", (delta, cid))
        row = conn.execute("SELECT likes FROM channels WHERE id=?", (cid,)).fetchone()
    return jsonify({"likes": row["likes"] if row else 0})


@app.route("/api/channels/<int:cid>/comments", methods=["POST"])
def add_comment(cid):
    data = request.get_json()
    if not data or not data.get("content", "").strip():
        return jsonify({"error": "留言內容不可為空"}), 400

    nickname = data.get("nickname", "").strip() or "匿名讀者"
    content = data["content"].strip()
    now = datetime.now().strftime("%Y-%m-%d %H:%M")

    with get_db() as conn:
        conn.execute(
            "INSERT INTO comments (channel_id, nickname, content, created_at) VALUES (?, ?, ?, ?)",
            (cid, nickname, content, now),
        )
    return jsonify({"message": "留言成功"}), 201


init_db()  # 放在這裡，讓 gunicorn 啟動時也能自動初始化資料庫

if __name__ == "__main__":
    app.run(debug=True, port=5000)