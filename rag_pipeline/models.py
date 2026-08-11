from sqlalchemy import Column, Integer, String, Text, DateTime, Boolean, Enum, ForeignKey
from sqlalchemy.sql import func
from database import Base

class ChatHistory(Base):
    __tablename__ = "chat_history"
    id = Column(Integer, primary_key=True, index=True)
    session_id = Column(String(64), nullable=False)
    role = Column(Enum("user", "bot"), nullable=False)
    message = Column(Text, nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

class UsageAnalytics(Base):
    __tablename__ = "usage_analytics"
    id = Column(Integer, primary_key=True, index=True)
    session_id = Column(String(64), nullable=False)
    question = Column(Text, nullable=False)
    topic = Column(Enum("MT", "SAF", "FAF", "other"), default="other")
    response_time_ms = Column(Integer)
    retrieval_success = Column(Boolean, default=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

class Feedback(Base):
    __tablename__ = "feedback"
    id = Column(Integer, primary_key=True, index=True)
    chat_history_id = Column(Integer, ForeignKey("chat_history.id"))
    session_id = Column(String(64), nullable=False)
    rating = Column(Enum("up", "down"), nullable=False)
    comment = Column(Text)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

class QuestionnaireHistory(Base):
    __tablename__ = "questionnaire_history"
    id = Column(Integer, primary_key=True, index=True)
    session_id = Column(String(64), nullable=False)
    field_name = Column(String(150), nullable=False)
    old_value = Column(Text)
    new_value = Column(Text, nullable=False)
    changed_at = Column(DateTime(timezone=True), server_default=func.now())


# ---------------------------------------------------------------------------
# LDD REPORTS (multi-report support)
# ---------------------------------------------------------------------------
# One row per named LDD report the user creates. session_id is the same
# session_id already used everywhere in questionnaire_history and by
# generate_report.py (output file = LDD_{session_id}.xlsx) — this table
# just wraps that existing identity with a human-readable name + status,
# it does not replace or duplicate it.
class LddReport(Base):
    __tablename__ = "ldd_reports"
    id = Column(Integer, primary_key=True, index=True)
    session_id = Column(String(64), nullable=False, unique=True, index=True)
    name = Column(String(150), nullable=False)
    status = Column(Enum("in_progress", "completed"), nullable=False, default="in_progress")
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


# ---------------------------------------------------------------------------
# ADDITIONAL (CUSTOM) QUESTIONS
# ---------------------------------------------------------------------------
# Optional, unlimited, user-authored Q&A pairs attached to a report. These
# are separate from the 51 mandatory questionnaire fields and do not count
# toward the completion gate. Saved into the same Excel report as the
# mandatory answers (see generate_report.py).
class AdditionalQuestion(Base):
    __tablename__ = "additional_questions"
    id = Column(Integer, primary_key=True, index=True)
    session_id = Column(String(64), nullable=False, index=True)
    question = Column(Text, nullable=False)
    answer = Column(Text, nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())