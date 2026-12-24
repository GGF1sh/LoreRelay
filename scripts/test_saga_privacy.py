"""Chapters and the synopsis retell no whisper, thought or covert act, nor the reply to one."""
import json
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "antigravity-skill" / "text-adventure-gm" / "scripts"))
import archive_saga
import memory_common
import summarize_gm


def user(n, content, scope=None):
    return {"id": f"user-{n}", "role": "user", "sender": "Player", "content": content,
            **({"utterance": {"scope": scope, "text": content}} if scope else {})}


def gm(n, content, **extra):
    return {"id": f"turn-{n}", "role": "gm", "sender": "GM", "content": content, **extra}


LOG = [
    user(1, "港を歩く"), gm(1, "朝の港は霧に包まれていた。"),
    user(2, "手紙をなくした", "whisper"), gm(2, "ミナは手紙のことを黙っていると頷いた。"),
    user(3, "王子だと知られたくない", "thought"), gm(3, "王冠の夢が胸をよぎる。"),
    user(4, "鍵を盗む", "covert"), gm(4, "倉庫の鍵が手の中にある。"),
    user(5, "灯台へ行く"), gm(5, "レンが灯台で待っていた。"), gm(6, "伏せた一文。", excludedFromPrompt=True),
    user(7, "空を見る", "public"), gm(7, "星がよく見えた。"),
    user(8, "宿へ戻る"), gm(8, "宿の灯がともる。"), user(9, "眠る"), gm(9, "夜が更けた。"),
]
SECRETS = ("手紙", "王子", "王冠", "鍵", "伏せた")
OPEN = ["user-1", "turn-1", "user-5", "turn-5", "user-7", "turn-7", "user-8", "turn-8", "user-9", "turn-9"]

assert [e["id"] for e in memory_common.open_entries(LOG)] == OPEN

sent = []


def fake(_provider, _cwd, _system, prompt, **_kw):
    sent.append(prompt)
    return "# 港の朝\n朝の港を歩いた。"


archive_saga.complete_text = fake
with tempfile.TemporaryDirectory(prefix="lr-saga-") as tmp:
    ws = Path(tmp)
    (ws / "game_history.json").write_text(json.dumps(LOG, ensure_ascii=False), encoding="utf-8")
    # Seven messages would end on a question, so its reply goes along.
    assert archive_saga.archive_saga("ollama", ws, turns=7, min_entries=5)
    rest = [e["id"] for e in json.loads((ws / "game_history.json").read_text(encoding="utf-8"))]
    chapter = json.loads((ws / "sagas" / "chapter-001.json").read_text(encoding="utf-8"))
    verbatim = json.loads((ws / "sagas" / "verbatim" / "chapter-001.json").read_text(encoding="utf-8"))
    assert not any(s in sent[0] for s in SECRETS), sent[0]
    assert "霧に包まれて" in sent[0] and "レンが灯台で" in sent[0]
    assert chapter["sourceTurnIds"] == [e["id"] for e in verbatim] == [e["id"] for e in LOG[:10]], "nothing is lost"
    assert rest == [e["id"] for e in LOG[10:]]
    assert "朝の港を歩いた" in memory_common.build_saga_context(ws)
    del chapter["openOnly"]
    (ws / "sagas" / "chapter-001.json").write_text(json.dumps(chapter, ensure_ascii=False), encoding="utf-8")
    assert memory_common.build_saga_context(ws) == "", "a chapter from before 1.95 that held a whisper stays unsent"

    # Nothing but secrets: no chapter, and the log is left alone.
    private = [e for n in range(1, 9) for e in (user(n, "手紙", "whisper"), gm(n, "頷いた"))]
    (ws / "game_history.json").write_text(json.dumps(private, ensure_ascii=False), encoding="utf-8")
    assert not archive_saga.archive_saga("ollama", ws, turns=10, min_entries=5)
    assert len(json.loads((ws / "game_history.json").read_text(encoding="utf-8"))) == len(private)

    asked = []
    summarize_gm.call_ollama = lambda prompt, *_a: asked.append(prompt) or "あらすじ"
    long_log = LOG + [user(20, "話す" * 60), gm(20, "答える" * 40)]
    (ws / "game_history.json").write_text(json.dumps(long_log, ensure_ascii=False), encoding="utf-8")
    (ws / "game_state.json").write_text("{}", encoding="utf-8")
    summarize_gm.summarize("ollama", ws)
    assert asked and not any(s in asked[0] for s in SECRETS), asked


def ids(entries):
    return [e["id"] for e in entries]


# Two lines waiting for one reply: the reply may tell of either.
two = [user(1, "手紙をなくした", "whisper"), user(2, "歩く"), gm(2, "手紙のことを思う。"), user(3, "眠る"), gm(3, "朝が来た。")]
assert ids(memory_common.open_entries(two)) == ["user-2", "user-3", "turn-3"]
assert ids(memory_common.open_entries([gm(1, "手紙"), user(2, "眠る"), gm(2, "朝")], (True, False))) == ["user-2", "turn-2"]

with tempfile.TemporaryDirectory(prefix="lr-saga-") as tmp:
    ws = Path(tmp)

    def put(name, value):
        (ws / name).parent.mkdir(parents=True, exist_ok=True)
        (ws / name).write_text(json.dumps(value, ensure_ascii=False), encoding="utf-8")

    def log():
        return json.loads((ws / "game_history.json").read_text(encoding="utf-8"))

    # A line that waits for its reply is not taken out of the log, nor are the newest messages.
    waiting = [m for n in range(1, 8) for m in (user(n, "歩く"), gm(n, f"道{n}"))] + [user(8, "手紙", "whisper")]
    put("game_history.json", waiting)
    assert archive_saga.archive_saga("ollama", ws, turns=40, min_entries=5)
    assert ids(log()) == ["user-8"]
    quiet = [e for n in range(1, 9) for e in (user(n, "手紙", "whisper"), gm(n, "頷いた"))] + [user(9, "歩く"), gm(9, "道"), user(10, "歩く"), gm(10, "道")]
    put("sagas/index.json", {"chapters": [], "nextChapter": 1})
    put("game_history.json", quiet)
    assert not archive_saga.archive_saga("ollama", ws, turns=3, min_entries=5), "the end of the log is not used up in search of open talk"
    assert log() == quiet

    # A chapter from before 1.95 could end on a whisper whose reply stayed in the log.
    def chapter(n, entries, **extra):
        put(f"sagas/chapter-{n:03d}.json", {"id": f"chapter-{n:03d}", "title": f"章{n}", "content": f"本文{n}", "sourceTurnIds": ids(entries), **extra})
        put(f"sagas/verbatim/chapter-{n:03d}.json", entries)

    def told():
        return [c["content"] for c in memory_common.list_saga_chapters(ws)]

    chapter(1, [user(1, "歩く"), gm(1, "道"), user(2, "手紙", "whisper")])
    chapter(2, [gm(2, "手紙"), user(3, "歩く"), gm(3, "道")])
    chapter(3, [user(4, "歩く"), gm(4, "道")])
    put("sagas/index.json", {"chapters": ["chapter-001", "chapter-002", "chapter-003"], "nextChapter": 4})
    put("game_history.json", [user(5, "歩く"), gm(5, "道")])
    assert told() == ["本文3"], told()
    put("sagas/index.json", {"chapters": ["chapter-001"], "nextChapter": 4})
    sent.clear()
    put("game_history.json", [gm(2, "手紙の返事"), *(m for n in range(3, 9) for m in (user(n, "歩く"), gm(n, "道")))])
    assert archive_saga.archive_saga("ollama", ws, turns=5, min_entries=5)
    assert "手紙" not in sent[0]

    # An answered whisper at the end of a chapter does not hide what comes after it.
    chapter(1, [user(1, "歩く"), gm(1, "道"), user(2, "手紙", "whisper"), gm(2, "手紙")])
    chapter(2, [user(3, "歩く"), gm(3, "道")])
    put("sagas/index.json", {"chapters": ["chapter-001", "chapter-002"], "nextChapter": 3})
    put("game_history.json", [m for n in range(4, 11) for m in (user(n, "歩く"), gm(n, f"公開{n}"))])
    assert told() == ["本文2"], told()
    sent.clear()
    put("sagas/index.json", {"chapters": ["chapter-001"], "nextChapter": 3})
    assert archive_saga.archive_saga("ollama", ws, turns=6, min_entries=5)
    assert all(f"公開{n}" in sent[0] for n in (4, 5, 6)), sent[0]

    # Without its source log nobody can know what an old chapter retells. One written by hand names no messages.
    put("game_history.json", [])
    chapter(5, [user(4, "歩く"), gm(4, "道")])
    put("sagas/index.json", {"chapters": ["chapter-005"], "nextChapter": 6})
    assert told() == ["本文5"]
    (ws / "sagas/verbatim/chapter-005.json").write_text("{broken", encoding="utf-8")
    assert told() == []
    chapter(5, [])
    (ws / "sagas/verbatim/chapter-005.json").unlink()
    assert told() == ["本文5"]

    # Another adventure in the same folder uses the same message IDs.
    chapter(1, [gm(0, "開幕"), user(1, "歩く"), gm(1, "道")])
    chapter(2, [user(2, "歩く"), gm(2, "道")])
    put("sagas/index.json", {"chapters": ["chapter-001", "chapter-002"], "nextChapter": 3})
    put("game_history.json", [user(3, "歩く"), gm(3, "道")])
    assert told() == ["本文1", "本文2"]
    put("game_history.json", [user(2, "歩く"), gm(2, "別の道")])
    assert told() == ["本文1"], "restored to an earlier point"
    put("game_history.json", [gm(0, "開幕")])
    assert told() == [], "a new adventure"
    put("game_history.json", [{**gm(0, "開幕"), "id": "quickstart-opening"}, user(9, "歩く")])
    assert told() == [], "a new adventure that begins in another way"
    put("sagas/index.json", {"chapters": None})
    assert told() == []
    chapter(3, [gm(0, "開幕"), user(1, "泳ぐ"), gm(1, "海")])
    put("sagas/index.json", {"chapters": ["chapter-001", "chapter-002", "chapter-003"], "nextChapter": 4})
    put("game_history.json", [user(2, "泳ぐ"), gm(2, "海")])
    assert told() == ["本文3"], "and its own first chapter"

print("saga privacy: OK")
