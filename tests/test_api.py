import json
import sqlite3

import pytest
from fastapi.testclient import TestClient

from backend import db, logic, main


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("DB_PATH", str(tmp_path / "t.sqlite3"))
    main._hits.clear()
    with TestClient(main.app) as c:
        yield c


def register(c, username="amina"):
    r = c.post("/api/register", json={"username": username, "name": "Амина", "password": "parol-12345"})
    assert r.status_code == 200, r.text


def right_answers(attempt_id):
    """Ҷавобҳои дурустро аз база мехонад (танҳо барои тест)."""
    con = sqlite3.connect(db.path())
    items = json.loads(con.execute("SELECT items FROM attempts WHERE id=?", (attempt_id,)).fetchone()[0])
    con.close()
    return [it["order"].index(0) if it["order"] else str(logic.QUESTIONS[it["id"]]["value"]) for it in items]


def expire(attempt_id):
    con = sqlite3.connect(db.path())
    con.execute("UPDATE attempts SET ends = started - 100 WHERE id=?", (attempt_id,))
    con.commit()
    con.close()


def xp(c):
    return c.get("/api/me").json()["user"]["xp"]


def test_content_hides_answers(client):
    text = client.get("/api/content").text
    for secret in ('"answers"', '"solution"', '"explain"', '"quiz"', '"pool"'):
        assert secret not in text


def test_auth(client):
    assert client.get("/api/me").json() == {"user": None}
    register(client)
    assert client.get("/api/me").json()["user"]["name"] == "Амина"
    client.post("/api/logout", json={})
    assert client.get("/api/me").json() == {"user": None}
    assert client.post("/api/login", json={"username": "amina", "password": "нодуруст"}).status_code == 401
    assert client.post("/api/login", json={"username": "AMINA", "password": "parol-12345"}).status_code == 200
    assert client.post("/api/register", json={"username": "amina", "name": "Б", "password": "parol-12345"}).status_code == 409
    assert client.post("/api/register", json={"username": "new", "name": "Б", "password": "123"}).status_code == 400
    con = sqlite3.connect(db.path())
    stored = con.execute("SELECT password_hash FROM users WHERE username='amina'").fetchone()[0]
    assert "parol-12345" not in stored


def test_login_required(client):
    assert client.post("/api/quizzes/topic-linear/start", json={}).status_code == 401
    assert client.post("/api/exercise", json={"lesson_id": "linear", "index": 0, "answer": "6"}).status_code == 401


def test_exercise_xp_once(client):
    register(client)
    body = {"lesson_id": "linear", "index": 0, "answer": " x = 6 "}
    assert client.post("/api/exercise", json=body).json()["xp"] == 5
    assert client.post("/api/exercise", json=body).json()["xp"] == 0
    assert xp(client) == 5


def test_exercise_no_xp_after_solution(client):
    register(client)
    client.post("/api/exercise/solution", json={"lesson_id": "linear", "index": 1})
    r = client.post("/api/exercise", json={"lesson_id": "linear", "index": 1, "answer": "7"}).json()
    assert r["correct"] and r["xp"] == 0


def test_quiz_flow(client):
    register(client)
    a = client.post("/api/quizzes/topic-quadratic/start", json={}).json()
    assert len(a["items"]) == 6 and "value" not in json.dumps(a)
    answers = right_answers(a["id"])
    assert client.put(f"/api/attempts/{a['id']}", json={"answers": answers}).status_code == 200
    again = client.post("/api/quizzes/topic-quadratic/start", json={}).json()
    assert again["id"] == a["id"] and again["answers"] == answers   # давом, на кӯшиши нав
    r = client.post(f"/api/attempts/{a['id']}/submit", json={"answers": answers}).json()
    assert (r["correct"], r["percent"], r["xp"]) == (6, 100, 60)
    client.post(f"/api/attempts/{a['id']}/submit", json={"answers": answers})
    assert xp(client) == 60                                          # ду бор XP дода намешавад
    b = client.post("/api/quizzes/topic-quadratic/start", json={}).json()
    r = client.post(f"/api/attempts/{b['id']}/submit", json={"answers": right_answers(b["id"])}).json()
    assert r["xp"] == 0                                              # такрор дар ҳамон рӯз
    me = client.get("/api/me").json()
    assert me["progress"]["quadratic"]["quiz"] is True


def test_late_answers_ignored(client):
    register(client)
    a = client.post("/api/quizzes/exam-final/start", json={}).json()
    answers = right_answers(a["id"])
    expire(a["id"])
    assert client.put(f"/api/attempts/{a['id']}", json={"answers": answers}).status_code == 409
    r = client.post(f"/api/attempts/{a['id']}/submit", json={"answers": answers}).json()
    assert r["correct"] == 0 and r["timed_out"]


def test_cannot_touch_other_users_attempt(client):
    register(client)
    a = client.post("/api/quizzes/topic-linear/start", json={}).json()
    client.post("/api/logout", json={})
    register(client, "other")
    assert client.post(f"/api/attempts/{a['id']}/submit", json={"answers": [None] * 6}).status_code == 404


def test_leaderboard(client):
    register(client)
    rows = client.get("/api/leaderboard").json()["rows"]
    assert len(rows) == 11 and rows[-1]["me"] and rows[0]["xp"] == 520


def test_frontend_served(client):
    assert "Axiom" in client.get("/").text
    assert client.get("/app.js").status_code == 200
    assert client.get("/../backend/content.py").status_code == 404
