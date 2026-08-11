"""
Questionnaire field definitions for the ABC Testing Chatbot.

Redesigned to match the real parameters required by Nokia's
LDD_University_Connect.xlsx template, instead of generic customer-intake
fields. Field `name` values here are the keys used everywhere else
(FastAPI request/response, MySQL questionnaire_history.field_name, and
the CELL_MAP in generate_report.py) — keep these in sync if you rename one.

Sections map 1:1 to sheets/blocks in the template. Both password columns
(Project admin Password; Access Details portal/CLI passwords) are
intentionally excluded — see generate_report.py header comment for why.

DYNAMIC (count-driven) sections — NOT part of QUESTIONNAIRE_FIELDS below.
Each has a control question (asked first, never written to a cell) and a
get_*_fields(count) function that generates the real questions afterward.
The template enforces a hard row cap for each of these (noted per section);
counts above the cap are clamped down to it.

    Control field                  Cap   Generator function
    ------------------------------ ----- --------------------------
    subnet_count                   2     get_subnet_fields()
    ipassign_count                 3     get_ipassign_fields()
    access_count                   5     get_access_fields()
    subscriber_count               4     get_subscriber_fields()
    resource_pod_count             none  get_pod_fields()
"""

QUESTIONNAIRE_FIELDS = []


def _add_section(section, fields):
    for name, label, required in fields:
        QUESTIONNAIRE_FIELDS.append({
            "name": name,
            "label": label,
            "section": section,
            "required": required,
        })


# ---------------------------------------------------------------------------
# Logical Design Data — General
# ---------------------------------------------------------------------------
_add_section("Logical Design Data - General", [
    ("ldd_version_build", "Version (Build)", True),
    ("ldd_system_type", "System type", True),
    ("ldd_site_name", "Site Name", True),
    ("ldd_anycloud_tenant_name", "AnyCloud Tenant name", True),
    ("ldd_anycloud_cnf_namespace", "AnyCloud Tenant cnf namespace", False),
    ("ldd_anycloud_admin_namespace", "AnyCloud Tenant admin namespace", False),
    ("ldd_tenant_admin_username", "Tenant admin user name", False),
    ("ldd_hostname", "Hostname", False),
    # NOTE: "Project admin Password" intentionally excluded — see generate_report.py
])

# ---------------------------------------------------------------------------
# Logical Design Data — FAFCNF Platform Pre-Requisites
# ---------------------------------------------------------------------------
_add_section("Logical Design Data - FAFCNF Pre-Requisites", [
    ("prereq_caas_resources", "CaaS resources", False),
    ("prereq_kubeconfig", "Service account - kubeconfig file", False),
    ("prereq_namespace", "Namespace", False),
    ("prereq_container_registry", "Container Registry", False),
    ("prereq_networking_plugin_types", "Networking - Plugin types", False),
    ("prereq_networking_citm", "Networking - CITM (Ingress Controller)", False),
    ("prereq_networking_egress", "Networking - Egress", False),
    ("prereq_prerequisite_charts", "Installation of Pre-Requisite Charts", False),
    ("prereq_networking_dns", "Networking - DNS", False),
    ("prereq_networking_vip", "Networking - VIP", False),
    ("prereq_certificates", "Certificates", False),
    ("prereq_node_labels", "Node - Labels", False),
    ("prereq_node_storage", "Node - Storage", False),
    ("prereq_node_ports", "Node - Ports", False),
    ("prereq_logs", "Logs", False),
    ("prereq_node_edge_pods", "Node - Edge Pods", False),
    ("prereq_storage", "Storage", False),
    ("prereq_node_timezone", "Node file - TimeZone", False),
])

# ---------------------------------------------------------------------------
# Networks and VLANs — Network Services (DNS / NTP) — fixed, not dynamic
# ---------------------------------------------------------------------------
_add_section("Networks and VLANs - Network Services", [
    ("svc_dns_primary", "DNS primary server - IP Address", False),
    ("svc_dns_secondary", "DNS secondary server - IP Address", False),
    ("svc_ntp1", "NTP Server 1 - IP Address", False),
    ("svc_ntp2", "NTP Server 2 - IP Address", False),
])

# ---------------------------------------------------------------------------
# Power Requirements (2 predefined rows in template: laptop, USB HUB)
# ---------------------------------------------------------------------------
_add_section("Power Requirements", [
    ("power_1_spec", "Laptop - Actual Spec", False),
    ("power_2_spec", "USB HUB - Actual Spec", False),
])

# ---------------------------------------------------------------------------
# Version History (free-text summary of what changed this submission)
# ---------------------------------------------------------------------------
_add_section("Version History", [
    ("version_author", "Your name (for Version History log)", True),
    ("version_summary", "Summary of changes made", False),
])

# ---------------------------------------------------------------------------
# Rack and Cabling Details (Sheet1) — 5 fixed devices. U-Position is asked
# once per device and written to BOTH column A and C in the template
# (confirmed duplicate, not two separate fields — see generate_report.py
# CELL_MAP). Leaf Switch 1 has an extra Interface + NIC pair the other 4
# devices don't have.
# ---------------------------------------------------------------------------
_add_section("Rack and Cabling Details", [
    ("rack_leafswitch1_uposition", "Leaf Switch 1 - Rack U-Position", True),
    ("rack_leafswitch1_interface", "Leaf Switch 1 - Interface", True),
    ("rack_leafswitch1_nic", "Leaf Switch 1 - NIC", True),
    ("rack_controller1_uposition", "Controller 1 - Rack U-Position", True),
    ("rack_controller1_port", "Controller 1 - Port Mapping", True),
    ("rack_controller2_uposition", "Controller 2 - Rack U-Position", True),
    ("rack_controller2_port", "Controller 2 - Port Mapping", True),
    ("rack_controller3_uposition", "Controller 3 - Rack U-Position", True),
    ("rack_controller3_port", "Controller 3 - Port Mapping", True),
    ("rack_compute1_uposition", "Compute 1 - Rack U-Position", True),
    ("rack_compute1_port", "Compute 1 - Port Mapping", True),
])

# ---------------------------------------------------------------------------
# Supported UE's — sheet originally had no fields at all; adding one
# free-text field. Header ("Supported UE Models") is written automatically
# by generate_report.py, not asked as a question.
# ---------------------------------------------------------------------------
_add_section("Supported UEs", [
    ("supported_ue_models", "Supported UE Models (comma-separated list)", True),
])

FIELD_NAMES = [f["name"] for f in QUESTIONNAIRE_FIELDS]


# ---------------------------------------------------------------------------
# DYNAMIC SECTIONS
# Each control field is asked first (never written to a cell). Its answer
# drives which of the get_*_fields() questions get asked next. All counts
# are clamped to the template's hard row cap.
# ---------------------------------------------------------------------------

SUBNET_COUNT_FIELD = "subnet_count"          # cap 2
IPASSIGN_COUNT_FIELD = "ipassign_count"      # cap 3
ACCESS_COUNT_FIELD = "access_count"          # cap 5
SUBSCRIBER_COUNT_FIELD = "subscriber_count"  # cap 4
RESOURCE_POD_COUNT_FIELD = "resource_pod_count"  # no cap

SUBNET_MAX = 2
IPASSIGN_MAX = 3
ACCESS_MAX = 5
SUBSCRIBER_MAX = 4


def get_subnet_fields(count: int):
    """Networks and VLANs - Subnet Allocation. Template only has 2 rows,
    so count is clamped to SUBNET_MAX."""
    count = max(0, min(count, SUBNET_MAX))
    fields = []
    for i in range(1, count + 1):
        fields.extend([
            {"name": f"net_{i}_network", "label": f"Network {i} - Name", "section": f"Subnet Allocation {i}", "required": True},
            {"name": f"net_{i}_vlan_id", "label": f"Network {i} - VLAN Id", "section": f"Subnet Allocation {i}", "required": True},
            {"name": f"net_{i}_gateway", "label": f"Network {i} - Gateway", "section": f"Subnet Allocation {i}", "required": True},
            {"name": f"net_{i}_routed_pe", "label": f"Network {i} - Routed at PE", "section": f"Subnet Allocation {i}", "required": True},
        ])
    return fields


def get_ipassign_fields(count: int):
    """Networks and VLANs - IP Assignments. Template only has 3 rows,
    so count is clamped to IPASSIGN_MAX."""
    count = max(0, min(count, IPASSIGN_MAX))
    fields = []
    for i in range(1, count + 1):
        fields.extend([
            {"name": f"ipassign_{i}_host", "label": f"IP Assignment {i} - Host", "section": f"IP Assignment {i}", "required": True},
            {"name": f"ipassign_{i}_interface", "label": f"IP Assignment {i} - Interface", "section": f"IP Assignment {i}", "required": True},
            {"name": f"ipassign_{i}_ip", "label": f"IP Assignment {i} - IP Address", "section": f"IP Assignment {i}", "required": True},
            {"name": f"ipassign_{i}_mask", "label": f"IP Assignment {i} - Mask", "section": f"IP Assignment {i}", "required": True},
            {"name": f"ipassign_{i}_gateway", "label": f"IP Assignment {i} - Gateway", "section": f"IP Assignment {i}", "required": True},
            {"name": f"ipassign_{i}_fqdn", "label": f"IP Assignment {i} - FQDN", "section": f"IP Assignment {i}", "required": True},
            {"name": f"ipassign_{i}_remark", "label": f"IP Assignment {i} - Remark", "section": f"IP Assignment {i}", "required": False},
        ])
    return fields


def get_access_fields(count: int):
    """Access Details. Template only has 5 login rows, so count is clamped
    to ACCESS_MAX. Password columns are never asked (see generate_report.py)."""
    count = max(0, min(count, ACCESS_MAX))
    fields = []
    for i in range(1, count + 1):
        fields.extend([
            {"name": f"access_{i}_login", "label": f"Login {i}", "section": f"Access Login {i}", "required": True},
            {"name": f"access_{i}_site", "label": f"Login {i} - Site", "section": f"Access Login {i}", "required": True},
            {"name": f"access_{i}_url", "label": f"Login {i} - URL", "section": f"Access Login {i}", "required": True},
            {"name": f"access_{i}_portal_account", "label": f"Login {i} - AnyCloud Portal Account", "section": f"Access Login {i}", "required": True},
            {"name": f"access_{i}_cli_account", "label": f"Login {i} - AnyCloud CLI Account", "section": f"Access Login {i}", "required": True},
        ])
    return fields


def get_subscriber_fields(count: int):
    """Subscriber Details. Template only has 4 subscriber columns (C-F),
    so count is clamped to SUBSCRIBER_MAX."""
    count = max(0, min(count, SUBSCRIBER_MAX))
    fields = []
    for n in range(1, count + 1):
        fields.extend([
            {"name": f"sub{n}_msisdn", "label": f"Subscriber {n} - msisdn", "section": f"Subscriber {n}", "required": True},
            {"name": f"sub{n}_imsi", "label": f"Subscriber {n} - imsi", "section": f"Subscriber {n}", "required": True},
            {"name": f"sub{n}_imei", "label": f"Subscriber {n} - imei", "section": f"Subscriber {n}", "required": True},
            {"name": f"sub{n}_serial_number", "label": f"Subscriber {n} - Serial Number", "section": f"Subscriber {n}", "required": True},
            {"name": f"sub{n}_ue_model", "label": f"Subscriber {n} - UE Model", "section": f"Subscriber {n}", "required": True},
            {"name": f"sub{n}_android_version", "label": f"Subscriber {n} - Android Version", "section": f"Subscriber {n}", "required": True},
            {"name": f"sub{n}_voicemail_number", "label": f"Subscriber {n} - Voicemail Number", "section": f"Subscriber {n}", "required": False},
        ])
    return fields


def get_pod_fields(pod_count: int):
    """Resources (FAFCNF PODs) — no hard cap in the template (blank body)."""
    fields = []
    for i in range(1, pod_count + 1):
        fields.extend([
            {"name": f"pod_{i}_required", "label": f"POD {i} - Required?", "section": f"Resources - POD {i}", "required": True},
            {"name": f"pod_{i}_name", "label": f"POD {i} - Name", "section": f"Resources - POD {i}", "required": True},
            {"name": f"pod_{i}_cpu_vcpu", "label": f"POD {i} - CPU (VCPU)", "section": f"Resources - POD {i}", "required": True},
            {"name": f"pod_{i}_memory_mi", "label": f"POD {i} - Memory (Mi)", "section": f"Resources - POD {i}", "required": True},
            {"name": f"pod_{i}_storage_gi", "label": f"POD {i} - Storage (Gi)", "section": f"Resources - POD {i}", "required": True},
        ])
    return fields