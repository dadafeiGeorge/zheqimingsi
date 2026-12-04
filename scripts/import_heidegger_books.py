#!/usr/bin/env python3
r"""
import_heidegger_books.py — 清洗并导入海德格尔 30 部著作的英译本与中译本：
  1. d:\文献库\海德格尔\md转写 英译本\*.md (30 部) -> d:\咕咕嘎嘎反重力\heidegger-books\en\*.md
  2. d:\文献库\海德格尔\md中译api翻译\*.md (30 部) -> d:\咕咕嘎嘎反重力\heidegger-books\zh\*.md

自动处理：
- 移除文首自动生成的 `# 书名 / *作者* / # Contents|目录 / - [...](#...)` 重复目录块
- 移除前置纯出版社/丛书编委/CIP 版权页（完整保留《路标》献词等真实正文前置内容）
- 拆分中译本中被粘连到段落末尾的 112 处行内 `> **[N]**` 脚注块，使其独立成块便于渲染与收纳
- 保护海德格尔 1953 年版校勘尖括号（如 `<1953>`、`<*ergründen*>`）为 `⟨...⟩`，避免被 HTML 清洗误删
- 清除极少量残留的 `译者导言 • xi` / `Translators' Introduction • ix` 页眉行
"""
import re
from pathlib import Path

EN_SRC_DIR = Path(r"D:\文献库\海德格尔\md转写 英译本")
ZH_SRC_DIR = Path(r"D:\文献库\海德格尔\md中译api翻译")

OUT_BASE = Path(r"D:\咕咕嘎嘎反重力\heidegger-books")
EN_OUT_DIR = OUT_BASE / "en"
ZH_OUT_DIR = OUT_BASE / "zh"

# 30 部英译本原文件名 -> 规范 ASCII kebab-case slug（与 build_library.py ENGLISH_BOOK_META 精确对应）
EN_FILE_TO_SLUG = {
    "Basic Questions of Philosophy.md": "heidegger-basic-questions-of-philosophy",
    "Being and Time.md": "heidegger-being-and-time",
    "Being and Truth.md": "heidegger-being-and-truth",
    "Contributions to Philosophy (From Enowning).md": "heidegger-contributions-to-philosophy",
    "Elucidations of Hölderlin’s Poetry.md": "heidegger-elucidations-of-holderlins-poetry",
    "Hegel’s Concept of Experience.md": "heidegger-hegels-concept-of-experience",
    "Hegel’s Phenomenology of Spirit.md": "heidegger-hegels-phenomenology-of-spirit",
    "Identity and Difference.md": "heidegger-identity-and-difference",
    "Introduction to Metaphysics (second translation).md": "heidegger-introduction-to-metaphysics-2nd",
    "Introduction to Metaphysics.md": "heidegger-introduction-to-metaphysics",
    "Kant and the Problem of Metaphysics.md": "heidegger-kant-and-the-problem-of-metaphysics",
    "Nietzsche, Volume I- The Will to Power as Art; Volume II- The Eternal Recurrence of the Same.md": "heidegger-nietzsche-vol-1-2",
    "Nietzsche, Volume III- The Will to Power as Knowledge and as Metaphysics; Volume IV- Nihilism.md": "heidegger-nietzsche-vol-3-4",
    "Off the Beaten Track.md": "heidegger-off-the-beaten-track",
    "On the Way to Language.md": "heidegger-on-the-way-to-language",
    "On Time and Being.md": "heidegger-on-time-and-being",
    "Pathmarks- On the Essence of Ground (1929).md": "heidegger-pathmarks-on-the-essence-of-ground",
    "Pathmarks.md": "heidegger-pathmarks",
    "Phenomenological Interpretation of Kant’s Critique of Pure Reason.md": "heidegger-phenomenological-interpretation-of-kant",
    "Schelling’s Treatise on the Essence of Human Freedom.md": "heidegger-schellings-treatise-on-human-freedom",
    "The Basic Problems of Phenomenology.md": "heidegger-the-basic-problems-of-phenomenology",
    "The Essence of Truth- On Plato’s Parable of the Cave and the Theaetetus.md": "heidegger-the-essence-of-truth",
    "The Event.md": "heidegger-the-event",
    "The Fundamental Concepts of Metaphysics- World, Finitude, Solitude.md": "heidegger-the-fundamental-concepts-of-metaphysics",
    "The History of Beyng.md": "heidegger-the-history-of-beyng",
    "The Metaphysical Foundations of Logic.md": "heidegger-the-metaphysical-foundations-of-logic",
    "The Principle of Ground.md": "heidegger-the-principle-of-ground",
    "The Question Concerning the Thing.md": "heidegger-the-question-concerning-the-thing",
    "What Is a Thing.md": "heidegger-what-is-a-thing",
    "What Is Metaphysics.md": "heidegger-what-is-metaphysics",
}

STD_HTML_TAGS = {
    "a", "b", "i", "u", "p", "br", "hr", "em", "strong", "sup", "sub",
    "span", "div", "img", "font", "center", "table", "tr", "td", "th",
    "ul", "ol", "li", "blockquote", "h1", "h2", "h3", "h4", "h5", "h6",
    "section", "article", "header", "footer", "nav", "figure", "figcaption",
    "small", "big", "abbr", "cite", "mark", "del", "ins", "code", "pre",
    "meta", "link", "style", "script",
}

PUBLISHER_FRONT_PATTERNS = re.compile(
    r"(?:Studies in Continental Thought|Studies in Phenomenology and|HarperCollins Editions|"
    r"This book is a publication of|Indiana University Press|STUDIESIN\s+Martin Heidegger|"
    r"Series in continental thought|Originally published as\s+\*Einführung|"
    r"Library of Congress|p\.\s*cm\.|Telephone orders|"
    r"未经出版者书面许可|本书由以下机构出版|大陆思想研究|哈珀柯林斯版|"
    r"最初以《形而上学导论》.*蒂宾根|咨询编辑|总编辑|印第安纳大学出版社)",
    re.I,
)


def protect_editorial_angle_brackets(text: str) -> str:
    """将海德格尔校勘尖括号（如 <1953>、<*Sprung*>）安全转为 ⟨...⟩，防止被 HTML 清理器剥除。"""
    def _repl(m: re.Match) -> str:
        inner = m.group(1)
        tag_m = re.match(r'^/?([A-Za-z][A-Za-z0-9]*)(?:\s|>|$)', inner)
        if tag_m and tag_m.group(1).lower() in STD_HTML_TAGS and len(inner) < 40:
            if inner.strip() in ("I", "O", "A", "B", "I.", "o", "f", "l", "J"):
                return f"⟨{inner.strip()}⟩"
            if re.match(r'^/?(?:a|b|i|u|p|em|strong|sup|sub|br|hr|span|div)\b', inner, re.I):
                if " " in inner and "=" not in inner:
                    return f"⟨{inner.strip()}⟩"
                return m.group(0)
        return f"⟨{inner.strip()}⟩"

    return re.sub(r'<([^<>\n]{1,140})>', _repl, text)


def strip_heidegger_front_and_toc(text: str) -> str:
    """移除顶部 `# 书名 / *作者* / # Contents|目录 / - [...](#...)` 列表，并剔除纯出版社/编委/CIP 前置页。"""
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    lines = text.splitlines()

    # 1. 移除开头的 # 书名 与 *Martin Heidegger* / *马丁·海德格尔*
    idx = 0
    while idx < min(len(lines), 10):
        st = lines[idx].strip()
        if not st:
            idx += 1
            continue
        if idx == 0 and st.startswith("# "):
            idx += 1
            continue
        if re.fullmatch(r'\*(?:Martin Heidegger|马丁·海德格尔)\*', st, re.I):
            idx += 1
            continue
        break

    # 2. 若紧接着是 # Contents / # 目录，则跳过整个锚点目录列表
    if idx < len(lines) and re.match(r'^#{1,2}\s*(?:Contents|目录|Table of Contents)\s*$', lines[idx].strip(), re.I):
        idx += 1
        while idx < len(lines):
            st = lines[idx].strip()
            if not st or re.match(r'^[-*]\s+\[', st):
                idx += 1
                continue
            if st == "---":
                idx += 1
                break
            break

    lines = lines[idx:]

    # 3. 检查首个 `#` / `##` 标题之前的引前块：若是纯出版社/丛书编委/CIP/书号信息，则安全剔除
    first_h_idx = None
    for i, ln in enumerate(lines[:140]):
        if re.match(r'^#{1,3}\s+', ln.strip()):
            first_h_idx = i
            break

    if first_h_idx is not None and first_h_idx > 0:
        preamble = "\n".join(lines[:first_h_idx]).strip()
        # 仅当引前块较短且命中出版社/丛书/CIP 特征（且非真实献词/正文）时剔除
        if (
            len(preamble) < 3500
            and PUBLISHER_FRONT_PATTERNS.search(preamble)
            and not re.search(r'In Memoriam|KURT BAUCH|纪念.*库尔特', preamble, re.I)
        ):
            lines = lines[first_h_idx:]
        elif len(preamble) < 80 and re.fullmatch(r'(?:ae\.?|现象学与|Studies in Phenomenology and)', preamble, re.I):
            lines = lines[first_h_idx:]

    return "\n".join(lines).strip()


def clean_heidegger_book(raw: str, lang: str) -> str:
    """通用海德格尔文本清洗：去前置 TOC 与出版页、保护校勘尖括号、拆分行内粘连脚注块、清零星页眉。"""
    s = raw.replace("\ufffd", "")
    s = strip_heidegger_front_and_toc(s)
    s = protect_editorial_angle_brackets(s)

    # 拆分中译本 API 翻译时偶尔粘在段落末尾的 `> **[N]**` / `> **[*]**` 脚注块
    s = re.sub(r'([^\n])\s*(?=>\s*\*\*\[(?:\d{1,3}|\*)\]\*\*)', r'\1\n\n', s)

    # 清除极少量 `Translators’ Introduction • ix` / `译者导言 • xi` 孤立页眉行
    s = re.sub(r'(?m)^[^\n]{2,45}\s+[•·]\s+(?:[ivxlcdm]{1,6}|\d{1,3})\s*$', '', s, flags=re.I)

    # 若全书不含任何二级/一级标题（如单篇讲演《根据律》/ The Principle of Ground），保留原书主标题作为章节标题
    if not re.search(r'(?m)^#{1,3}\s+', s):
        m_title = re.match(r'^\s*#\s+(.+)', raw.replace("\r\n", "\n"))
        if m_title:
            s = f"# {m_title.group(1).strip()}\n\n" + s

    # 规范连续空行
    s = re.sub(r'\n{3,}', '\n\n', s).strip() + "\n"
    return s


def main():
    EN_OUT_DIR.mkdir(parents=True, exist_ok=True)
    ZH_OUT_DIR.mkdir(parents=True, exist_ok=True)

    for old in EN_OUT_DIR.glob("*.md"):
        old.unlink()
    for old in ZH_OUT_DIR.glob("*.md"):
        old.unlink()

    en_files = sorted(f for f in EN_SRC_DIR.glob("*.md") if f.name.lower() != "readme.md")
    zh_files = sorted(f for f in ZH_SRC_DIR.glob("*.md") if f.name.lower() != "readme.md")

    assert len(en_files) == 30, f"Expected 30 EN Heidegger books, found {len(en_files)}"
    assert len(zh_files) == 30, f"Expected 30 ZH Heidegger books, found {len(zh_files)}"

    en_total = 0
    for f in en_files:
        slug = EN_FILE_TO_SLUG.get(f.name)
        if not slug:
            raise KeyError(f"Unmapped EN Heidegger file: {f.name}")
        cleaned = clean_heidegger_book(f.read_text(encoding="utf-8", errors="replace"), lang="en")
        out_path = EN_OUT_DIR / f"{slug}.md"
        out_path.write_text(cleaned, encoding="utf-8")
        en_total += len(cleaned)
    print(f"[EN] Imported {len(en_files)} Heidegger books -> {EN_OUT_DIR} ({en_total:,} chars)")

    zh_total = 0
    for f in zh_files:
        cleaned = clean_heidegger_book(f.read_text(encoding="utf-8", errors="replace"), lang="zh")
        out_path = ZH_OUT_DIR / f.name
        out_path.write_text(cleaned, encoding="utf-8")
        zh_total += len(cleaned)
    print(f"[ZH] Imported {len(zh_files)} Heidegger books -> {ZH_OUT_DIR} ({zh_total:,} chars)")


if __name__ == "__main__":
    main()
