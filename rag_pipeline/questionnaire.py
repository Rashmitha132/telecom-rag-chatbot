QUESTIONNAIRE_FIELDS = [
    {"name": "customer_name", "label": "Customer / Project Name", "required": True},
    {"name": "contact_email", "label": "Contact Email", "required": True},
    {"name": "framework", "label": "Testing Framework Needed (MT/SAF/FAF)", "required": True},
    {"name": "environment", "label": "Environment / Platform", "required": False},
    {"name": "scope", "label": "Test Scope Description", "required": False},
    {"name": "priority", "label": "Priority (Low/Medium/High)", "required": False},
    {"name": "timeline", "label": "Preferred Timeline", "required": False},
]

FIELD_NAMES = [f["name"] for f in QUESTIONNAIRE_FIELDS]