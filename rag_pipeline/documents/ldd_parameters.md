# Logical Design Data (LDD) Parameters & Definitions

This guide details the parameters collected in the Nokia LDD (Logical Design Data) questionnaire and explains why each parameter is used during ABC testing and site deployment.

## General Information

### Version (Build)
- **What it is:** The software version or release build identifier (e.g., 123, v24.5.1, Build-884).
- **Why it is used:** Tracks which exact software release, container image tag, or patch level is being deployed and tested on the site. It ensures reproducibility, traceability, and version control across test cycles.

### System Type
- **What it is:** The deployment architecture model of the telecom network (e.g., Standalone (SA), Non-Standalone (NSA), ABS, Cloud-Native).
- **Why it is used:** Defines the target core network and RAN operating topology, determining which test suites (SAF vs FAF) and network interfaces (N2, N3, S1-U) are activated.

### Site Name
- **What it is:** The human-readable name or geographical label of the physical/virtual testing lab (e.g., Helsinki-Site-1, University-Connect-Lab).
- **Why it is used:** Uniquely identifies the test facility and maps configuration data to the specific hardware lab.

### AnyCloud Tenant Name & Namespaces
- **AnyCloud Tenant Name:** The multi-tenant organizational partition assigned in the cloud infrastructure.
- **AnyCloud Tenant CNF Namespace:** The Kubernetes namespace where cloud-native network functions (FAFCNF, AMF, UPF) are instantiated.
- **AnyCloud Tenant Admin Namespace:** The administrative namespace used for control, logging, and security services.
- **Why it is used:** Provides multi-tenant isolation, role-based access control (RBAC), and clean resource allocation in cloud environments.

## Platform Pre-Requisites (FAFCNF)

### CaaS Resources
- **What it is:** Container-as-a-Service compute and memory quotas allocated for testing workloads (vCPU, RAM, disk).
- **Why it is used:** Ensures the Kubernetes/CaaS cluster has enough capacity to schedule test automation pods without throttling.

### Kubeconfig
- **What it is:** Authentication file and cluster endpoint information for Kubernetes API access.
- **Why it is used:** Allows automated test agents (FAF) to interact directly with cluster pods, namespaces, and services.

### Ingress / CITM & Egress Networking
- **CITM (Cloud Ingress Traffic Management):** Manages inbound network traffic routing into the test pods.
- **Egress:** Configures outbound gateway policies and firewalls.
- **Why it is used:** Ensures secure, uninterrupted communication between test automation tools and core network functions.

## Network Services

### DNS & NTP
- **DNS (Primary / Secondary):** Domain name resolution servers.
- **NTP (Network Time Protocol):** Precision time synchronization servers.
- **Why it is used:** Telecom networks require sub-millisecond clock synchronization across nodes for protocol handoffs, call records, and security certificate validation.
