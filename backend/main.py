"""API-и FastAPI ва хизматрасонии фронтенд.   uvicorn backend.main:app --reload"""
import json
import re
import sqlite3
import time
from collections import defaultdict, deque
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Union

from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from . import auth, db, logic
from .content import LESSONS, QUIZZES, SUBJECTS

FRONTEND = Path(__file__).resolve().parent.parent / "frontend"


@asynccontextmanager
async def lifespan(app):
    db.init()
    yield


app = FastAPI(title="Axiom & Loop API", lifespan=lifespan)


@app.exception_handler(RequestValidationError)
async def invalid(request, exc):
    return JSONResponse({"detail": "Маълумоти фиристодашуда нодуруст аст."}, status_code=422)


# ---------- моделҳо ----------
class Register(BaseModel):
    username: str = Field(max_length=20)
    name: str = Field(max_length=30)
    password: str = Field(max_length=128)


class Login(BaseModel):
    username: str = Field(max_length=20)
    password: str = Field(max_length=128)


class Name(BaseModel):
    name: str = Field(max_length=30)


class Lesson(BaseModel):
    lesson_id: str


class Exercise(BaseModel):
    lesson_id: str
    index: int
    answer: str = Field(default="", max_length=100)


Answer = Union[int, str, None]


class Answers(BaseModel):
    answers: list[Answer] = Field(max_length=50)


# Маҳдудияти кӯшишҳои воридшавӣ (дар хотира; барои як раванди сервер)
_hits = defaultdict(deque)


def throttle(request: Request, limit: int = 20, window: int = 60):
    q = _hits[request.client.host if request.client else "?"]
    now = time.time()
    while q and q[0] < now - window:
        q.popleft()
    if len(q) >= limit:
        raise HTTPException(429, "Кӯшишҳо аз ҳад зиёданд. Пас аз як дақиқа аз нав санҷед.")
    q.append(now)


def clean_name(name: str) -> str:
    name = " ".join(name.split())
    if not 1 <= len(name) <= 30:
        raise HTTPException(400, "Ном бояд аз 1 то 30 аломат бошад.")
    return name


def get_lesson(lesson_id: str):
    lesson = logic.LESSON_BY_ID.get(lesson_id)
    if not lesson:
        raise HTTPException(404, "Дарс ёфт нашуд.")
    return lesson


# ---------- ҳисоб ----------
@app.post("/api/register")
def register(body: Register, request: Request, response: Response):
    throttle(request)
    username = body.username.strip().lower()
    if not re.fullmatch(r"[a-z0-9_]{3,20}", username):
        raise HTTPException(400, "Логин: 3–20 ҳарфи лотинӣ, рақам ё _.")
    if len(body.password) < 8:
        raise HTTPException(400, "Парол бояд на камтар аз 8 аломат бошад.")
    name = clean_name(body.name)
    hashed = auth.hash_password(body.password)
    try:
        with db.connect(write=True) as con:
            cur = con.execute("INSERT INTO users (username, name, password_hash) VALUES (?,?,?)", (username, name, hashed))
            auth.start_session(con, cur.lastrowid, response)
    except sqlite3.IntegrityError:
        raise HTTPException(409, "Ин логин банд аст. Дигарашро интихоб кунед.")
    return {"ok": True}


@app.post("/api/login")
def login(body: Login, request: Request, response: Response):
    throttle(request)
    with db.connect() as con:
        row = con.execute("SELECT id, password_hash FROM users WHERE username=?", (body.username.strip().lower(),)).fetchone()
    if not row or not auth.check_password(body.password, row["password_hash"]):
        raise HTTPException(401, "Логин ё парол нодуруст аст.")
    with db.connect(write=True) as con:
        auth.start_session(con, row["id"], response)
    return {"ok": True}


@app.post("/api/logout")
def logout(request: Request, response: Response):
    with db.connect(write=True) as con:
        auth.end_session(con, request, response)
    return {"ok": True}


@app.get("/api/me")
def me(request: Request):
    with db.connect(write=True) as con:
        user = auth.current_user(con, request, required=False)
        if not user:
            return {"user": None}
        logic.finalize_expired(con, user["id"])
        user = auth.current_user(con, request)
        prog = logic.progress(con, user["id"])
        stats = logic.quiz_stats(con, user["id"])
        history = [dict(r) for r in con.execute(
            "SELECT quiz_id, correct, total, xp FROM attempts WHERE user_id=? AND finished IS NOT NULL "
            "ORDER BY finished DESC LIMIT 8", (user["id"],))]
        open_quizzes = [r[0] for r in con.execute("SELECT quiz_id FROM attempts WHERE user_id=? AND finished IS NULL", (user["id"],))]
        return {"user": {"name": user["name"], "username": user["username"], "xp": user["xp"], "level": logic.level(user["xp"])},
                "progress": prog, "quizzes": stats, "badges": logic.badges(user, prog, stats),
                "history": history, "taken": sum(s["attempts"] for s in stats.values()), "open": open_quizzes}


@app.patch("/api/me")
def rename(body: Name, request: Request):
    name = clean_name(body.name)
    with db.connect(write=True) as con:
        user = auth.current_user(con, request)
        con.execute("UPDATE users SET name=? WHERE id=?", (name, user["id"]))
    return {"ok": True}


# ---------- мундариҷа ----------
@app.get("/api/content")
def content():
    # Ҷавобҳо, ҳалҳо ва саволҳои квиз ин ҷо фиристода НАМЕШАВАНД.
    lessons = [{**{k: v for k, v in l.items() if k not in ("quiz", "exercises")},
                "exercises": [{"q": x["q"], "hint": x["hint"]} for x in l["exercises"]],
                "questions": len(l["quiz"])} for l in LESSONS]
    quizzes = [{k: z[k] for k in ("id", "lesson", "subject", "exam", "title", "minutes", "count")} for z in QUIZZES]
    return {"subjects": SUBJECTS, "lessons": lessons, "quizzes": quizzes}


# ---------- дарсҳо ----------
@app.post("/api/video")
def video(body: Lesson, request: Request):
    get_lesson(body.lesson_id)
    with db.connect(write=True) as con:
        user = auth.current_user(con, request)
        con.execute("INSERT OR IGNORE INTO videos VALUES (?,?)", (user["id"], body.lesson_id))
    return {"ok": True}


def get_exercise(body: Exercise):
    lesson = get_lesson(body.lesson_id)
    if not 0 <= body.index < len(lesson["exercises"]):
        raise HTTPException(404, "Машқ ёфт нашуд.")
    return lesson["exercises"][body.index]


@app.post("/api/exercise")
def exercise(body: Exercise, request: Request):
    ex = get_exercise(body)
    value = re.sub(r"\s+", "", body.answer.lower()).replace("−", "-").removeprefix("x=")
    with db.connect(write=True) as con:
        user = auth.current_user(con, request)
        if value not in ex["answers"]:
            return {"correct": False, "xp": 0}
        key = (user["id"], body.lesson_id, body.index)
        con.execute("INSERT OR IGNORE INTO exercises (user_id, lesson_id, idx) VALUES (?,?,?)", key)
        row = con.execute("SELECT solved, revealed FROM exercises WHERE user_id=? AND lesson_id=? AND idx=?", key).fetchone()
        xp = 0 if row["solved"] or row["revealed"] else logic.XP_EXERCISE
        con.execute("UPDATE exercises SET solved=1 WHERE user_id=? AND lesson_id=? AND idx=?", key)
        con.execute("UPDATE users SET xp = xp + ? WHERE id=?", (xp, user["id"]))
    return {"correct": True, "xp": xp, "solution": ex["solution"]}


@app.post("/api/exercise/solution")
def solution(body: Exercise, request: Request):
    ex = get_exercise(body)
    with db.connect(write=True) as con:
        user = auth.current_user(con, request)
        key = (user["id"], body.lesson_id, body.index)
        con.execute("INSERT OR IGNORE INTO exercises (user_id, lesson_id, idx) VALUES (?,?,?)", key)
        con.execute("UPDATE exercises SET revealed=1 WHERE user_id=? AND lesson_id=? AND idx=?", key)
    return {"solution": ex["solution"]}


# ---------- квизҳо ----------
def attempt_view(row):
    """Саволҳо бе ҷавоби дуруст; вариантҳо аллакай омехта."""
    items = []
    for it in json.loads(row["items"]):
        x = logic.QUESTIONS[it["id"]]
        items.append({"text": x["text"], "options": [x["options"][i] for i in it["order"]] if "options" in x else None})
    return {"id": row["id"], "quiz_id": row["quiz_id"], "items": items, "answers": json.loads(row["answers"]),
            "left": max(0, row["ends"] - time.time())}


def own_attempt(con, request: Request, attempt_id: int):
    user = auth.current_user(con, request)
    row = con.execute("SELECT * FROM attempts WHERE id=? AND user_id=?", (attempt_id, user["id"])).fetchone()
    if not row:
        raise HTTPException(404, "Кӯшиш ёфт нашуд.")
    return row


@app.post("/api/quizzes/{quiz_id}/start")
def start(quiz_id: str, request: Request):
    quiz = logic.QUIZ_BY_ID.get(quiz_id)
    if not quiz:
        raise HTTPException(404, "Квиз ёфт нашуд.")
    with db.connect(write=True) as con:
        user = auth.current_user(con, request)
        logic.finalize_expired(con, user["id"])
        find = "SELECT * FROM attempts WHERE user_id=? AND quiz_id=? AND finished IS NULL"
        row = con.execute(find, (user["id"], quiz_id)).fetchone()
        if row and row["ends"] <= time.time():
            logic.finalize(con, row)
            row = None
        if not row:
            logic.new_attempt(con, user["id"], quiz)
            row = con.execute(find, (user["id"], quiz_id)).fetchone()
        return attempt_view(row)


def store_answers(con, row, answers):
    if len(answers) != len(json.loads(row["items"])):
        raise HTTPException(400, "Шумораи ҷавобҳо нодуруст аст.")
    answers = [a[:50] if isinstance(a, str) else a for a in answers]
    con.execute("UPDATE attempts SET answers=? WHERE id=?", (json.dumps(answers, ensure_ascii=False), row["id"]))


@app.put("/api/attempts/{attempt_id}")
def save_answers(attempt_id: int, body: Answers, request: Request):
    with db.connect(write=True) as con:
        row = own_attempt(con, request, attempt_id)
        if row["finished"] is not None or time.time() > row["ends"] + logic.GRACE:
            raise HTTPException(409, "Вақт тамом шудааст ё квиз аллакай супорида шудааст.")
        store_answers(con, row, body.answers)
    return {"ok": True}


@app.post("/api/attempts/{attempt_id}/submit")
def submit(attempt_id: int, body: Answers, request: Request):
    with db.connect(write=True) as con:
        row = own_attempt(con, request, attempt_id)
        # ҷавобҳои деромада қабул намешаванд; он чи пештар захира шуда буд, баҳо мегирад
        if row["finished"] is None and time.time() <= row["ends"] + logic.GRACE:
            store_answers(con, row, body.answers)
            row = own_attempt(con, request, attempt_id)
        return logic.finalize(con, row)


# ---------- рейтинг ----------
@app.get("/api/leaderboard")
def leaderboard(request: Request):
    with db.connect() as con:
        user = auth.current_user(con, request, required=False)
        ranked = con.execute(
            "SELECT * FROM (SELECT id, name, xp, sample_lessons, ROW_NUMBER() OVER (ORDER BY xp DESC, id) AS rank FROM users) "
            "WHERE rank <= 10 OR id = ? ORDER BY rank", (user["id"] if user else -1,)).fetchall()
        rows = []
        for r in ranked:
            sample = r["sample_lessons"] is not None
            lessons = r["sample_lessons"] if sample else sum(p["complete"] for p in logic.progress(con, r["id"]).values())
            rows.append({"rank": r["rank"], "name": r["name"], "xp": r["xp"], "level": logic.level(r["xp"]),
                         "lessons": lessons, "sample": sample, "me": bool(user) and r["id"] == user["id"]})
        learners = con.execute("SELECT COUNT(*) FROM users WHERE username IS NOT NULL").fetchone()[0]
    return {"rows": rows, "learners": learners}


@app.get("/api/health")
def health():
    return {"ok": True}


app.mount("/", StaticFiles(directory=FRONTEND, html=True), name="frontend")
