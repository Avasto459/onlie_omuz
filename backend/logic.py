"""Қоидаҳо: XP, дараҷаҳо, пешрафт, нишонҳо ва санҷиши квизҳо."""
import datetime
import json
import random
import time

from .content import LESSONS, QUIZZES

QUIZ_BY_ID = {z["id"]: z for z in QUIZZES}
LESSON_BY_ID = {l["id"]: l for l in LESSONS}
QUESTIONS = {x["id"]: x for z in QUIZZES for x in z["pool"]}

XP_NEW, XP_REPEAT, XP_EXERCISE = 10, 2, 5
GRACE = 5  # сония барои таъхири шабака


def level(xp: int) -> str:
    return "Устод" if xp >= 350 else "Донанда" if xp >= 150 else "Навомӯз"


def progress(con, user_id: int):
    """Барои ҳар дарс: видео, машқҳо ва квиз."""
    watched = {r[0] for r in con.execute("SELECT lesson_id FROM videos WHERE user_id=?", (user_id,))}
    solved = {}
    for r in con.execute("SELECT lesson_id, idx FROM exercises WHERE user_id=? AND solved=1", (user_id,)):
        solved.setdefault(r[0], []).append(r[1])
    best = quiz_stats(con, user_id)
    out = {}
    for l in LESSONS:
        done = solved.get(l["id"], [])
        video = l["id"] in watched
        quiz = best.get("topic-" + l["id"], {}).get("best", 0) >= 60
        ratio = len(done) / len(l["exercises"])
        out[l["id"]] = {"video": video, "quiz": quiz, "solved": sorted(done), "practice": ratio >= 1,
                        "percent": round((video + ratio + quiz) / 3 * 100),
                        "complete": video and ratio >= 1 and quiz}
    return out


def quiz_stats(con, user_id: int):
    rows = con.execute(
        "SELECT quiz_id, MAX(correct * 100 / total), COUNT(*) FROM attempts "
        "WHERE user_id=? AND finished IS NOT NULL GROUP BY quiz_id", (user_id,))
    return {r[0]: {"best": r[1], "attempts": r[2]} for r in rows}


def badges(user, prog, stats):
    done = lambda s: sum(prog[l["id"]]["complete"] for l in LESSONS if l["subject"] == s)
    total = lambda s: sum(1 for l in LESSONS if l["subject"] == s)
    taken = sum(s["attempts"] for s in stats.values())
    exams = sum(1 for z in QUIZZES if z["exam"] and stats.get(z["id"], {}).get("best", 0) >= 80)
    rows = [
        ("1", "Қадами аввал", "Квизи аввалинро анҷом диҳед", taken, 1),
        ("★", "Бенуқсон", "Дар як квиз ба ҳамаи саволҳо дуруст ҷавоб диҳед", user["perfect"], 1),
        ("10", "10 квиз бе хато", "10 квизро бо натиҷаи комил анҷом диҳед", user["perfect"], 10),
        ("∑", "Ҷӯяндаи математика", "Ҳамаи дарсҳои математикаро анҷом диҳед", done("math"), total("math")),
        ("{ }", "Барномасоз", "Ҳамаи дарсҳои информатикаро анҷом диҳед", done("cs"), total("cs")),
        ("»", "Зудфикр", "Натиҷаи комил бо сарфаи нисфи вақт", user["fast"], 1),
        ("A+", "Омода ба имтиҳон", "Дар ҳар се имтиҳон 80% ё бештар гиред", exams, 3),
        ("350", "Дараҷаи Устод", "350 XP ҷамъ кунед", user["xp"], 350),
    ]
    return [{"icon": i, "name": nm, "how": h, "have": min(v, need), "need": need, "done": v >= need}
            for i, nm, h, v, need in rows]


def is_right(question, order, answer) -> bool:
    if answer is None or answer == "":
        return False
    if "options" in question:
        # answer = ҷои вариант дар экран; order[ҷой] = рақами аслӣ; 0 = дуруст
        return isinstance(answer, int) and 0 <= answer < len(order) and order[answer] == 0
    try:
        return float(str(answer).replace("−", "-").replace(",", ".").strip()) == question["value"]
    except ValueError:
        return False


def new_attempt(con, user_id: int, quiz) -> int:
    chosen = random.sample(quiz["pool"], min(quiz["count"], len(quiz["pool"])))
    items = []
    for x in chosen:
        order = list(range(len(x.get("options", []))))
        random.shuffle(order)
        items.append({"id": x["id"], "order": order})
    now = time.time()
    cur = con.execute(
        "INSERT INTO attempts (user_id, quiz_id, items, answers, started, ends) VALUES (?,?,?,?,?,?)",
        (user_id, quiz["id"], json.dumps(items), json.dumps([None] * len(items)), now, now + quiz["minutes"] * 60))
    return cur.lastrowid


def finalize(con, attempt) -> dict:
    """Квизро як бор баҳо медиҳад ва XP илова мекунад. Даъвати такрорӣ ҳамон натиҷаро медиҳад."""
    if attempt["finished"] is not None:
        return json.loads(attempt["result"])
    uid = attempt["user_id"]
    items, answers = json.loads(attempt["items"]), json.loads(attempt["answers"])
    now = time.time()
    finished = min(now, attempt["ends"])
    today = datetime.date.today().isoformat()
    marks, review, xp = [], [], 0
    for item, ans in zip(items, answers):
        x = QUESTIONS[item["id"]]
        ok = is_right(x, item["order"], ans)
        marks.append(ok)
        if ok:
            prev = con.execute("SELECT last_day FROM seen WHERE user_id=? AND question_id=?", (uid, x["id"])).fetchone()
            if prev is None:
                xp += XP_NEW
            elif prev[0] != today:       # такрор: на бештар аз як бор дар як рӯз
                xp += XP_REPEAT
            con.execute("INSERT OR REPLACE INTO seen VALUES (?,?,?)", (uid, x["id"], today))
        if "options" in x:
            shown = [x["options"][i] for i in item["order"]]
            yours = shown[ans] if isinstance(ans, int) and 0 <= ans < len(shown) else None
            right = x["options"][0]
        else:
            yours = None if ans in (None, "") else str(ans)
            right = str(x["value"])
        review.append({"text": x["text"], "yours": yours, "yours_is_code": "options" not in x,
                       "right": right, "ok": ok, "explain": x["explain"]})
    correct, total = sum(marks), len(marks)
    remaining = max(0, attempt["ends"] - finished)
    limit = attempt["ends"] - attempt["started"]
    result = {"correct": correct, "total": total, "percent": round(correct / total * 100), "xp": xp,
              "used": round(limit - remaining), "timed_out": now >= attempt["ends"], "review": review}
    con.execute("UPDATE attempts SET finished=?, result=?, correct=?, total=?, xp=? WHERE id=?",
                (finished, json.dumps(result, ensure_ascii=False), correct, total, xp, attempt["id"]))
    perfect = correct == total
    con.execute("UPDATE users SET xp = xp + ?, perfect = perfect + ?, fast = MAX(fast, ?) WHERE id=?",
                (xp, int(perfect), int(perfect and remaining >= limit / 2), uid))
    return result


def finalize_expired(con, user_id: int) -> None:
    rows = con.execute("SELECT * FROM attempts WHERE user_id=? AND finished IS NULL AND ends + ? < ?",
                       (user_id, GRACE, time.time())).fetchall()
    for row in rows:
        finalize(con, row)
