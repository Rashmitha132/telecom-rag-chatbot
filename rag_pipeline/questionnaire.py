"""
Questionnaire field definitions for the ABC Testing Chatbot.

Redesigned to match the real parameters required by Nokia's
LDD_University_Connect.xlsx template, instead of generic customer-intake
fields. Field `name` values here are the keys used everywhere else
(FastAPI request/response, MySQL questionnaire_history.field_name, and
the CELL_MAP in generate_report.py) — keep these in sync if you rename one.

Sections map 1:1 to sheets/blocks in the template. Fields NOT listed here
(Resources, Supported UE's, Sheet1, and both password columns) are
intentionally excluded — see generate_report.py header comment for why.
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
# Networks and VLANs — Subnet Allocation (2 predefined rows in template)
# ---------------------------------------------------------------------------
for i in (1, 2):
    _add_section("Networks and VLANs - Subnet Allocation", [
        (f"net_{i}_network", f"Network {i} - Name", False),
        (f"net_{i}_vlan_id", f"Network {i} - VLAN Id", False),
        (f"net_{i}_gateway", f"Network {i} - Gateway", False),
        (f"net_{i}_routed_pe", f"Network {i} - Routed at PE", False),
    ])

# ---------------------------------------------------------------------------
# Networks and VLANs — IP Assignments (3 blank rows in template)
# ---------------------------------------------------------------------------
for i in (1, 2, 3):
    _add_section("Networks and VLANs - IP Assignments", [
        (f"ipassign_{i}_host", f"IP Assignment {i} - Host", False),
        (f"ipassign_{i}_interface", f"IP Assignment {i} - Interface", False),
        (f"ipassign_{i}_ip", f"IP Assignment {i} - IP Address", False),
        (f"ipassign_{i}_mask", f"IP Assignment {i} - Mask", False),
        (f"ipassign_{i}_gateway", f"IP Assignment {i} - Gateway", False),
        (f"ipassign_{i}_fqdn", f"IP Assignment {i} - FQDN", False),
        (f"ipassign_{i}_remark", f"IP Assignment {i} - Remark", False),
    ])

# ---------------------------------------------------------------------------
# Networks and VLANs — Network Services (DNS / NTP)
# ---------------------------------------------------------------------------
_add_section("Networks and VLANs - Network Services", [
    ("svc_dns_primary", "DNS primary server - IP Address", False),
    ("svc_dns_secondary", "DNS secondary server - IP Address", False),
    ("svc_ntp1", "NTP Server 1 - IP Address", False),
    ("svc_ntp2", "NTP Server 2 - IP Address", False),
])

# ---------------------------------------------------------------------------
# Access Details (5 login rows; password columns excluded)
# ---------------------------------------------------------------------------
for i in (1, 2, 3, 4, 5):
    _add_section("Access Details", [
        (f"access_{i}_login", f"Login {i}", False),
        (f"access_{i}_site", f"Login {i} - Site", False),
        (f"access_{i}_url", f"Login {i} - URL", False),
        (f"access_{i}_portal_account", f"Login {i} - AnyCloud Portal Account", False),
        (f"access_{i}_cli_account", f"Login {i} - AnyCloud CLI Account", False),
        # NOTE: Portal/CLI password columns intentionally excluded — see generate_report.py
    ])

# ---------------------------------------------------------------------------
# Subscriber Details (up to 4 subscribers)
# ---------------------------------------------------------------------------
for n in (1, 2, 3, 4):
    _add_section("Subscriber Details", [
        (f"sub{n}_msisdn", f"Subscriber {n} - msisdn", False),
        (f"sub{n}_imsi", f"Subscriber {n} - imsi", False),
        (f"sub{n}_imei", f"Subscriber {n} - imei", False),
        (f"sub{n}_serial_number", f"Subscriber {n} - Serial Number", False),
        (f"sub{n}_ue_model", f"Subscriber {n} - UE Model", False),
        (f"sub{n}_android_version", f"Subscriber {n} - Android Version", False),
        (f"sub{n}_voicemail_number", f"Subscriber {n} - Voicemail Number", False),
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

FIELD_NAMES = [f["name"] for f in QUESTIONNAIRE_FIELDS]