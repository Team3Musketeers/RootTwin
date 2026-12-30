"""The voice of the agents: a language model that listens and speaks, and calculates nothing.

    GET  /voice             {"on": true}      a model can be reached: credentials are set and the package is installed
    POST /voice/understand  {"question", "before", "facts"}          -> {"asks": [{"ask": "wait", "value": 24}]}
    POST /voice/say         {"question", "before", "facts", "lang"}  -> {"text": "..."} or {"text": null, "why": "..."}

The control room (frontend/src/ops/ui/Ask.tsx) sends what somebody typed. The model chooses which of the questions that tested code
can answer are meant. The page works them out in the twin, as it does without a model, and hands the results back as facts. Then
the model puts the facts into words. Two things it cannot do: decide (there is no way from here to a plan or a machine), and bring
in a number: a sentence with a number, a price, a time or a share that is not among the facts is thrown away, and the page shows the
plain answer of the agents instead. Without credentials nothing changes: the page asks nobody and answers as before.
"""
from __future__ import annotations

import importlib.util
import json
import logging
import os
import re
import threading
import time
from collections import deque
from typing import Annotated

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field, field_validator

from roottwin import auth
from roottwin.copilot import _has_credentials

log = logging.getLogger(__name__)
router = APIRouter(prefix="/voice")
MODEL = "claude-opus-5-6"
A_MINUTE = 30                      # each question costs money: phones in the same room may ask too
A_DAY = int(os.getenv("ROOTTWIN_VOICE_A_DAY", "500"))          # and a page that somebody forgot must not ask all night. Counted from the start of the program
# what tested code can answer (frontend/src/ops/ask.ts), and what the value means
ASKS = {
    "why": "why the agents think it is this cause and not another one",
    "sure": "how sure they are, how often they were right so far",
    "left": "how much time is left until it stops",
    "who": "who can do the work and when",
    "job": "how long the work takes and its steps",
    "cost": "what the plan costs, what doing nothing costs, how big the risk is, whether orders will be late",
    "wrong": "what it costs if the agents are wrong, whether the work is worth it",
    "now": "what happens if it breaks right now",
    "wait": "what happens if the work is done later than planned; value: hours later",
    "slower": "what happens if the machine runs slower until the work; value: speed in percent, 50 to 100",
    "late": "what happens if the spare part or the supplier is late; value: hours late",
    "ill": "what happens if the person who has the job is away",
    "blind": "what the agents cannot see",
    "alone": "what the agents did without asking a person",
    "prices": "where the prices come from and what they are",
}


class Turn(BaseModel):
    question: str = Field(max_length=300)
    answer: str = Field(max_length=1200)


class Heard(BaseModel):
    question: str = Field(min_length=1, max_length=300)
    before: list[Turn] = Field(default_factory=list, max_length=4)
    facts: list[Annotated[str, Field(max_length=600)]] = Field(default_factory=list, max_length=80)

    @field_validator("facts")
    @classmethod
    def not_a_book(cls, facts: list[str]) -> list[str]:
        """The model is paid by the length of what it reads."""
        if sum(map(len, facts)) > 12_000:
            raise ValueError("too much text")
        return facts


class Told(Heard):
    lang: str = Field(default="en", pattern="^(en|fr)$")


LISTEN = """You are the ear of the maintenance agents of a factory. A person in the control room asks something. Choose which of the questions below the person means. The agents then work out the answers with their own tested code.

{asks}

Choose at most three, the most important first, and only what helps to answer. A question that hangs on the one before ("and tomorrow?") is meant in its light. Set value to null where the list names no value, or where the person gave none. When the situation already holds the answer, or when none of the questions fits, choose none."""

SPEAK = """You are the voice of the maintenance agents of a factory. Agents written in tested code have worked out facts. You tell them to the person who asked, as a calm, experienced colleague would: in {lang}, in two to four short sentences, without a greeting, a heading or a list.

Answer the question first. Then say what follows from it for the person, if the facts show it.

Every number, price, time and share is checked against the facts by a program, and an answer with any other number is thrown away. So copy each one as it stands, in digits, with its unit{typing}. Do not add up, subtract, round, convert or estimate. If a number you would like to give is not in the facts, leave it out.

The person decides, not you and not the agents: do not say that something has been ordered, planned or stopped unless the facts say so. If the facts do not hold the answer, set answer to null."""
FRENCH = " (in French writing: 48 900 €, 2,5 %, and times as they stand: 09:21; Day 2 is J2)"


def schema(properties: dict) -> dict:
    return {"type": "json_schema", "schema": {"type": "object", "properties": properties, "required": list(properties), "additionalProperties": False}}


HEARD = schema({"asks": {"type": "array", "items": {"type": "object", "properties": {"ask": {"type": "string", "enum": list(ASKS)}, "value": {"anyOf": [{"type": "number"}, {"type": "null"}]}}, "required": ["ask", "value"], "additionalProperties": False}}})
SAID = schema({"answer": {"anyOf": [{"type": "string"}, {"type": "null"}]}})

# -- the check: nothing may be said that was not calculated ------------------------------------------------------------------------
_TIME = re.compile(r"\b(\d{1,2})[:h](\d{2})\b")
_COUNTS = r"(?:%|€|(?:EUR|percent|per cent|pour ?cent|euros?|hours?|heures?|h|minutes?|min|days?|jours?)\b)"
_NUMBER = re.compile(rf"(€\s?)?(?<![\w.,])(\d+(?:[ \u00a0\u202f,.]\d{{3}})*(?:[.,]\d+)?|\d+)(\s?{_COUNTS})?(?:\s?(?:to|and|or|à|et|ou|-|–)\s?(?=\d[\d.,]*(\s?{_COUNTS})))?", re.I)
# "one" and "un" say nothing, "neuf" is also "new"
_SPELLED = dict(zip("two three four five six seven eight nine ten eleven twelve fifteen twenty thirty forty fifty sixty seventy eighty ninety deux trois quatre cinq sept huit dix onze douze quinze vingt trente quarante cinquante soixante".split(),
                    (2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 15, 20, 30, 40, 50, 60, 70, 80, 90, 2, 3, 4, 5, 7, 8, 10, 11, 12, 15, 20, 30, 40, 50, 60)))
_SPELLED_OUT = re.compile(rf"\b({'|'.join(_SPELLED)})\b", re.I)
_WORDS = re.compile(r"\b(hundreds?|thousands?|millions?|dozens?|half|halves|twice|double[ds]?|triple[ds]?|thirds?|quarters?|cent|cents|mille|milliers?|centaines?|douzaines?|dizaines?|moitié|tiers|quarts?|deux fois|trois fois)\b", re.I)


def _counts(before: str, after: str) -> str:
    a = after.strip().lower()
    return "%" if a[:1] == "%" or a[:3] == "per" or a[:4] == "pour" else "€" if before or a[:1] == "€" or a[:3] == "eur" else "h" if a[:1] == "h" else "min" if a[:3] == "min" else "days" if a[:3] in {"day", "jou"} else ""


def numbers(text: str, french: bool = False) -> list[set[tuple[str, str]]]:
    """Every number with what it counts, ("48900", "€"), ("12", "%"), ("6", "h"), ("2:00", "time"), ("3", ""), in each way it can be read.

    Facts are written the English way (48,900 and 2.5). In a French answer 2,5 is a decimal, but a copied 48,900 is still 48900."""
    text = _SPELLED_OUT.sub(lambda m: str(_SPELLED[m.group(1).lower()]), text)
    out = [{(f"{int(h)}:{m}", "time")} for h, m in _TIME.findall(text)]
    for before, n, after, later in _NUMBER.findall(_TIME.sub(" ", text)):          # later: "7 to 9 h", the 7 counts hours too
        n = re.sub(r"[ \u00a0\u202f]", "", n)
        read = [n.replace(",", ".")] if french else []
        read.append(re.sub(r",(?=\d{3})", "", n).replace(",", "."))
        out.append({(f"{float(r):g}" if r.count(".") < 2 and float(r) < 1e6 else r, _counts(before, after or later)) for r in read})
    return out


def invented(text: str, facts: list[str], question: str = "", french: bool = False) -> list[str]:
    """What stands in the text and in no fact. The number that the person has asked about may be said again.

    What this cannot notice: a calculated number in the wrong place. That is why the calculated answer always stays below."""
    given = "\n".join(facts)
    known = {r for n in (*numbers(given), *numbers(question, french)) for r in n}
    wrong = [n for n in numbers(text, french) if not n & known]
    named = [n if u in {"", "time"} else f"{n} {u}" for n, u in (sorted(w, key=lambda r: -len(r[0]))[0] for w in wrong)]
    return named + [w for w in dict.fromkeys(m.group(0).lower() for m in _WORDS.finditer(text)) if w not in given.lower() and w not in question.lower()]


# -- the model ---------------------------------------------------------------------------------------------------------------------
_client = None
_asked: deque[tuple[float, bool]] = deque(maxlen=A_MINUTE)          # when, and whether another device asked
_day = {"since": 0.0, "asked": 0, "others": 0}


def ready() -> bool:
    return _has_credentials() and importlib.util.find_spec("anthropic") is not None


def turn(request: Request) -> None:
    """Counts a question, or refuses it. Other devices get half of each limit: whoever shows the room can still ask."""
    now, other = time.monotonic(), not auth.here(request)
    lately = [o for t, o in _asked if now - t < 60]
    if len(lately) >= A_MINUTE or (other and sum(lately) >= A_MINUTE // 2):
        raise HTTPException(429, "too many questions at once, try again in a minute")
    if not _day["asked"] or now - _day["since"] > 86_400:
        _day.update(since=now, asked=0, others=0)
    if _day["asked"] >= A_DAY or (other and _day["others"] >= A_DAY // 2):
        raise HTTPException(429, "no more questions to the language model today")
    _day["asked"] += 1
    _day["others"] += other
    _asked.append((now, other))


def wake() -> None:
    """Loads the package before the first question, which would else wait for it."""
    global _client
    try:
        import anthropic
        _client = _client or anthropic.Anthropic(timeout=25, max_retries=1)          # somebody is waiting in front of the screen
    except Exception as e:                               # noqa: BLE001 -- then the first question says what is wrong
        log.warning("voice: %s", type(e).__name__)


def model(system: str, content: str, form: dict) -> dict | None:
    """One question to the model. None: no usable answer, and the page goes on without it."""
    global _client
    import anthropic
    try:
        _client = _client or anthropic.Anthropic(timeout=25, max_retries=1)
        r = _client.beta.messages.create(
            model=MODEL, max_tokens=16000, system=system, messages=[{"role": "user", "content": content}],
            output_config={"effort": "low", "format": form},
            betas=["server-side-fallback-2026-07-01"], fallbacks="default",
        )
    except anthropic.AuthenticationError:
        log.warning("voice: the credentials were refused")
        return None
    except anthropic.RateLimitError:
        log.warning("voice: the account has reached its limit")
        return None
    except anthropic.APIStatusError as e:
        log.warning("voice: the model answered with %s", e.status_code)
        return None
    except anthropic.APIConnectionError:
        log.warning("voice: the model cannot be reached")
        return None
    if r.stop_reason != "end_turn":                      # refusal, max_tokens, schema_enforcement_failed: nothing in it counts
        log.warning("voice: stopped with %s", r.stop_reason)
        return None
    text = next((b.text for b in reversed(r.content) if b.type == "text"), None)
    try:
        return json.loads(text) if text else None
    except ValueError:
        return None


def situation(q: Heard) -> str:
    said = "".join(f"\n<earlier><question>{t.question}</question><answer>{t.answer}</answer></earlier>" for t in q.before)
    return "<facts>\n" + "\n".join(q.facts) + f"\n</facts>{said}\n<question>{q.question}</question>"


@router.get("")
def about() -> dict:
    on = ready()
    if on and _client is None:
        threading.Thread(target=wake, daemon=True).start()
    return dict(on=on)


@router.post("/understand")
def understand(q: Heard, request: Request) -> dict:
    if not ready():
        raise HTTPException(503, "no language model")
    turn(request)
    r = model(LISTEN.format(asks="\n".join(f"- {k}: {v}" for k, v in ASKS.items())), situation(q), HEARD)
    if r is None:
        return dict(asks=None)
    return dict(asks=[a for a in r.get("asks", []) if a.get("ask") in ASKS][:3])


@router.post("/say")
def say(q: Told, request: Request) -> dict:
    if not ready():
        raise HTTPException(503, "no language model")
    turn(request)
    french = q.lang == "fr"
    r = model(SPEAK.format(lang="French" if french else "English", typing=FRENCH if french else ""), situation(q), SAID)
    if r is None:
        return dict(text=None, why="no answer")
    text = (r.get("answer") or "").strip()
    if not text:
        return dict(text=None, why="not in the facts")
    wrong = invented(text, [*q.facts, *(t.answer for t in q.before)], q.question, french)
    if wrong:
        log.warning("voice: thrown away, these were not calculated: %s", ", ".join(wrong))
        return dict(text=None, why="a number that was not calculated")
    return dict(text=text, why=None)
