"""
Fills Nokia's LDD_University_Connect.xlsx template with questionnaire answers
for a given session/site, instead of generating a new blank workbook.

Design notes:
- The template represents ONE site's Logical Design Data document, so this
  generates one filled COPY of the template per session_id — it never
  edits TEMPLATE_PATH in place.
- Only cells listed in CELL_MAP are written, plus cells computed at
  generation time for the dynamic (count-driven) sections below. Every
  other cell, style, merge, column width, etc. from the original template
  is left untouched.
- Password fields (Project admin Password; Access Details portal/CLI
  password columns) are intentionally NOT collected or written anywhere —
  those cells are left blank in the output for the team to fill in
  manually/securely, since plaintext infra passwords shouldn't sit in the
  chatbot's MySQL history table.
- DYNAMIC SECTIONS: Subnets, IP Assignments, Access Logins, Subscribers,
  and Resources/PODs are all count-driven — the chatbot asks "how many?"
  first (a control answer, never itself written to a cell), then only
  that many rows get mapped to cells. The first four have a hard cap
  matching the template's fixed row/column structure (see each
  *_cell_map function); PODs has no cap since the Resources sheet body
  is blank in the template.
- "Sheet1" (rack/cabling) has 5 fixed devices, not count-driven.
  U-Position is asked once per device and written to BOTH column A and C
  (confirmed duplicate in the template, not two separate fields).
- "Supported UE's" gets one free-text field (supported_ue_models) plus
  an auto-written header ("Supported UE Models") at A1.
- ADDITIONAL (CUSTOM) Q&A: optional, unlimited user-authored questions are
  NOT part of the fixed template layout — they're written into a new
  "Additional Questions" sheet (created on first generation if it doesn't
  already exist) rather than mapped to any existing cell. This sheet is
  fully rewritten from the current additional_questions DB rows on every
  generation, so edits/deletes made after a previous generation are
  reflected correctly instead of accumulating stale rows.
"""

import os
from datetime import date

from database import SessionLocal
from models import QuestionnaireHistory, AdditionalQuestion
from questionnaire import (
    FIELD_NAMES,
    SUBNET_MAX, IPASSIGN_MAX, ACCESS_MAX, SUBSCRIBER_MAX,
)

TEMPLATE_PATH = os.path.join(os.path.dirname(__file__), "documents", "LDD_University_Connect.xlsx")
DEFAULT_OUTPUT_DIR = os.path.join(os.path.dirname(__file__), "reports")

LDD_SHEET = "Logical Design Data "  # NOTE: trailing space is part of the real sheet name
NET_SHEET = "Networks and VLANs"
ACCESS_SHEET = "Access Details"
SUB_SHEET = "Subscriber Details"
POWER_SHEET = "Power Requirements"
VERSION_SHEET = "Version History"
SHEET1_SHEET = "Sheet1"
RESOURCES_SHEET = "Resources"
UE_SHEET = "Supported UE's"
ADDITIONAL_SHEET = "Additional Questions"  # new sheet, not part of the original template

# field_name -> (sheet_name, cell_ref)
# cell_ref is normally a single string like "C6". For fields that must be
# written to two cells (e.g. the duplicated U-Position column in Sheet1),
# cell_ref is a list, e.g. ["A5", "C5"] — see the write loop in generate().
# NOTE: Subnets, IP Assignments, Access Logins, Subscribers, and PODs are
# NOT in this static dict anymore — they're computed per-session by the
# *_cell_map() functions below, based on how many the customer said they have.
CELL_MAP = {
    # Logical Design Data - General
    "ldd_version_build": (LDD_SHEET, "C6"),
    "ldd_system_type": (LDD_SHEET, "C7"),
    "ldd_site_name": (LDD_SHEET, "C8"),
    "ldd_anycloud_tenant_name": (LDD_SHEET, "C9"),
    "ldd_anycloud_cnf_namespace": (LDD_SHEET, "C10"),
    "ldd_anycloud_admin_namespace": (LDD_SHEET, "C11"),
    "ldd_tenant_admin_username": (LDD_SHEET, "C12"),
    "ldd_hostname": (LDD_SHEET, "C13"),
    # C14 (Project admin Password) intentionally not mapped

    # Logical Design Data - FAFCNF Pre-Requisites (value column C, rows 20-37)
    "prereq_caas_resources": (LDD_SHEET, "C20"),
    "prereq_kubeconfig": (LDD_SHEET, "C21"),
    "prereq_namespace": (LDD_SHEET, "C22"),
    "prereq_container_registry": (LDD_SHEET, "C23"),
    "prereq_networking_plugin_types": (LDD_SHEET, "C24"),
    "prereq_networking_citm": (LDD_SHEET, "C25"),
    "prereq_networking_egress": (LDD_SHEET, "C26"),
    "prereq_prerequisite_charts": (LDD_SHEET, "C27"),
    "prereq_networking_dns": (LDD_SHEET, "C28"),
    "prereq_networking_vip": (LDD_SHEET, "C29"),
    "prereq_certificates": (LDD_SHEET, "C30"),
    "prereq_node_labels": (LDD_SHEET, "C31"),
    "prereq_node_storage": (LDD_SHEET, "C32"),
    "prereq_node_ports": (LDD_SHEET, "C33"),
    "prereq_logs": (LDD_SHEET, "C34"),
    "prereq_node_edge_pods": (LDD_SHEET, "C35"),
    "prereq_storage": (LDD_SHEET, "C36"),
    "prereq_node_timezone": (LDD_SHEET, "C37"),

    # Networks and VLANs - Network Services
    "svc_dns_primary": (NET_SHEET, "C21"),
    "svc_dns_secondary": (NET_SHEET, "C22"),
    "svc_ntp1": (NET_SHEET, "C23"),
    "svc_ntp2": (NET_SHEET, "C24"),

    # Power Requirements (Actual Spec column C, rows 4-5)
    "power_1_spec": (POWER_SHEET, "C4"),
    "power_2_spec": (POWER_SHEET, "C5"),

    # Rack and Cabling Details (Sheet1) — U-Position dual-written to A & C
    "rack_leafswitch1_uposition": (SHEET1_SHEET, ["A5", "C5"]),
    "rack_leafswitch1_interface": (SHEET1_SHEET, "D7"),
    "rack_leafswitch1_nic": (SHEET1_SHEET, "D8"),
    "rack_controller1_uposition": (SHEET1_SHEET, ["A9", "C9"]),
    "rack_controller1_port": (SHEET1_SHEET, "D9"),
    "rack_controller2_uposition": (SHEET1_SHEET, ["A10", "C10"]),
    "rack_controller2_port": (SHEET1_SHEET, "D10"),
    "rack_controller3_uposition": (SHEET1_SHEET, ["A11", "C11"]),
    "rack_controller3_port": (SHEET1_SHEET, "D11"),
    "rack_compute1_uposition": (SHEET1_SHEET, ["A12", "C12"]),
    "rack_compute1_port": (SHEET1_SHEET, "D12"),

    # Supported UE's — A1 header written automatically in generate(), not
    # driven by an answer. A2 is the actual customer-provided value.
    "supported_ue_models": (UE_SHEET, "A2"),
}


def subnet_cell_map(i: int) -> dict:
    """Networks and VLANs - Subnet Allocation, row i (1-based). Rows 7-8 in
    the template; D (mask) is prefilled per-row and never written by us.
    Clamped to SUBNET_MAX by the caller (see merge step in generate())."""
    row = 6 + i  # 1 -> 7, 2 -> 8
    return {
        f"net_{i}_network": (NET_SHEET, f"B{row}"),
        f"net_{i}_vlan_id": (NET_SHEET, f"C{row}"),
        f"net_{i}_gateway": (NET_SHEET, f"F{row}"),
        f"net_{i}_routed_pe": (NET_SHEET, f"G{row}"),
    }


def ipassign_cell_map(i: int) -> dict:
    """Networks and VLANs - IP Assignments, row i (1-based). Rows 12-14."""
    row = 11 + i  # 1 -> 12, 2 -> 13, 3 -> 14
    return {
        f"ipassign_{i}_host": (NET_SHEET, f"B{row}"),
        f"ipassign_{i}_interface": (NET_SHEET, f"C{row}"),
        f"ipassign_{i}_ip": (NET_SHEET, f"D{row}"),
        f"ipassign_{i}_mask": (NET_SHEET, f"E{row}"),
        f"ipassign_{i}_gateway": (NET_SHEET, f"F{row}"),
        f"ipassign_{i}_fqdn": (NET_SHEET, f"G{row}"),
        f"ipassign_{i}_remark": (NET_SHEET, f"H{row}"),
    }


def access_cell_map(i: int) -> dict:
    """Access Details, login row i (1-based). Rows 8-12. G/I password
    columns are intentionally never mapped."""
    row = 7 + i  # 1 -> 8, ..., 5 -> 12
    return {
        f"access_{i}_login": (ACCESS_SHEET, f"C{row}"),
        f"access_{i}_site": (ACCESS_SHEET, f"D{row}"),
        f"access_{i}_url": (ACCESS_SHEET, f"E{row}"),
        f"access_{i}_portal_account": (ACCESS_SHEET, f"F{row}"),
        f"access_{i}_cli_account": (ACCESS_SHEET, f"H{row}"),
    }


def subscriber_cell_map(n: int) -> dict:
    """Subscriber Details, subscriber column n (1-based -> C,D,E,F). Rows
    7-13 = the 7 parameters."""
    cols = {1: "C", 2: "D", 3: "E", 4: "F"}
    col = cols[n]
    rows = {
        "msisdn": 7, "imsi": 8, "imei": 9, "serial_number": 10,
        "ue_model": 11, "android_version": 12, "voicemail_number": 13,
    }
    return {f"sub{n}_{param}": (SUB_SHEET, f"{col}{row}") for param, row in rows.items()}


def pod_cell_map(pod_index: int) -> dict:
    """Cell refs for POD row `pod_index` (1-based) in the Resources sheet.
    Header spans rows 3-4 (merged category headers + 'Required?' label),
    so POD data starts row 5: POD 1 -> row 5, POD 2 -> row 6, etc. No cap —
    the sheet body is blank in the template."""
    row = 4 + pod_index
    return {
        f"pod_{pod_index}_required": (RESOURCES_SHEET, f"A{row}"),
        f"pod_{pod_index}_name": (RESOURCES_SHEET, f"D{row}"),
        f"pod_{pod_index}_cpu_vcpu": (RESOURCES_SHEET, f"I{row}"),
        f"pod_{pod_index}_memory_mi": (RESOURCES_SHEET, f"K{row}"),
        f"pod_{pod_index}_storage_gi": (RESOURCES_SHEET, f"M{row}"),
    }


def fetch_latest_answers(session_id: str) -> dict:
    """Latest value per field_name for one session, from questionnaire_history."""
    db = SessionLocal()
    try:
        rows = (
            db.query(QuestionnaireHistory)
            .filter(QuestionnaireHistory.session_id == session_id)
            .order_by(QuestionnaireHistory.changed_at.asc())
            .all()
        )
    finally:
        db.close()

    answers = {}
    for row in rows:
        answers[row.field_name] = row.new_value  # later rows overwrite earlier ones
    return answers


def fetch_additional_questions(session_id: str) -> list:
    """All custom Q&A pairs for one session, oldest first, from
    additional_questions."""
    db = SessionLocal()
    try:
        rows = (
            db.query(AdditionalQuestion)
            .filter(AdditionalQuestion.session_id == session_id)
            .order_by(AdditionalQuestion.created_at.asc())
            .all()
        )
    finally:
        db.close()
    return rows


def _next_version_number(ws) -> int:
    """Version History sheet: data starts row 7, count existing entries."""
    count = 0
    row = 7
    while ws.cell(row=row, column=2).value not in (None, ""):
        count += 1
        row += 1
    return count + 1


def _append_version_history_row(ws, answers: dict):
    row = 6 + _next_version_number(ws)  # row 7 = version 1, etc.
    ws.cell(row=row, column=2, value=_next_version_number(ws))  # Version
    ws.cell(row=row, column=3, value=answers.get("version_author", ""))  # Author
    ws.cell(row=row, column=4, value=str(date.today()))  # Date
    ws.cell(row=row, column=5, value=answers.get("version_summary", ""))  # Summary of changes


def _write_additional_questions(wb, session_id: str):
    """Writes this session's custom Q&A pairs into a dedicated
    'Additional Questions' sheet — created on first generation if it
    doesn't exist yet. The sheet body is fully rewritten from the current
    DB rows each time (not appended-to), so a question deleted after a
    prior generation doesn't linger as a stale row in the next one."""
    rows = fetch_additional_questions(session_id)

    if ADDITIONAL_SHEET in wb.sheetnames:
        ws = wb[ADDITIONAL_SHEET]
        if ws.max_row > 1:
            ws.delete_rows(2, ws.max_row - 1)
    else:
        ws = wb.create_sheet(ADDITIONAL_SHEET)
        ws["A1"] = "Question"
        ws["B1"] = "Answer"

    for idx, row in enumerate(rows, start=2):
        ws.cell(row=idx, column=1, value=row.question)
        ws.cell(row=idx, column=2, value=row.answer)


# Control fields that drive dynamic sections. Never written to a cell.
_CONTROL_FIELDS = {
    "subnet_count", "ipassign_count", "access_count",
    "subscriber_count", "resource_pod_count",
}


def _build_session_cell_map(answers: dict) -> dict:
    """CELL_MAP plus every dynamic section's cells, sized to what this
    session's customer actually answered for each *_count control field."""
    session_cell_map = dict(CELL_MAP)

    subnet_count = int(answers.get("subnet_count") or 0)
    for i in range(1, min(subnet_count, SUBNET_MAX) + 1):
        session_cell_map.update(subnet_cell_map(i))

    ipassign_count = int(answers.get("ipassign_count") or 0)
    for i in range(1, min(ipassign_count, IPASSIGN_MAX) + 1):
        session_cell_map.update(ipassign_cell_map(i))

    access_count = int(answers.get("access_count") or 0)
    for i in range(1, min(access_count, ACCESS_MAX) + 1):
        session_cell_map.update(access_cell_map(i))

    subscriber_count = int(answers.get("subscriber_count") or 0)
    for n in range(1, min(subscriber_count, SUBSCRIBER_MAX) + 1):
        session_cell_map.update(subscriber_cell_map(n))

    pod_count = int(answers.get("resource_pod_count") or 0)
    for i in range(1, pod_count + 1):
        session_cell_map.update(pod_cell_map(i))

    return session_cell_map


def generate(session_id: str, output_dir: str = DEFAULT_OUTPUT_DIR) -> str:
    """
    Fills mapped cells with this session's latest questionnaire answers and
    saves the result. The original template on disk is never modified.

    Version History behaviour:
    - If this session has a previously generated report, that file is used
      as the starting point (not the pristine template) so Version History
      rows accumulate across regenerations instead of resetting to
      "Version 1" every time.
    - A new Version History row is only appended if at least one mapped
      field's value actually changed since the last generation (or if this
      is the first generation for this session) — so re-clicking "generate"
      with no new answers doesn't spam the log with identical rows.

    Dynamic section behaviour:
    - subnet_count / ipassign_count / access_count / subscriber_count /
      resource_pod_count are control answers (how many of each the
      customer has). None of them is itself written to a cell; each just
      determines how many *_cell_map() rows get merged into this session's
      cell map. The first four are clamped to the template's hard row cap
      even if a bad/oversized value somehow got stored.

    Additional (custom) Q&A behaviour:
    - Optional, unlimited user-authored questions are written into a
      separate "Additional Questions" sheet, fully rewritten from the
      current DB rows on every generation (see _write_additional_questions).
    """
def _write_chat_history(wb, session_id: str):
    """Writes this session's AI conversation history into a dedicated
    'Chat History' sheet."""
    try:
        from database import SessionLocal
        from models import ChatHistory
        db = SessionLocal()
        try:
            messages = (
                db.query(ChatHistory)
                .filter(ChatHistory.session_id == session_id)
                .order_by(ChatHistory.created_at.asc())
                .all()
            )
            if not messages:
                return

            sheet_name = "Chat History"
            if sheet_name in wb.sheetnames:
                ws = wb[sheet_name]
                if ws.max_row > 1:
                    ws.delete_rows(2, ws.max_row - 1)
            else:
                ws = wb.create_sheet(sheet_name)
                ws["A1"] = "Timestamp"
                ws["B1"] = "Role"
                ws["C1"] = "Message"
                ws.column_dimensions["A"].width = 22
                ws.column_dimensions["B"].width = 12
                ws.column_dimensions["C"].width = 60

            for idx, m in enumerate(messages, start=2):
                ts = m.created_at.strftime("%Y-%m-%d %H:%M:%S") if m.created_at else ""
                ws.cell(row=idx, column=1, value=ts)
                ws.cell(row=idx, column=2, value=m.role.capitalize())
                ws.cell(row=idx, column=3, value=m.message)
        finally:
            db.close()
    except Exception as e:
        print(f"Warning: Could not write chat history to Excel: {e}")


def generate(
    session_id: str,
    output_dir: str = DEFAULT_OUTPUT_DIR,
    save_questionnaire: bool = True,
    save_additional_qa: bool = True,
    include_chat_history: bool = True,
) -> str:
    """
    Fills mapped cells with this session's latest questionnaire answers and
    saves the result. Follows user preference toggles from Settings.
    """
    if not os.path.exists(TEMPLATE_PATH):
        raise FileNotFoundError(
            f"Template not found at {TEMPLATE_PATH}. Place LDD_University_Connect.xlsx "
            f"there before calling generate()."
        )

    from openpyxl import load_workbook

    os.makedirs(output_dir, exist_ok=True)
    output_path = os.path.join(output_dir, f"LDD_{session_id}.xlsx")

    if os.path.exists(output_path):
        wb = load_workbook(output_path)  # build on the previous report for this session
        is_first_generation = False
    else:
        wb = load_workbook(TEMPLATE_PATH)  # keeps all formatting/merges/styles
        is_first_generation = True

    answers = fetch_latest_answers(session_id)
    session_cell_map = _build_session_cell_map(answers)

    # Static header, written once per generation, not driven by an answer.
    wb[UE_SHEET]["A1"] = "Supported UE Models"

    if save_questionnaire:
        changed = is_first_generation
        for field_name, value in answers.items():
            if field_name in _CONTROL_FIELDS:
                continue  # control field, not written anywhere
            if field_name not in session_cell_map:
                continue  # e.g. version_author / version_summary, handled separately below
            sheet_name, cell_ref = session_cell_map[field_name]
            cell_refs = cell_ref if isinstance(cell_ref, list) else [cell_ref]
            for ref in cell_refs:
                target_cell = wb[sheet_name][ref]
                if target_cell.value != value:
                    changed = True
                target_cell.value = value

        if changed:
            _append_version_history_row(wb[VERSION_SHEET], answers)

    if save_additional_qa:
        _write_additional_questions(wb, session_id)

    if include_chat_history:
        _write_chat_history(wb, session_id)

    wb.save(output_path)
    return output_path


if __name__ == "__main__":
    import sys
    sid = sys.argv[1] if len(sys.argv) > 1 else "test-session"
    print(f"Report written to: {generate(sid)}")