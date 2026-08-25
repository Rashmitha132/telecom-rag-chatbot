"""
Field validation for the ABC Testing Chatbot questionnaire.

Classifies every field into one of four types and validates submitted
values accordingly:

    numeric        - digits only (e.g. counts, VLAN Id, msisdn, imsi)
    ip              - dotted-decimal IPv4 address (e.g. gateway, DNS server)
    alphanumeric    - letters + digits + limited symbols ( . _ - / : , = )
                      (e.g. hostname, namespace, port mapping, node labels)
    text            - free text; must contain at least one letter and no
                      digits at all (matches the frontend, which hard-
                      blocks every digit keystroke in "text" fields)

This module is standalone and does not modify questionnaire.py or
main.py. Import FIELD_TYPES / validate_field() wherever validation is
needed (typically in the /questionnaire/submit endpoint in main.py).

NOTE ON _ALPHANUMERIC_RE: widened to include ',' and '=' so that
key=value,key2=value2 style Kubernetes node labels (field #20) and
comma-separated port lists like 8080,8443 (field #22) don't get
rejected. If your team enters these fields differently in practice,
tighten this regex back down.

NOTE ON VIP / DNS fields (prereq_networking_dns, prereq_networking_vip):
left as "alphanumeric" rather than "ip" because it was never confirmed
whether these are always a single IPv4 address or sometimes a list /
hostname. If they are always a single IPv4 address, change their type
below to "ip" for stricter validation.

NOTE ON "text" DIGIT HANDLING (updated): the frontend's live keystroke
filter for "text" fields hard-blocks every digit character (via
questionnaire.js's FIELD_TYPE_FILTERS.text.charAllowed = /^[^0-9]$/),
so a value like "Site A1" can never actually be typed into a "text"
field in the UI. Previously this backend only rejected values that
were PURELY numeric, which meant a value the frontend could never
produce (any digit at all) would still have been accepted here if it
ever arrived some other way (e.g. autosave replay, API called
directly, pasted value that slipped past the paste filter). The "text"
branch below now rejects ANY digit, not just purely-numeric values, so
frontend and backend agree exactly on what's allowed.
"""

import re


# ---------------------------------------------------------------------------
# Regex patterns per type
# ---------------------------------------------------------------------------

_NUMERIC_RE = re.compile(r"^\d+$")

_IP_RE = re.compile(
    r"^(25[0-5]|2[0-4]\d|1?\d{1,2})"
    r"(\.(25[0-5]|2[0-4]\d|1?\d{1,2})){3}$"
)

# letters, digits, dot, underscore, hyphen, forward slash, colon, comma, equals
_ALPHANUMERIC_RE = re.compile(r"^[A-Za-z0-9._\-/:,=]+$")

# must contain at least one letter (rejects purely numeric input)
_TEXT_HAS_LETTER_RE = re.compile(r"[A-Za-z]")

# any digit at all (frontend hard-blocks every digit keystroke in text
# fields, so a value containing so much as one digit could never have
# been typed there in the first place — reject it here too, so the
# backend's rule for "text" matches the frontend's exactly)
_TEXT_HAS_DIGIT_RE = re.compile(r"\d")


# ---------------------------------------------------------------------------
# FIELD_TYPES — the 46 static fields + 5 dynamic control questions
# (keys match `name` values in questionnaire.py exactly)
# ---------------------------------------------------------------------------

FIELD_TYPES = {
    # Logical Design Data - General
    "ldd_version_build": "alphanumeric",   # e.g. "12", "v1.2.3", "ABC_12"
    "ldd_system_type": "text",             # e.g. "Standalone", "NSA" — letters only
    "ldd_site_name": "text",               # e.g. "Helsinki Site" — letters only
    "ldd_anycloud_tenant_name": "alphanumeric",
    "ldd_anycloud_cnf_namespace": "alphanumeric",
    "ldd_anycloud_admin_namespace": "alphanumeric",
    "ldd_tenant_admin_username": "alphanumeric",
    "ldd_hostname": "alphanumeric",

    # Logical Design Data - FAFCNF Pre-Requisites
    "prereq_caas_resources": "alphanumeric",     # e.g. "4 vCPU, 8GB RAM"
    "prereq_kubeconfig": "alphanumeric",         # file paths contain / and digits
    "prereq_namespace": "alphanumeric",
    "prereq_container_registry": "alphanumeric",
    "prereq_networking_plugin_types": "text",    # e.g. "Multus, SR-IOV" — letters only
    "prereq_networking_citm": "alphanumeric",    # config values may have digits/ports
    "prereq_networking_egress": "alphanumeric",  # config values may have digits
    "prereq_prerequisite_charts": "alphanumeric", # e.g. "helm-v3.2", "chart-1.0"
    "prereq_networking_dns": "alphanumeric",
    "prereq_networking_vip": "alphanumeric",
    "prereq_certificates": "text",               # cert names are letters only
    "prereq_node_labels": "alphanumeric",
    "prereq_node_storage": "alphanumeric",
    "prereq_node_ports": "alphanumeric",
    "prereq_logs": "alphanumeric",               # log paths/levels may have digits
    "prereq_node_edge_pods": "alphanumeric",     # pod specs may have digits
    "prereq_storage": "alphanumeric",            # e.g. "100Gi", "500Mi"
    "prereq_node_timezone": "alphanumeric",      # e.g. "UTC+5:30", "GMT-8"

    # Networks and VLANs - Network Services
    "svc_dns_primary": "ip",
    "svc_dns_secondary": "ip",
    "svc_ntp1": "ip",
    "svc_ntp2": "ip",

    # Power Requirements
    "power_1_spec": "alphanumeric",   # e.g. "65W, 19V DC"
    "power_2_spec": "alphanumeric",   # e.g. "45W USB-C"

    # Version History
    "version_author": "text",         # full name — letters only
    "version_summary": "alphanumeric", # may contain version numbers, dates

    # Rack and Cabling Details
    "rack_leafswitch1_uposition": "alphanumeric",
    "rack_leafswitch1_interface": "alphanumeric",
    "rack_leafswitch1_nic": "alphanumeric",
    "rack_controller1_uposition": "alphanumeric",
    "rack_controller1_port": "alphanumeric",
    "rack_controller2_uposition": "alphanumeric",
    "rack_controller2_port": "alphanumeric",
    "rack_controller3_uposition": "alphanumeric",
    "rack_controller3_port": "alphanumeric",
    "rack_compute1_uposition": "alphanumeric",
    "rack_compute1_port": "alphanumeric",

    # Supported UEs
    "supported_ue_models": "alphanumeric",  # e.g. "Galaxy S21, iPhone 14"

    # Dynamic control questions (never written to a cell, but still
    # submitted through the same endpoint, so still need a type)
    "subnet_count": "numeric",
    "ipassign_count": "numeric",
    "access_count": "numeric",
    "subscriber_count": "numeric",
    "resource_pod_count": "numeric",
}


# ---------------------------------------------------------------------------
# Dynamic section fields (subnet, ipassign, access, subscriber, pod)
# Field names are generated at runtime (e.g. "net_1_vlan_id",
# "ipassign_2_ip", "sub3_imsi", "pod_1_cpu_vcpu") so we match on suffix
# pattern instead of an exact key.
# ---------------------------------------------------------------------------

_DYNAMIC_SUFFIX_TYPES = [
    # (regex matching the field name, type)

    # --- Subnet Allocation: net_{i}_* ---
    (re.compile(r"^net_\d+_network$"), "alphanumeric"),  # e.g. "NET_1", "VLAN-10"
    (re.compile(r"^net_\d+_vlan_id$"), "numeric"),
    (re.compile(r"^net_\d+_gateway$"), "ip"),
    (re.compile(r"^net_\d+_routed_pe$"), "text"),        # Yes/No — letters only

    # --- IP Assignments: ipassign_{i}_* ---
    (re.compile(r"^ipassign_\d+_host$"), "alphanumeric"),
    (re.compile(r"^ipassign_\d+_interface$"), "alphanumeric"),
    (re.compile(r"^ipassign_\d+_ip$"), "ip"),
    (re.compile(r"^ipassign_\d+_mask$"), "ip"),
    (re.compile(r"^ipassign_\d+_gateway$"), "ip"),
    (re.compile(r"^ipassign_\d+_fqdn$"), "alphanumeric"),
    (re.compile(r"^ipassign_\d+_remark$"), "alphanumeric"),  # free remarks may have digits

    # --- Access Details: access_{i}_* ---
    (re.compile(r"^access_\d+_login$"), "alphanumeric"),
    (re.compile(r"^access_\d+_site$"), "alphanumeric"),      # site names may have digits
    (re.compile(r"^access_\d+_url$"), "alphanumeric"),
    (re.compile(r"^access_\d+_portal_account$"), "alphanumeric"),
    (re.compile(r"^access_\d+_cli_account$"), "alphanumeric"),

    # --- Subscriber Details: sub{n}_* ---
    (re.compile(r"^sub\d+_msisdn$"), "numeric"),
    (re.compile(r"^sub\d+_imsi$"), "numeric"),
    (re.compile(r"^sub\d+_imei$"), "numeric"),
    (re.compile(r"^sub\d+_serial_number$"), "alphanumeric"),
    (re.compile(r"^sub\d+_ue_model$"), "alphanumeric"),      # e.g. "Samsung A52"
    (re.compile(r"^sub\d+_android_version$"), "alphanumeric"),
    (re.compile(r"^sub\d+_voicemail_number$"), "numeric"),

    # --- Resources (PODs): pod_{i}_* ---
    (re.compile(r"^pod_\d+_required$"), "text"),             # Yes/No — letters only
    (re.compile(r"^pod_\d+_name$"), "alphanumeric"),
    (re.compile(r"^pod_\d+_cpu_vcpu$"), "numeric"),
    (re.compile(r"^pod_\d+_memory_mi$"), "numeric"),
    (re.compile(r"^pod_\d+_storage_gi$"), "numeric"),
]


def get_field_type(field_name: str) -> str:
    """
    Return the type ('numeric' | 'ip' | 'alphanumeric' | 'text') for any
    field name - static, control, or dynamically generated. Falls back to
    'text' if the field is not recognized, so an unmapped field never
    blocks submission outright (though 'text' still requires at least one
    letter and rejects any digits).
    """
    if field_name in FIELD_TYPES:
        return FIELD_TYPES[field_name]

    for pattern, field_type in _DYNAMIC_SUFFIX_TYPES:
        if pattern.match(field_name):
            return field_type

    return "text"


def validate_field(field_name: str, value: str):
    """
    Validate a single submitted value against its field's type.

    Returns (is_valid: bool, error_message: str | None)
    """
    if value is None:
        return False, f"{field_name} has no value."

    value = str(value).strip()
    if value == "":
        return False, f"{field_name} cannot be empty."

    field_type = get_field_type(field_name)

    if field_type == "numeric":
        if not _NUMERIC_RE.match(value):
            return False, f"{field_name} must contain digits only (no letters or symbols)."

    elif field_type == "ip":
        if not _IP_RE.match(value):
            return False, f"{field_name} must be a valid IPv4 address (e.g. 192.168.1.1)."

    elif field_type == "alphanumeric":
        if not _ALPHANUMERIC_RE.match(value):
            return False, f"{field_name} may only contain letters, numbers, and . _ - / : , ="

    elif field_type == "text":
        if _TEXT_HAS_DIGIT_RE.search(value):
            return False, f"{field_name} cannot contain any digits."
        if not _TEXT_HAS_LETTER_RE.search(value):
            return False, f"{field_name} must contain at least one letter."

    return True, None


def validate_fields(answers: dict):
    """
    Validate a dict of {field_name: value} submitted together (e.g. a full
    /questionnaire/submit payload). Returns a dict of
    {field_name: error_message} for every field that failed validation.
    An empty dict means everything passed.
    """
    errors = {}
    for field_name, value in answers.items():
        is_valid, error = validate_field(field_name, value)
        if not is_valid:
            errors[field_name] = error
    return errors