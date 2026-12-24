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

print("saga privacy: OK")
