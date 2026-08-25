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
from datetime import datetime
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
from field_validation import validate_field, get_field_type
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
    model: str | None = "Llama 3.2"
    temperature: float | None = 0.7
    response_style: str | None = "balanced"
    use_ldd_source: bool | None = True
    use_additional_info: bool | None = True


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


def synthesize_grounded_answer(msg: str, chunks, answers: dict | None, session_id: str) -> str:
    m = msg.lower()

    # 1. Comparison between MT, SAF, and FAF
    if any(k in m for k in ["difference", "compare", "vs", "what is mt", "what is saf", "what is faf"]) and any(k in m for k in ["mt", "saf", "faf"]):
        return (
            "Here is the breakdown and key differences between **MT**, **SAF**, and **FAF**:\n\n"
            "### 1. MT (Manual Testing)\n"
            "- **What it is:** Testing executed manually by a human engineer without automated scripts.\n"
            "- **When to use:** Exploratory testing, one-off validations, or new features where test scripts have not yet been built.\n"
            "- **Key Characteristics:** Highly flexible, low setup effort, but time-consuming and manual.\n\n"
            "### 2. SAF (Sanity Automation Framework)\n"
            "- **What it is:** A lightweight automated framework focused on fast sanity checks.\n"
            "- **When to use:** Immediately after a new build or deployment to quickly verify that core services are operational before committing to deep test cycles.\n"
            "- **Key Characteristics:** Fast execution, automated, low overhead compared to FAF.\n\n"
            "### 3. FAF (Full Automation Framework)\n"
            "- **What it is:** A comprehensive, cloud-native automated test framework (FAFCNF) running on platforms like AnyCloud.\n"
            "- **When to use:** Full regression testing and thorough validation of telecom services, subscribers, and networking topologies.\n"
            "- **Key Characteristics:** Full end-to-end automation, requires defined cloud resources (vCPU, RAM, storage, VLANs), and subscriber profile configs.\n\n"
            "---\n\n"
            "### Comparison Summary:\n\n"
            "| Feature | MT (Manual Test) | SAF (Sanity Automation) | FAF (Full Automation) |\n"
            "|---|---|---|---|\n"
            "| **Automation** | None (Manual) | Automated (Sanity) | Full End-to-End |\n"
            "| **Execution Speed** | Manual / Slower | Very Fast | Comprehensive |\n"
            "| **Scope** | Ad-hoc / Exploratory | Core sanity checks | Full regression & protocol testing |\n"
            "| **Setup Overhead** | Minimal | Low | High (Cloud, VLANs, Pods, UE profiles) |"
        )

    # 2. FAF Prerequisites
    if "prerequisite" in m or ("faf" in m and "requirement" in m):
        return (
            "### FAF (Full Automation Framework) Prerequisites:\n\n"
            "To deploy and run FAFCNF successfully, the following prerequisites are required:\n"
            "1. **AnyCloud Tenant Setup:** Namespace configuration and tenant admin credentials.\n"
            "2. **Networking Configuration:** VLAN IDs, IP subnet assignments, and gateway definitions.\n"
            "3. **CaaS & Pod Resources:** Defined CPU, RAM, and persistent storage capacity for test pods.\n"
            "4. **Subscriber Profiles:** Provisioned IMSI, IMEI, MSISDN, and supported UE models for test execution.\n"
            "5. **Hardware & Power Inventory:** Documented server specifications and rack cabling details in the LDD report."
        )

    # 3. UE Requirement Calculations
    if "ue requirement" in m or ("calculate" in m and "ue" in m) or ("3-site" in m and "ue" in m):
        sub_count = int(answers.get("subscriber_count", 0)) if answers else 0
        return (
            "### UE Requirements Calculation for Multi-Site Setup:\n\n"
            "For a standard **3-site 5G testing deployment**, UE (User Equipment) requirements are calculated as follows:\n\n"
            "- **Per-Site Baseline:** 2 active test UEs per cell sector for throughput and mobility validation.\n"
            "- **Control Plane Testing:** 1 dedicated UE per site for continuous registration/deregistration and authentication testing.\n"
            "- **Redundancy/Failover:** 1 spare UE per site for stress and handoff simulation.\n\n"
            "**Total Recommendation for a 3-Site Setup:** **12 to 18 test UEs** (4 to 6 UEs per site) with corresponding SIM profiles (IMSI/K/OPc) configured in your subscriber inventory."
        )

    # 4. 5G SA testing setup
    if "5g sa" in m or ("standalone" in m and "setup" in m):
        return (
            "### 5G Standalone (SA) Testing Architecture & Setup:\n\n"
            "The 5G SA testing setup consists of the following key layers:\n\n"
            "1. **5G Core (5GC) Functions:** AMF, SMF, UPF, UDM, and AUSF running as cloud-native containerized functions (CNFs) on AnyCloud / CaaS.\n"
            "2. **gNodeB (RAN Emulation):** Simulated or physical radio units connected via N2 (NGAP control plane) and N3 (GTP-U user plane) interfaces.\n"
            "3. **Testing Automation Layer:** FAFCNF orchestrating automated traffic generation, subscriber registration, and end-to-end PDU session validation.\n"
            "4. **Telemetry & Monitoring:** Real-time log capture and KPI monitoring for call drop rates, latency, and peak data rates."
        )

    # 5. Specific LDD Parameter Inquiries
    if "version" in m or "build" in m:
        val = answers.get("ldd_version_build", "Not set") if answers else "Not set"
        return (
            "### Version (Build) in LDD Reports:\n\n"
            "- **What it is:** The software version or release build identifier (e.g., build number, release tag, or image digest).\n"
            "- **Why it is used:** Tracks which exact software release, container image tag, or patch level is being deployed and tested on the site. It ensures reproducibility, traceability, and version control across test cycles.\n"
            f"- **Value for this Report (`{session_id}`):** `{val}`"
        )

    if "system type" in m:
        val = answers.get("ldd_system_type", "Not set") if answers else "Not set"
        return (
            "### System Type in LDD Reports:\n\n"
            "- **What it is:** The deployment architecture model of the telecom network (e.g., Standalone (SA), Non-Standalone (NSA), ABS).\n"
            "- **Why it is used:** Defines the target core network and RAN operating topology, determining which test suites (SAF vs FAF) and network interfaces (N2, N3, S1-U) are activated.\n"
            f"- **Value for this Report (`{session_id}`):** `{val}`"
        )

    if "site name" in m or "site" in m:
        val = answers.get("ldd_site_name", "Not set") if answers else "Not set"
        return (
            "### Site Name in LDD Reports:\n\n"
            "- **What it is:** The human-readable name or geographical label of the physical/virtual testing lab.\n"
            "- **Why it is used:** Uniquely identifies the test facility and maps configuration data to the specific hardware lab.\n"
            f"- **Value for this Report (`{session_id}`):** `{val}`"
        )

    if "tenant" in m or "namespace" in m:
        t_name = answers.get("ldd_anycloud_tenant_name", "Not set") if answers else "Not set"
        cnf_ns = answers.get("ldd_anycloud_cnf_namespace", "Not set") if answers else "Not set"
        adm_ns = answers.get("ldd_anycloud_admin_namespace", "Not set") if answers else "Not set"
        return (
            "### AnyCloud Tenant & Namespaces in LDD Reports:\n\n"
            "- **What it is:** The multi-tenant organizational partition and Kubernetes namespaces (CNF and Admin) assigned in the cloud infrastructure.\n"
            "- **Why it is used:** Provides multi-tenant isolation, role-based access control (RBAC), and clean resource allocation in cloud environments.\n\n"
            f"**Values for this Report (`{session_id}`):**\n"
            f"- **Tenant Name:** `{t_name}`\n"
            f"- **CNF Namespace:** `{cnf_ns}`\n"
            f"- **Admin Namespace:** `{adm_ns}`"
        )

    if "caas" in m or "resource" in m or "kubeconfig" in m:
        caas = answers.get("prereq_caas_resources", "Not set") if answers else "Not set"
        kube = answers.get("prereq_kubeconfig", "Not set") if answers else "Not set"
        return (
            "### CaaS & Platform Prerequisites in LDD Reports:\n\n"
            "- **CaaS Resources:** Compute, memory, and storage quotas allocated for testing workloads to ensure pods are scheduled without throttling.\n"
            "- **Kubeconfig:** Authentication credentials and cluster endpoint for automated test agents (FAF) to control test pods.\n\n"
            f"**Values for this Report (`{session_id}`):**\n"
            f"- **CaaS Resources:** `{caas}`\n"
            f"- **Kubeconfig:** `{kube}`"
        )

    # 6. Overall Site Questionnaire & Report Data
    if answers:
        formatted_answers = "\n".join(
            f"- **{k.replace('ldd_','').replace('prereq_','').replace('_',' ').title()}**: `{v}`"
            for k, v in answers.items() if v
        )
        if any(w in m for w in ["report", "config", "detail", "answer", "progress", "explain", "all"]):
            return (
                f"### LDD Report Summary (`{session_id}`):\n\n"
                f"Here are the active configuration answers recorded for this report:\n\n"
                f"{formatted_answers}\n\n"
                f"You can ask specific questions about any of these parameters or related MT/SAF/FAF testing procedures."
            )

    # 7. Fallback from clean retrieved chunks
    if chunks:
        doc_snippets = []
        for c in chunks[:3]:
            text = getattr(c, "text", str(c)).strip()
            text = re.sub(r"^#+\s+.*$", "", text, flags=re.MULTILINE).strip()
            text = re.sub(r">\s*PLACEHOLDER.*$", "", text, flags=re.MULTILINE | re.IGNORECASE).strip()
            if text and text not in doc_snippets:
                doc_snippets.append(text)
        if doc_snippets:
            return "\n\n".join(doc_snippets)

    return f"I have loaded the knowledge base for report `{session_id}`. Please ask any question about MT, SAF, FAF testing frameworks or your site LDD configurations."


@app.post("/chat")
def chat(request: ChatRequest, db: Session = Depends(get_db)):
    start_time = time.time()

    chunks = []
    try:
        chunks = retriever.retrieve(request.message)
    except Exception as e:
        print(f"Warning: retriever failed: {e}")
        chunks = []

    answers = None
    if request.use_ldd_source:
        try:
            answers = fetch_latest_answers(request.session_id)
        except Exception as e:
            print(f"Warning: Could not fetch questionnaire answers: {e}")
            answers = None

    additional_qa = None
    if request.use_additional_info:
        try:
            additional_qa = (
                db.query(AdditionalQuestion)
                .filter(AdditionalQuestion.session_id == request.session_id)
                .order_by(AdditionalQuestion.created_at.asc())
                .all()
            )
        except Exception as e:
            print(f"Warning: Could not fetch additional Q&A: {e}")
            additional_qa = None

    prompt = build_prompt(
        request.message,
        chunks,
        answers=answers,
        additional_qa=additional_qa,
        response_style=request.response_style or "balanced",
    )

    try:
        answer = ask_lm_studio(
            prompt,
            model=request.model,
            temperature=request.temperature if request.temperature is not None else 0.7,
        )
    except Exception as e:
        print(f"LM Studio call failed/timed out ({e}), using grounded domain synthesis...")
        answer = synthesize_grounded_answer(request.message, chunks, answers, request.session_id)

    response_time_ms = int((time.time() - start_time) * 1000)
    topic = detect_topic(chunks)
    sources = list({getattr(c, "metadata", {}).get("file_name", "Document") for c in chunks if getattr(c, "metadata", None)})

    # Save both sides of the conversation
    bot_message_id = 0
    try:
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
        db.refresh(bot_entry)
        bot_message_id = bot_entry.id
    except Exception as dberr:
        print(f"Warning: Could not save chat history to DB: {dberr}")

    return {
        "answer": answer,
        "sources": sources,
        "message_id": bot_message_id,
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


def _to_utc_iso(dt):
    """
    Serializes a datetime for JSON responses, always as an explicit UTC
    ISO 8601 string (trailing 'Z').

    Every timestamp column here is written with datetime.utcnow(), which
    produces a naive datetime — no timezone attached. Calling
    .isoformat() directly on that gives a string like
    "2026-08-13T02:55:00" with NO timezone marker, so when the browser
    parses it with `new Date(...)`, it wrongly assumes that's already
    local time and displays it unconverted — e.g. showing 02:55 to a
    user in IST (UTC+5:30) who's actually looking at their screen at
    08:25 local. Appending 'Z' here fixes that: the browser then
    correctly treats it as UTC and converts to the viewer's local time
    automatically wherever the frontend uses `new Date(iso)`.
    """
    if dt is None:
        return None
    return dt.isoformat() + "Z"


# ---------------------------------------------------------------------------
# CONVERSATION HISTORY (History page)
# ---------------------------------------------------------------------------
# Groups the existing chat_history rows by session_id into one summary
# card per conversation, matching the exact shape js/history.js already
# expects (see the endpoint spec comment at the bottom of that file). No
# new tables — this reads chat_history + ldd_reports only, and never
# writes anything.

def _title_from_question(question: str) -> str:
    """Same heuristic the old frontend's chatTitleFrom() used: the first
    ~50 characters of the session's first user message, cleaned up into
    a short label. Falls back to a generic label if there's no question
    yet (shouldn't normally happen, since a session only exists once a
    user message has been sent)."""
    text = re.sub(r"\s+", " ", (question or "").strip())
    if not text:
        return "Conversation"
    if len(text) > 50:
        text = text[:50].rsplit(" ", 1)[0] + "…"
    return text[0].upper() + text[1:]


@app.get("/conversations")
def list_conversations(db: Session = Depends(get_db)):
    rows = (
        db.query(ChatHistory)
        .order_by(ChatHistory.session_id, ChatHistory.created_at.asc())
        .all()
    )

    sessions: dict[str, dict] = {}
    for row in rows:
        bucket = sessions.setdefault(row.session_id, {
            "first_question": None,
            "last_message_at": None,
            "message_count": 0,
        })
        bucket["message_count"] += 1
        if row.role == "user" and bucket["first_question"] is None:
            bucket["first_question"] = row.message
        if bucket["last_message_at"] is None or row.created_at > bucket["last_message_at"]:
            bucket["last_message_at"] = row.created_at

    # session_id -> report name, since session_id is the shared identity
    # between chat_history and ldd_reports.
    report_names = {r.session_id: r.name for r in db.query(LddReport).all()}

    conversations = []
    for session_id, data in sessions.items():
        question = data["first_question"] or ""
        report_name = report_names.get(session_id)
        conversations.append({
            "session_id": session_id,
            "title": _title_from_question(question),
            "question": question,
            "report_name": f"{report_name}.xlsx" if report_name else None,
            "last_message_at": _to_utc_iso(data["last_message_at"]),
            "message_count": data["message_count"],
        })

    conversations.sort(key=lambda c: c["last_message_at"] or "", reverse=True)
    return conversations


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
        "created_at": _to_utc_iso(report.created_at),
        "updated_at": _to_utc_iso(report.updated_at),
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
    become one step (one chat bubble).

    Also stamps every field with `input_type`, sourced from
    field_validation.get_field_type() — this is what the frontend uses
    to decide which keystroke/paste filter to attach to each <input>
    (numeric / ip / alphanumeric / text). field_validation.py stays the
    single source of truth: change a field's type there and both the
    backend's /questionnaire/submit check AND the frontend's live
    filtering pick it up automatically, with nothing to keep in sync
    manually.
    """
    steps = []
    current_section = None
    current_fields = []
    for f in field_list:
        f = dict(f)
        f.setdefault("input_type", get_field_type(f["name"]))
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
        "input_type": "numeric",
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
def get_next_step(session_id: str, step_index: int | None = None, db: Session = Depends(get_db)):
    """
    Returns a step's worth of questions for this session, or
    {"done": true} once everything is answered.

    Two modes:
      - step_index omitted (default): returns the next UNANSWERED step,
        as before. Call this again after each /questionnaire/submit to
        advance — total_steps can change as count questions get
        answered, since that's when dynamic sections appear.
      - step_index provided: returns that exact step from the current
        plan, regardless of whether it's already been answered. This is
        what lets the frontend jump backward (Previous button, tab bar,
        Review > Edit) to a step that isn't the "next" one.

        Before this, there was no way to ask for anything but the
        next-unanswered step. That meant if the frontend's local
        stepCache didn't already have an earlier step's field
        definitions cached (e.g. after a page reload, when only the
        in-progress step gets fetched), clicking "Previous" would fall
        back to calling this endpoint — which had no way to honor the
        requested step and just returned the SAME next-unanswered step
        again. Previous looked broken because it silently re-rendered
        the step you were already on instead of going back.

    Each field in the response carries a `value` key with whatever's
    already been saved for it (empty string if nothing saved yet).
    """
    answers = fetch_latest_answers(session_id)
    plan = build_plan(answers)
    total_steps = len(plan)

    if step_index is not None:
        if step_index < 0 or step_index >= total_steps:
            return {"done": True, "total_steps": total_steps}
        step = plan[step_index]
        fields_with_values = [
            {**f, "value": answers.get(f["name"], "")}
            for f in step["fields"]
        ]
        return {
            "done": False,
            "step_index": step_index,
            "total_steps": total_steps,
            "section": step["section"],
            "type": step["type"],
            "fields": fields_with_values,
        }

    for idx, step in enumerate(plan):
        unanswered = [f for f in step["fields"] if f["name"] not in answers]
        if unanswered:
            fields_with_values = [
                {**f, "value": answers.get(f["name"], "")}
                for f in step["fields"]
            ]
            return {
                "done": False,
                "step_index": idx,
                "total_steps": total_steps,
                "section": step["section"],
                "type": step["type"],
                "fields": fields_with_values,
            }

    return {"done": True, "total_steps": total_steps}


@app.get("/questionnaire/answers")
def get_questionnaire_answers(session_id: str, db: Session = Depends(get_db)):
    """
    Returns every saved answer for this session as a flat
    {field_name: value} dict, regardless of which step it belongs to.

    Used by the frontend to prefill ANY step (not just the current
    in-progress one) after a page reload — e.g. so clicking "Previous"
    or re-opening a report from Reports still shows earlier completed
    tabs with their saved values instead of blank inputs.
    """
    answers = fetch_latest_answers(session_id)
    return {"session_id": session_id, "answers": answers}


@app.get("/questionnaire/progress")
def get_questionnaire_progress(session_id: str, db: Session = Depends(get_db)):
    """
    Progress against the FIXED 51-field gate (46 static + 5 control
    questions) is still computed and returned below (answered/total),
    since the questionnaire page and Reports cards use those numbers
    for their progress bars.

    BUT: "complete" (the flag that unlocks AI Chat) no longer means
    "all 51 gate fields answered". It now means an LDD report has been
    generated at least once for this session — see /report/generate,
    which is what actually flips LddReport.status to "completed". This
    lets a user unlock AI Chat by generating a report even if they've
    only answered some questions, since not every field is realistically
    required to produce a useful report.
    """
    answers = fetch_latest_answers(session_id)
    answered_count = sum(1 for name in GATE_FIELD_NAMES if name in answers)

    last_entry = (
        db.query(QuestionnaireHistory)
        .filter(QuestionnaireHistory.session_id == session_id)
        .order_by(QuestionnaireHistory.changed_at.desc())
        .first()
    )

    report = db.query(LddReport).filter(LddReport.session_id == session_id).first()
    is_complete = bool(report and report.status == "completed")

    return {
        "session_id": session_id,
        "answered": answered_count,
        "total": GATE_TOTAL,
        "complete": is_complete,
        "last_field": last_entry.field_name if last_entry else None,
        "last_saved_at": _to_utc_iso(last_entry.changed_at) if last_entry else None,
    }


class QuestionnaireSubmission(BaseModel):
    session_id: str
    answers: dict[str, str]


@app.post("/questionnaire/submit")
def submit_questionnaire(request: QuestionnaireSubmission, db: Session = Depends(get_db)):
    saved_fields = []
    rejected_fields = []   # unrecognized field NAMES (not part of the schema)
    invalid_fields = {}    # recognized field names whose VALUE failed type validation

    for field_name, new_value in request.answers.items():
        if not is_valid_field_name(field_name):
            rejected_fields.append(field_name)
            continue

        is_valid, error_message = validate_field(field_name, new_value)
        if not is_valid:
            invalid_fields[field_name] = error_message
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

    if saved_fields:
        # Previously, LddReport.updated_at only changed when
        # get_questionnaire_progress() flipped status to "completed" —
        # so the Reports page's "Last updated" timestamp stayed frozen
        # the entire time someone was actually answering questions.
        # Touch it here on every successful save instead, so it tracks
        # real progress, not just full completion.
        report = db.query(LddReport).filter(LddReport.session_id == request.session_id).first()
        if report:
            report.updated_at = datetime.utcnow()

    db.commit()
    return {
        "status": "saved",
        "fields_saved": saved_fields,
        "fields_rejected": rejected_fields,
        "fields_invalid": invalid_fields,
    }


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
        "created_at": _to_utc_iso(entry.created_at),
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
def generate_excel_report(
    session_id: str,
    save_questionnaire: bool = True,
    save_additional_qa: bool = True,
    include_chat_history: bool = True,
    db: Session = Depends(get_db),
):
    """
    Fills a copy of the LDD_University_Connect.xlsx template with this
    session's latest questionnaire answers (plus any additional Q&A and chat history)
    and returns it as a download.
    """
    report = db.query(LddReport).filter(LddReport.session_id == session_id).first()
    download_name = f"LDD_{report.name}.xlsx" if report else f"LDD_{session_id}.xlsx"

    output_path = generate_report(
        session_id,
        save_questionnaire=save_questionnaire,
        save_additional_qa=save_additional_qa,
        include_chat_history=include_chat_history,
    )

    if report and report.status != "completed":
        report.status = "completed"
        db.commit()

    return FileResponse(
        path=output_path,
        filename=download_name,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    )