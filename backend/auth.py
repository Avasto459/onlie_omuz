"""Паролҳо (scrypt) ва сессияҳо. Танҳо китобхонаи стандартии Python."""
import hashlib
import hmac
import os
import secrets
import time

from fastapi import HTTPException, Request, Response

COOKIE = "session"
TTL = 60 * 60 * 24 * 30


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.scrypt(password.encode(), salt=salt, n=2**14, r=8, p=1)
    return salt.hex() + ":" + digest.hex()


def check_password(password: str, stored: str) -> bool:
    salt, digest = stored.split(":")
    other = hashlib.scrypt(password.encode(), salt=bytes.fromhex(salt), n=2**14, r=8, p=1)
    return hmac.compare_digest(other.hex(), digest)


def _th(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def start_session(con, user_id: int, response: Response) -> None:
    token = secrets.token_urlsafe(32)
    con.execute("DELETE FROM sessions WHERE expires < ?", (time.time(),))
    con.execute("INSERT INTO sessions VALUES (?, ?, ?)", (_th(token), user_id, time.time() + TTL))
    response.set_cookie(COOKIE, token, max_age=TTL, httponly=True, samesite="lax",
                        secure=os.getenv("COOKIE_SECURE") == "1")


def end_session(con, request: Request, response: Response) -> None:
    token = request.cookies.get(COOKIE)
    if token:
        con.execute("DELETE FROM sessions WHERE token_hash = ?", (_th(token),))
    response.delete_cookie(COOKIE)


def current_user(con, request: Request, required: bool = True):
    token = request.cookies.get(COOKIE)
    row = None
    if token:
        row = con.execute(
            "SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires > ?",
            (_th(token), time.time()),
        ).fetchone()
    if row is None and required:
        raise HTTPException(401, "Аввал ба ҳисоби худ ворид шавед.")
    return row
