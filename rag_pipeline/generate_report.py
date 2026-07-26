"""
Fills Nokia's LDD_University_Connect.xlsx template with questionnaire answers
for a given session/site, instead of generating a new blank workbook.

Design notes:
- The template represents ONE site's Logical Design Data document, so this
  generates one filled COPY of the template per session_id — it never
  edits TEMPLATE_PATH in place.
- Only cells listed in CELL_MAP are written. Every other cell, style,
  merge, column width, etc. from the original template is left untouched.
- Password fields (Project admin Password; Access Details portal/CLI
  password columns) are intentionally NOT collected or written anywhere —
  those cells are left blank in the output for the team to fill in
  manually/securely, since plaintext infra passwords shouldn't sit in the
  chatbot's MySQL history table.
- Three sheets are intentionally left completely untouched because the
  template doesn't define a fixed, fillable row structure for them:
  "Resources" (POD table has headers only, no row structure), "Supported
  UE's" (no table at all, just a note), and "Sheet1" (a hardware rack
  layout diagram, not a data-entry form). These need manual completion.
"""

import os
from datetime import date

from database import SessionLocal
from models import QuestionnaireHistory
from questionnaire import FIELD_NAMES

TEMPLATE_PATH = os.path.join(os.path.dirname(__file__), "documents", "LDD_University_Connect.xlsx")
DEFAULT_OUTPUT_DIR = os.path.join(os.path.dirname(__file__), "reports")

LDD_SHEET = "Logical Design Data "  # NOTE: trailing space is part of the real sheet name
NET_SHEET = "Networks and VLANs"
ACCESS_SHEET = "Access Details"
SUB_SHEET = "Subscriber Details"
POWER_SHEET = "Power Requirements"
VERSION_SHEET = "Version History"

# field_name -> (sheet_name, cell_ref)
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

    # Networks and VLANs - Subnet Allocation (rows 7-8; D7/D8 mask already prefilled, leave alone)
    "net_1_network": (NET_SHEET, "B7"),
    "net_1_vlan_id": (NET_SHEET, "C7"),
    "net_1_gateway": (NET_SHEET, "F7"),
    "net_1_routed_pe": (NET_SHEET, "G7"),
    "net_2_network": (NET_SHEET, "B8"),
    "net_2_vlan_id": (NET_SHEET, "C8"),
    "net_2_gateway": (NET_SHEET, "F8"),
    "net_2_routed_pe": (NET_SHEET, "G8"),

    # Networks and VLANs - IP Assignments (rows 12-14)
    "ipassign_1_host": (NET_SHEET, "B12"), "ipassign_1_interface": (NET_SHEET, "C12"),
    "ipassign_1_ip": (NET_SHEET, "D12"), "ipassign_1_mask": (NET_SHEET, "E12"),
    "ipassign_1_gateway": (NET_SHEET, "F12"), "ipassign_1_fqdn": (NET_SHEET, "G12"),
    "ipassign_1_remark": (NET_SHEET, "H12"),
    "ipassign_2_host": (NET_SHEET, "B13"), "ipassign_2_interface": (NET_SHEET, "C13"),
    "ipassign_2_ip": (NET_SHEET, "D13"), "ipassign_2_mask": (NET_SHEET, "E13"),
    "ipassign_2_gateway": (NET_SHEET, "F13"), "ipassign_2_fqdn": (NET_SHEET, "G13"),
    "ipassign_2_remark": (NET_SHEET, "H13"),
    "ipassign_3_host": (NET_SHEET, "B14"), "ipassign_3_interface": (NET_SHEET, "C14"),
    "ipassign_3_ip": (NET_SHEET, "D14"), "ipassign_3_mask": (NET_SHEET, "E14"),
    "ipassign_3_gateway": (NET_SHEET, "F14"), "ipassign_3_fqdn": (NET_SHEET, "G14"),
    "ipassign_3_remark": (NET_SHEET, "H14"),

    # Networks and VLANs - Network Services
    "svc_dns_primary": (NET_SHEET, "C21"),
    "svc_dns_secondary": (NET_SHEET, "C22"),
    "svc_ntp1": (NET_SHEET, "C23"),
    "svc_ntp2": (NET_SHEET, "C24"),

    # Access Details (rows 8-12; G/I password columns intentionally not mapped)
    "access_1_login": (ACCESS_SHEET, "C8"), "access_1_site": (ACCESS_SHEET, "D8"),
    "access_1_url": (ACCESS_SHEET, "E8"), "access_1_portal_account": (ACCESS_SHEET, "F8"),
    "access_1_cli_account": (ACCESS_SHEET, "H8"),
    "access_2_login": (ACCESS_SHEET, "C9"), "access_2_site": (ACCESS_SHEET, "D9"),
    "access_2_url": (ACCESS_SHEET, "E9"), "access_2_portal_account": (ACCESS_SHEET, "F9"),
    "access_2_cli_account": (ACCESS_SHEET, "H9"),
    "access_3_login": (ACCESS_SHEET, "C10"), "access_3_site": (ACCESS_SHEET, "D10"),
    "access_3_url": (ACCESS_SHEET, "E10"), "access_3_portal_account": (ACCESS_SHEET, "F10"),
    "access_3_cli_account": (ACCESS_SHEET, "H10"),
    "access_4_login": (ACCESS_SHEET, "C11"), "access_4_site": (ACCESS_SHEET, "D11"),
    "access_4_url": (ACCESS_SHEET, "E11"), "access_4_portal_account": (ACCESS_SHEET, "F11"),
    "access_4_cli_account": (ACCESS_SHEET, "H11"),
    "access_5_login": (ACCESS_SHEET, "C12"), "access_5_site": (ACCESS_SHEET, "D12"),
    "access_5_url": (ACCESS_SHEET, "E12"), "access_5_portal_account": (ACCESS_SHEET, "F12"),
    "access_5_cli_account": (ACCESS_SHEET, "H12"),

    # Power Requirements (Actual Spec column C, rows 4-5)
    "power_1_spec": (POWER_SHEET, "C4"),
    "power_2_spec": (POWER_SHEET, "C5"),
}

# Subscriber Details: columns C,D,E,F = Subscriber1..4, rows 7-13 = the 7 params
_SUB_ROWS = {
    "msisdn": 7, "imsi": 8, "imei": 9, "serial_number": 10,
    "ue_model": 11, "android_version": 12, "voicemail_number": 13,
}
_SUB_COLS = {1: "C", 2: "D", 3: "E", 4: "F"}
for _n, _col in _SUB_COLS.items():
    for _param, _row in _SUB_ROWS.items():
        CELL_MAP[f"sub{_n}_{_param}"] = (SUB_SHEET, f"{_col}{_row}")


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

    changed = is_first_generation
    for field_name, value in answers.items():
        if field_name not in CELL_MAP:
            continue  # e.g. version_author / version_summary, handled separately below
        sheet_name, cell_ref = CELL_MAP[field_name]
        target_cell = wb[sheet_name][cell_ref]
        if target_cell.value != value:
            changed = True
        target_cell.value = value

    if changed:
        _append_version_history_row(wb[VERSION_SHEET], answers)

    wb.save(output_path)
    return output_path


if __name__ == "__main__":
    import sys
    sid = sys.argv[1] if len(sys.argv) > 1 else "test-session"
    print(f"Report written to: {generate(sid)}")