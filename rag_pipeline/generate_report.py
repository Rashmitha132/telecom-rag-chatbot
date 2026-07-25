import os
from collections import defaultdict
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment

from database import SessionLocal
from models import QuestionnaireHistory
from questionnaire import QUESTIONNAIRE_FIELDS, FIELD_NAMES

DEFAULT_OUTPUT_PATH = os.path.join(os.path.dirname(__file__), "reports", "customer_report.xlsx")


def fetch_submissions():
    db = SessionLocal()
    try:
        rows = db.query(QuestionnaireHistory).order_by(QuestionnaireHistory.changed_at.asc()).all()
    finally:
        db.close()

    sessions = defaultdict(dict)
    for row in rows:
        sessions[row.session_id][row.field_name] = row.new_value
        sessions[row.session_id]["_last_updated"] = row.changed_at
    return sessions


def build_workbook(sessions: dict):
    wb = Workbook()
    ws = wb.active
    ws.title = "Customer Submissions"
    headers = ["Session ID"] + [f["label"] for f in QUESTIONNAIRE_FIELDS] + ["Last Updated"]

    header_fill = PatternFill(start_color="1F4E78", end_color="1F4E78", fill_type="solid")
    header_font = Font(color="FFFFFF", bold=True)
    for col_idx, header in enumerate(headers, start=1):
        cell = ws.cell(row=1, column=col_idx, value=header)
        cell.font = header_font
        cell.fill = header_fill
        cell.alignment = Alignment(horizontal="center", vertical="center")

    row_idx = 2
    for session_id, answers in sessions.items():
        ws.cell(row=row_idx, column=1, value=session_id)
        for col_offset, field_name in enumerate(FIELD_NAMES, start=2):
            ws.cell(row=row_idx, column=col_offset, value=answers.get(field_name, ""))
        last_updated = answers.get("_last_updated")
        ws.cell(row=row_idx, column=len(headers), value=str(last_updated) if last_updated else "")
        row_idx += 1

    return wb


def generate(output_path: str = DEFAULT_OUTPUT_PATH):
    sessions = fetch_submissions()
    wb = build_workbook(sessions)
    os.makedirs(os.path.dirname(output_path), exist_ok=True)
    wb.save(output_path)
    return output_path


if __name__ == "__main__":
    print(f"Report written to: {generate()}")