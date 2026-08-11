"""
main.py
-------
FastAPI backend for the ABC Testing Chatbot. Wraps the RAG logic from
rag_chat.py into a web server your frontend can call, and logs every
exchange to MySQL (chat_history + usage_analytics).

Usage:
    uvicorn main:app --reload
"""

import re
import time
import uuid
import os
os.environ["HF_HUB_OFFLINE"] = "1"
from fastapi import FastAPI, Depends
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy.orm import Session
from pydantic import BaseModel

from database import get_db
from models import ChatHistory, UsageAnalytics, Feedback, QuestionnaireHistory, LddReport, AdditionalQuestion
from rag_chat import load_retriever, build_prompt, ask_lm_studio
from questionnaire import (
    QUESTIONNAIRE_FIELDS, FIELD_NAMES,
    get_subnet_fields, get_ipassign_fields, get_access_fields,
    get_subscriber_fields, get_pod_fields,
    SUBNET_COUNT_FIELD, IPASSIGN_COUNT_FIELD, ACCESS_COUNT_FIELD,
    SUBSCRIBER_COUNT_FIELD, RESOURCE_POD_COUNT_FIELD,
    SUBNET_MAX, IPASSIGN_MAX, ACCESS_MAX, SUBSCRIBER_MAX,
)
from generate_report import generate as generate_report, fetch_latest_answers
from fastapi.responses import FileResponse

app = FastAPI()

# Allow your HTML/React frontend (running on a different port) to call this API
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # fine for localhost demo; restrict later if needed
    allow_methods=["*"],
    allow_headers=["*"],
)

# Load the retriever once when the server starts, not on every request
retriever = load_retriever()


class ChatRequest(BaseModel):
    message: str
    session_id: str


def detect_topic(chunks):
    """Look at which source file(s) were retrieved to tag the topic."""
    for c in chunks:
        filename = (c.metadata.get("file_name") or "").lower()
        if "mt" in filename:
            return "MT"
        if "saf" in filename:
            return "SAF"
        if "faf" in filename:
            return "FAF"
    return "other"


@app.post("/chat")
def chat(request: ChatRequest, db: Session = Depends(get_db)):
    start_time = time.time()

    chunks = retriever.retrieve(request.message)
    prompt = build_prompt(request.message, chunks)
    answer = ask_lm_studio(prompt)

    response_time_ms = int((time.time() - start_time) * 1000)
    topic = detect_topic(chunks)
    sources = list({c.metadata.get("file_name") for c in chunks})

    # Save both sides of the conversation
    db.add(ChatHistory(session_id=request.session_id, role="user", message=request.message))
    bot_entry = ChatHistory(session_id=request.session_id, role="bot", message=answer)
    db.add(bot_entry)

    # Log analytics
    db.add(UsageAnalytics(
        session_id=request.session_id,
        question=request.message,
        topic=topic,
        response_time_ms=response_time_ms,
        retrieval_success=bool(chunks),
    ))
    db.commit()
    db.refresh(bot_entry)  # so we can return its id for feedback later

    return {
        "answer": answer,
        "sources": sources,
        "message_id": bot_entry.id,  # frontend will need this for thumbs up/down later
    }


class FeedbackRequest(BaseModel):
    message_id: int
    session_id: str
    rating: str  # "up" or "down"
    comment: str | None = None


@app.post("/feedback")
def feedback(request: FeedbackRequest, db: Session = Depends(get_db)):
    if request.rating not in ("up", "down"):
        return {"error": "rating must be 'up' or 'down'"}

    # Remove any prior rating for this same message + session, so only
    # the latest rating is ever kept (an "upsert" instead of piling up rows).
    db.query(Feedback).filter(
        Feedback.chat_history_id == request.message_id,
        Feedback.session_id == request.session_id,
    ).delete()

    entry = Feedback(
        chat_history_id=request.message_id,
        session_id=request.session_id,
        rating=request.rating,
        comment=request.comment,
    )
    db.add(entry)
    db.commit()
    db.refresh(entry)

    return {"status": "saved", "feedback_id": entry.id}


# ---------------------------------------------------------------------------
# LDD REPORTS (multi-report support)
# ---------------------------------------------------------------------------
# A "report" wraps a session_id with a human-readable name + status.
# session_id remains the real identity used everywhere else (questionnaire
# answers, generated Excel filename) — this table never replaces it.

def _serialize_report(report: LddReport) -> dict:
    return {
        "id": report.id,
        "session_id": report.session_id,
        "name": report.name,
        "status": report.status,
        "created_at": report.created_at.isoformat() if report.created_at else None,
        "updated_at": report.updated_at.isoformat() if report.updated_at else None,
    }


class ReportCreate(BaseModel):
    name: str


@app.post("/reports")
def create_report(request: ReportCreate, db: Session = Depends(get_db)):
    session_id = str(uuid.uuid4())
    report = LddReport(session_id=session_id, name=request.name, status="in_progress")
    db.add(report)
    db.commit()
    db.refresh(report)
    return _serialize_report(report)


@app.get("/reports")
def list_reports(db: Session = Depends(get_db)):
    reports = db.query(LddReport).order_by(LddReport.updated_at.desc()).all()
    return [_serialize_report(r) for r in reports]


@app.get("/reports/{session_id}")
def get_report(session_id: str, db: Session = Depends(get_db)):
    report = db.query(LddReport).filter(LddReport.session_id == session_id).first()
    if not report:
        return {"error": "not found"}
    return _serialize_report(report)


@app.delete("/reports/{session_id}")
def delete_report(session_id: str, db: Session = Depends(get_db)):
    """Deletes only the ldd_reports row (the report's name/status wrapper).
    questionnaire_history, additional_questions, and any generated Excel
    file for this session_id are intentionally left untouched — this is a
    demo-scale convenience delete, not a full data-purge."""
    report = db.query(LddReport).filter(LddReport.session_id == session_id).first()
    if not report:
        return {"error": "not found"}
    db.delete(report)
    db.commit()
    return {"status": "deleted", "session_id": session_id}


# ---------------------------------------------------------------------------
# QUESTIONNAIRE
# ---------------------------------------------------------------------------

# Control fields (the "how many?" questions). Each maps to (label, max or
# None if uncapped). These are never written to a template cell — they only
# decide how many dynamic field-groups get asked next.
_CONTROL_FIELD_SPECS = {
    SUBNET_COUNT_FIELD: ("How many subnets do you have?", SUBNET_MAX),
    IPASSIGN_COUNT_FIELD: ("How many IP assignments do you have?", IPASSIGN_MAX),
    ACCESS_COUNT_FIELD: ("How many access logins do you have?", ACCESS_MAX),
    SUBSCRIBER_COUNT_FIELD: ("How many subscribers do you have?", SUBSCRIBER_MAX),
    RESOURCE_POD_COUNT_FIELD: ("How many FAFCNF PODs do you have?", None),
}

# The fixed gate: 46 static fields + 5 control questions = 51. Dynamic
# repeated fields (subnet/ipassign/access/subscriber/POD detail questions)
# are intentionally excluded from this set and do NOT count toward the gate.
GATE_FIELD_NAMES = set(FIELD_NAMES) | set(_CONTROL_FIELD_SPECS.keys())
GATE_TOTAL = len(GATE_FIELD_NAMES)

# Every field name the backend will accept in /questionnaire/submit.
# Built once at import time: all static fields, plus every dynamic field
# name up to each section's max cap (PODs use a regex instead, since they
# have no cap).
_ALL_KNOWN_FIELD_NAMES = set(FIELD_NAMES)
_ALL_KNOWN_FIELD_NAMES |= {f["name"] for f in get_subnet_fields(SUBNET_MAX)}
_ALL_KNOWN_FIELD_NAMES |= {f["name"] for f in get_ipassign_fields(IPASSIGN_MAX)}
_ALL_KNOWN_FIELD_NAMES |= {f["name"] for f in get_access_fields(ACCESS_MAX)}
_ALL_KNOWN_FIELD_NAMES |= {f["name"] for f in get_subscriber_fields(SUBSCRIBER_MAX)}
_ALL_KNOWN_FIELD_NAMES |= set(_CONTROL_FIELD_SPECS.keys())
_POD_FIELD_PATTERN = re.compile(r"^pod_\d+_(required|name|cpu_vcpu|memory_mi|storage_gi)$")


def is_valid_field_name(name: str) -> bool:
    return name in _ALL_KNOWN_FIELD_NAMES or bool(_POD_FIELD_PATTERN.match(name))


def _group_into_steps(field_list, section_override=None):
    """Groups a flat list of field dicts into steps by their 'section'
    value, preserving order. Consecutive fields with the same section
    become one step (one chat bubble)."""
    steps = []
    current_section = None
    current_fields = []
    for f in field_list:
        section = section_override or f["section"]
        if section != current_section:
            if current_fields:
                steps.append({"section": current_section, "type": "fields", "fields": current_fields})
            current_section = section
            current_fields = [f]
        else:
            current_fields.append(f)
    if current_fields:
        steps.append({"section": current_section, "type": "fields", "fields": current_fields})
    return steps


def _control_step(control_field: str):
    label, max_value = _CONTROL_FIELD_SPECS[control_field]
    field = {
        "name": control_field,
        "label": label,
        "section": label,
        "required": True,
        "input_type": "number",
        "min": 0,
        "max": max_value,  # None means uncapped (PODs)
    }
    return {"section": label, "type": "count", "fields": [field]}


def _static_section(section_name):
    return _group_into_steps([f for f in QUESTIONNAIRE_FIELDS if f["section"] == section_name])


def build_plan(answers: dict):
    """Full ordered list of steps for this session, given what's already
    been answered. Dynamic sections only appear once their count control
    question has an answer."""
    plan = []
    plan += _static_section("Logical Design Data - General")
    plan += _static_section("Logical Design Data - FAFCNF Pre-Requisites")

    plan.append(_control_step(SUBNET_COUNT_FIELD))
    subnet_count = int(answers.get(SUBNET_COUNT_FIELD) or 0)
    plan += _group_into_steps(get_subnet_fields(subnet_count))

    plan.append(_control_step(IPASSIGN_COUNT_FIELD))
    ipassign_count = int(answers.get(IPASSIGN_COUNT_FIELD) or 0)
    plan += _group_into_steps(get_ipassign_fields(ipassign_count))

    plan += _static_section("Networks and VLANs - Network Services")

    plan.append(_control_step(ACCESS_COUNT_FIELD))
    access_count = int(answers.get(ACCESS_COUNT_FIELD) or 0)
    plan += _group_into_steps(get_access_fields(access_count))

    plan.append(_control_step(SUBSCRIBER_COUNT_FIELD))
    subscriber_count = int(answers.get(SUBSCRIBER_COUNT_FIELD) or 0)
    plan += _group_into_steps(get_subscriber_fields(subscriber_count))

    plan += _static_section("Power Requirements")

    plan.append(_control_step(RESOURCE_POD_COUNT_FIELD))
    pod_count = int(answers.get(RESOURCE_POD_COUNT_FIELD) or 0)
    plan += _group_into_steps(get_pod_fields(pod_count))

    plan += _static_section("Rack and Cabling Details")
    plan += _static_section("Supported UEs")
    plan += _static_section("Version History")

    return plan


@app.get("/questionnaire")
def get_questionnaire():
    """Legacy: full static field list. Kept for backward compatibility;
    the chat flow should use /questionnaire/next instead, since it also
    covers the dynamic sections."""
    return {"fields": QUESTIONNAIRE_FIELDS}


@app.get("/questionnaire/next")
def get_next_step(session_id: str, db: Session = Depends(get_db)):
    """
    Returns the next unanswered step (one chat bubble's worth of
    questions) for this session, or {"done": true} once everything is
    answered. Call this again after each /questionnaire/submit to get the
    following step — total_steps can change as count questions get
    answered, since that's when dynamic sections appear.
    """
    answers = fetch_latest_answers(session_id)
    plan = build_plan(answers)
    total_steps = len(plan)

    for idx, step in enumerate(plan):
        unanswered = [f for f in step["fields"] if f["name"] not in answers]
        if unanswered:
            return {
                "done": False,
                "step_index": idx,
                "total_steps": total_steps,
                "section": step["section"],
                "type": step["type"],
                "fields": step["fields"],
            }

    return {"done": True, "total_steps": total_steps}


@app.get("/questionnaire/progress")
def get_questionnaire_progress(session_id: str, db: Session = Depends(get_db)):
    """
    Progress against the FIXED 51-field gate (46 static + 5 control
    questions) — NOT the dynamic total_steps from /questionnaire/next.
    This is what the frontend uses to decide whether to unlock AI Chat,
    and what the Dashboard/Reports cards display.
    """
    answers = fetch_latest_answers(session_id)
    answered_count = sum(1 for name in GATE_FIELD_NAMES if name in answers)
    is_complete = answered_count >= GATE_TOTAL

    last_entry = (
        db.query(QuestionnaireHistory)
        .filter(QuestionnaireHistory.session_id == session_id)
        .order_by(QuestionnaireHistory.changed_at.desc())
        .first()
    )

    # Keep ldd_reports.status in sync so list views don't need to
    # recompute progress for every report on every page load.
    report = db.query(LddReport).filter(LddReport.session_id == session_id).first()
    if report and is_complete and report.status != "completed":
        report.status = "completed"
        db.commit()

    return {
        "session_id": session_id,
        "answered": answered_count,
        "total": GATE_TOTAL,
        "complete": is_complete,
        "last_field": last_entry.field_name if last_entry else None,
        "last_saved_at": last_entry.changed_at.isoformat() if last_entry else None,
    }


class QuestionnaireSubmission(BaseModel):
    session_id: str
    answers: dict[str, str]


@app.post("/questionnaire/submit")
def submit_questionnaire(request: QuestionnaireSubmission, db: Session = Depends(get_db)):
    saved_fields = []
    rejected_fields = []
    for field_name, new_value in request.answers.items():
        if not is_valid_field_name(field_name):
            rejected_fields.append(field_name)
            continue

        previous = (
            db.query(QuestionnaireHistory)
            .filter(
                QuestionnaireHistory.session_id == request.session_id,
                QuestionnaireHistory.field_name == field_name,
            )
            .order_by(QuestionnaireHistory.changed_at.desc())
            .first()
        )
        old_value = previous.new_value if previous else None

        db.add(QuestionnaireHistory(
            session_id=request.session_id,
            field_name=field_name,
            old_value=old_value,
            new_value=new_value,
        ))
        saved_fields.append(field_name)

    db.commit()
    return {"status": "saved", "fields_saved": saved_fields, "fields_rejected": rejected_fields}


# ---------------------------------------------------------------------------
# ADDITIONAL (CUSTOM) QUESTIONS
# ---------------------------------------------------------------------------
# Optional, unlimited, user-authored Q&A pairs attached to a report.
# Available anytime — not gated behind the 51-field completion. Written
# into the same Excel report as the mandatory answers (see
# generate_report.py: _write_additional_questions).

class AdditionalQuestionCreate(BaseModel):
    session_id: str
    question: str
    answer: str


def _serialize_additional_question(entry: AdditionalQuestion) -> dict:
    return {
        "id": entry.id,
        "session_id": entry.session_id,
        "question": entry.question,
        "answer": entry.answer,
        "created_at": entry.created_at.isoformat() if entry.created_at else None,
    }


@app.post("/questionnaire/additional")
def add_additional_question(request: AdditionalQuestionCreate, db: Session = Depends(get_db)):
    entry = AdditionalQuestion(
        session_id=request.session_id,
        question=request.question,
        answer=request.answer,
    )
    db.add(entry)
    db.commit()
    db.refresh(entry)
    return _serialize_additional_question(entry)


@app.get("/questionnaire/additional")
def list_additional_questions(session_id: str, db: Session = Depends(get_db)):
    rows = (
        db.query(AdditionalQuestion)
        .filter(AdditionalQuestion.session_id == session_id)
        .order_by(AdditionalQuestion.created_at.asc())
        .all()
    )
    return [_serialize_additional_question(r) for r in rows]


@app.delete("/questionnaire/additional/{question_id}")
def delete_additional_question(question_id: int, db: Session = Depends(get_db)):
    entry = db.query(AdditionalQuestion).filter(AdditionalQuestion.id == question_id).first()
    if not entry:
        return {"error": "not found"}
    db.delete(entry)
    db.commit()
    return {"status": "deleted", "id": question_id}


# ---------------------------------------------------------------------------
# EXCEL REPORT
# ---------------------------------------------------------------------------

@app.get("/report/generate")
def generate_excel_report(session_id: str, db: Session = Depends(get_db)):
    """
    Fills a copy of the LDD_University_Connect.xlsx template with this
    session's latest questionnaire answers (plus any additional Q&A) and
    returns it as a download.
    Requires a session_id query param, e.g.:
        GET /report/generate?session_id=abc-123
    """
    report = db.query(LddReport).filter(LddReport.session_id == session_id).first()
    download_name = f"LDD_{report.name}.xlsx" if report else f"LDD_{session_id}.xlsx"

    output_path = generate_report(session_id)
    return FileResponse(
        path=output_path,
        filename=download_name,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    )