# RootTwin IIoT/OT Security Architecture

## Scope and implementation status

This README contains only the security architecture and safeguards being added to the project. This change is **documentation only**: it adds design requirements, example policies/configuration, schemas, and a pre-deployment gate. It does not implement or activate those controls in the application.

The checked-in demo stack is **not safe to connect to a real OT network or to use for customer telemetry**. `infra/mosquitto/mosquitto.conf` enables anonymous MQTT over unencrypted ports 1883 and 9001; `docker-compose.yml` publishes those ports and uses a development database password; `services/ingestor/ingestor.py` subscribes to `factory/#`; the current TimescaleDB schema has no tenant key; and `roottwin.command_api` publishes validated simulator commands without an authorization dependency. The README identifies the demo OPC UA server's security policy as `None`. Local login and OPC UA certificate helpers exist, but do not change these demo defaults into a production security boundary.

Everything below is a target-state reference, not a drop-in production configuration or a conformity claim. Replace placeholders, select and validate product-specific mechanisms, and obtain asset-owner, OT and safety approval before any connection. The default target profile is **read-only telemetry**; it has no permitted conduit for PLC writes or setpoint changes.

## Standards and security objectives

Use the standards as risk-based design inputs and verify the edition/status with the customer before procurement or assessment.

| Reference | Security application |
|---|---|
| IEC 62443-1-1, -2-1, -2-4, [3-2](https://webstore.iec.ch/en/publication/30727), [3-3](https://webstore.iec.ch/en/publication/7033), -4-1 and -4-2 | Use the series for IACS security-program, service-provider, risk-assessment, system, secure-development and component requirements. IEC 62443-3-2 calls for defining the system under consideration (SuC), partitioning it into zones/conduits, assessing risk, setting target security levels (SL-T), and documenting requirements. |
| [IEC PAS 62443-1-6:2025](https://webstore.iec.ch/en/publication/102885) | IIoT guidance: account for new communication paths and functions distributed across devices, zones and cloud services. Model virtual as well as physical functions, boundaries and conduits; one device or service may span multiple functions/zones. |
| IEC 62443 Security Levels | SL 1: casual or coincidental violations. SL 2: intentional violations using simple means, low resources, generic skills and low motivation. SL 3: sophisticated means, moderate resources, IACS-specific skills and moderate motivation. SL 4: sophisticated means, extended resources, IACS-specific skills and high motivation. Determine SL-T through the SuC risk assessment; do not self-assign RootTwin an SL or imply certification. |
| [NIST SP 800-82 Rev. 3](https://csrc.nist.gov/pubs/sp/800/82/r3/final) | OT threats and controls must account for safety, reliability, performance and availability. Apply defense in depth and segmentation. NIST announced an initial Rev. 4 public draft in September 2026; check for a later final edition when establishing a baseline. |
| [NISTIR 8259 Rev. 1](https://csrc.nist.gov/pubs/ir/8259/r1/final), [NISTIR 8259A](https://csrc.nist.gov/pubs/ir/8259/a/final), [NIST SP 800-213](https://csrc.nist.gov/pubs/sp/800/213/final), [SP 800-213A](https://csrc.nist.gov/pubs/sp/800/213/a/final) | Use 8259 Rev. 1 for IoT manufacturer cybersecurity activities; 8259A for device identification, configuration, data protection, logical access, software update and cybersecurity-state capabilities; and 800-213/213A to derive organization-specific device and manufacturer requirements for acquisition and deployment. Tailor these to OT safety and asset-owner needs. |

IEC zones group assets/functions with common security requirements; conduits define and protect communications between zones. Purdue levels are a segmentation reference, not a substitute for the site risk assessment or IEC zone/conduit model.

## Reference architecture and trust boundaries

```mermaid
flowchart LR
  subgraph OT["OT / Purdue Levels 0–3"]
    P["L0: process, sensors, actuators"]
    C["L1: PLCs, safety PLC / SIS"]
    S["L2: HMI, cell supervision"]
    E["L3: site operations / approved edge collector"]
    P --- C
    C --- S
    S --- E
  end
  subgraph IDMZ["Industrial DMZ / Level 3.5"]
    G["Passive tap or owner-approved read-only gateway"]
    B["Authenticated broker · schema gate · quarantine"]
    A["API / controlled outbound relay"]
    G -->|"outbound telemetry only"| B
    B --> A
  end
  subgraph APP["Digital-twin application zone"]
    I["Tenant-scoped ingestion"]
    D["Tenant-isolated encrypted storage"]
    AI["Analytics and advisory agents"]
    I --> D --> AI
  end
  subgraph CORP["Enterprise / Purdue Level 4"]
    ID["Enterprise IdP · MFA · JIT admin"]
    SIEM["Append-only audit / SIEM"]
  end
  subgraph CLOUD["External cloud / Purdue Level 5"]
    KMS["Customer-approved KMS or analytics endpoint"]
  end
  E -->|"approved one-way conduit; otherwise deny-by-default firewalls"| G
  A -->|"allow-listed outbound TLS only"| I
  ID -->|"identity and policy; no OT route"| APP
  APP --> SIEM
  APP -->|"explicit outbound allowlist only"| KMS
  AI -. "no direct actuation" .-> C
```

| Zone / boundary | Assets and permitted data | Required controls |
|---|---|---|
| Process/control, Purdue 0–2 | Sensors, actuators, PLCs, HMI and independent safety PLC/SIS | Machine control and safety remain local. No RootTwin route, write credential, scan, fuzz, or polling session into this zone. Use an owner-approved passive tap or explicitly approved read-only edge interface only. |
| Site operations/edge, Purdue 3 | Local historian/collector, asset registry and outbound telemetry buffer | Separate OT and enterprise credentials. Bind each device identity to one registered site/tenant and approved tag map. Bound local buffering; never replay an unbounded backlog. |
| Industrial DMZ, Purdue 3.5 | Broker, validation/quarantine, API relay, remote-access jump service if needed | Deny by default; no direct L3-to-L4 or internet-to-OT route. Prefer a unidirectional gateway for telemetry. Otherwise use separately managed stateful firewalls on both sides, allow-listed endpoints/protocols, broker termination and monitored conduits. No general-purpose bridge or dual-homed host. |
| Digital-twin/data zone | Ingestion, analytics, agent tools, databases and tenant data plane | Authenticated service identities; tenant-scoped authorization at every API, queue, query, export, backup and support path; encrypted transport/storage; per-tenant key separation. |
| Enterprise/cloud/external support | IdP, SIEM, KMS, approved SaaS and vendor support | Outbound-only, explicitly allow-listed integrations. MFA and time-limited, approved support access through a monitored bastion; no vendor account or agent gets a standing route to OT. |

### Data classification

Treat raw sensor values, events, tag names, timestamps, machine identifiers, shift patterns, alarm history and derived analytics as customer-confidential/restricted telemetry: these can reveal production rates, outages, recipes or customer operations. Keep credentials, private keys and signing keys in a secrets manager/HSM, never in telemetry, logs, source control or agent context. Use synthetic/public data for demos. De-identify and aggregate only under customer approval; enforce purpose limitation, retention and deletion rules in storage, replicas, exports and backups. Prevent inference from aggregate endpoints using customer-defined minimum cohort sizes, dimension controls and repeated-query budgets.

### Threats and primary defenses

| Threat / failure mode | Primary defenses |
|---|---|
| External user or tenant reads, alters or infers another customer's operations | Server-derived tenant scope; per-device/site ACLs; tenant checks on every data/support path; generic denials; approved aggregate outputs with cohort and query budgets |
| Stolen/forged device identity, replayed or altered telemetry | Unique mTLS identity; protected keys and revocation; signed payload; sequence/timestamp validation; duplicate detection and quarantine |
| Compromised broker, integration or service identity | Zone isolation; least-privilege ACLs; partitioned services; no universal wildcard; key rotation; immutable audit and incident revocation |
| Malicious or mistaken insider/vendor access | Customer-approved JIT access, MFA, short expiry, least privilege, separation of duties, monitored session and audit review |
| Prompt injection, malicious telemetry or erroneous model output | Treat external content as data, not policy; typed/allow-listed tools; server-side authorization and schema validation; no direct actuation |
| Misconfiguration or lateral movement from enterprise/cloud | Industrial DMZ; deny-by-default routes/firewalls; one-way flow where feasible; explicit egress allowlist; configuration review |
| Broker/API overload, lost telemetry or expired certificate | Bounded quotas/queues/backoff; stale/degraded state; deny expired identity; no plaintext fallback or machine-side action |
| Untrusted device or supply-chain change | Quarantine until owner-approved identity, provenance, firmware/support status and tag profile are verified; re-review after changes |

## Tenant isolation, groups and access controls

1. Assign an immutable tenant, site and device identity during owner-approved onboarding. Resolve tenant scope from the authenticated principal/certificate registry, **not** from a caller-supplied tenant header, topic text, payload field or agent argument. Reject identity/topic/payload mismatches.
2. Use separate broker identities and least-privilege ACLs for every device and service. Scope topics/queues to `tenant/{tenant}/site/{site}/device/{device}/{telemetry|status}`. Never grant a browser, customer user, vendor or general worker a `#`/`+` wildcard over multiple tenants. The ingestion service receives only assigned tenant/site partitions.
3. Enforce tenant scope in APIs, query layer, database row-level policy, exports, caches, search indexes, object storage, audit views and backups. Use composite keys/foreign keys beginning with `tenant_id`; verify service identities cannot bypass row policies. Encrypt storage and backups with envelope encryption and separate tenant data-encryption keys under a customer-approved KMS/HSM policy.
4. Authenticate people through enterprise OIDC/SAML and device/service workloads with mTLS identities. Use short-lived access tokens, revocation, key rotation, phishing-resistant MFA (for example WebAuthn), and step-up authentication for privileged actions. Do not use shared accounts or long-lived static user tokens.
5. Separate duties. The following vendor-neutral policy is an example to translate to the selected IdP/IAM and test at the actual authorization point:

```yaml
default: deny
identity:
  tenant_id: server_verified_claim_or_device_registry
  device_id: verified_certificate_identity
  token_max_lifetime_minutes: 15
  admin_session_max_minutes: 30
  admin_requires: [mfa, just_in_time_grant, ticket_or_change_id]
rules:
  - role: tenant_viewer
    allow: [telemetry.read, alarms.read]
    where: principal.tenant_id == resource.tenant_id
  - role: analyst
    allow: [approved_aggregate.read, advisory.read]
    where: principal.tenant_id == resource.tenant_id
  - role: site_operator
    allow: [onboarding.request, maintenance.proposal.create]
    where: principal.tenant_id == resource.tenant_id
  - role: security_auditor
    allow: [security_audit.read]
    where: principal.tenant_id == resource.tenant_id
  - role: platform_admin
    allow: [tenant_configuration.manage]
    where: mfa && just_in_time_grant && change_approval
    deny: [telemetry.bulk_export, machine.command.execute]
  - role: device_ingestor
    allow: [telemetry.publish]
    where: principal.device_id == resource.device_id &&
           principal.tenant_id == resource.tenant_id &&
           resource.device_state == "verified"
```

Platform support is a separately approved, time-bounded, ticketed role; it does not imply access to customer telemetry. Emergency access is customer-authorized, expires automatically, is independently reviewed and is logged. Separate both human approvers for any future write workflow from its proposer; neither an agent nor one human may satisfy both approvals.

## Authenticated conduits, broker and API profile

### Broker and mTLS

Use a supported Mosquitto authorization mechanism or equivalent broker authorization service to map each validated certificate identity to exact tenant/site/device topics. This example removes anonymous and plaintext access; generate ACL entries from the approved asset registry. Certificate common names/principal names are examples, not credentials.

```conf
# Production listener only. Do not expose 1883 or WebSockets 9001 to OT or the internet.
per_listener_settings true
listener 8883
protocol mqtt
cafile /run/secrets/device-client-ca-chain.pem
certfile /run/secrets/broker-server.crt
keyfile /run/secrets/broker-server.key
require_certificate true
use_identity_as_username true
allow_anonymous false
acl_file /mosquitto/config/acl
message_size_limit 16384
max_keepalive 60
```

```text
# Example ACL: CN "device-42" may publish its one registered telemetry topic.
# CN "ingest-site-7" may read only the approved site-7 tenant partition.
user device-42
topic write tenant/acme/site/site-7/device/device-42/telemetry

user ingest-site-7
topic read tenant/acme/site/site-7/device/+/telemetry
```

Do not grant device identities `read` on telemetry or `write` on command topics. Do not give the ingestor cross-customer access by default; deploy partitioned ingestors or a narrowly scoped, explicitly reviewed service identity. Use private CA issuance, unique device certificates, protected private keys, certificate lifecycle/rotation/revocation, server-name validation, and separate identities for test and production. TLS encrypts a conduit but does not replace topic authorization or payload validation. Disable/firewall demo listeners; port mapping alone is not a security boundary.

### API authorization

Require TLS and validated OIDC/JWTs: issuer, audience, signature, expiry, not-before, allowed algorithm and key rotation. Derive tenant scope from verified claims and enforce it again in the data-access layer. Reject missing/ambiguous tenant context. Rate-limit per principal and tenant, cap request/body/page sizes, constrain exports and return no cross-tenant existence signals.

The command API is disabled in the target state. If a separately risk-assessed command capability is ever proposed, expose a proposal workflow—not a generic publish endpoint—and require distinct approvers, recent MFA, an exact allow-listed target/parameter range, bounded expiry, idempotency/replay checks, operator-visible confirmation and an independent physical/PLC interlock. Default: `machine.command.execute = deny`.

## Telemetry validation, signatures and resource limits

Validate schema, identity binding, units, timestamp, signature, monotonic sequence and per-asset engineering ranges **before** storage, analytics or agent tool use. The allowed range belongs in a signed/approved asset profile; there is no universal safe range for machine telemetry.

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://schemas.example.invalid/roottwin/telemetry-v1.json",
  "type": "object",
  "additionalProperties": false,
  "required": ["schema_version", "device_id", "event_id", "observed_at",
               "sequence", "metric", "value", "unit", "quality"],
  "properties": {
    "schema_version": {"const": 1},
    "device_id": {"type": "string", "minLength": 1, "maxLength": 128},
    "event_id": {"type": "string", "format": "uuid"},
    "observed_at": {"type": "string", "format": "date-time"},
    "sequence": {"type": "integer", "minimum": 0},
    "metric": {"type": "string", "minLength": 1, "maxLength": 128},
    "value": {"type": "number"},
    "unit": {"type": "string", "minLength": 1, "maxLength": 32},
    "quality": {"enum": ["good", "uncertain", "bad"]}
  }
}
```

The broker/edge identity supplies tenant/site binding; a payload tenant field is never authoritative. Sign the canonical envelope (for example COSE_Sign1 or JWS with an approved algorithm and key ID), including device ID, sequence, timestamp and schema version. Verify signature and key status before accepting it. A signature provides origin/integrity, not confidentiality; retain TLS and encrypted storage. Persist sequence watermarks per device, detect duplicate/out-of-order/replayed events, and quarantine clock/sequence anomalies.

Do not poll field devices by default. Ingestion limits constrain broker/platform traffic only and must be set from the asset owner's documented rate budget; never discover a safe field rate by probing a live machine. Fail closed if a device profile has no approved rate.

```yaml
ingestion:
  active_ot_polling: false
  command_publish: false
  max_payload_bytes: 16384
  max_queued_messages: 10000
  per_device_rate_hz: REQUIRED_FROM_APPROVED_ASSET_PROFILE
  per_device_burst: REQUIRED_FROM_APPROVED_ASSET_PROFILE
  rate_exceeded: quarantine_and_alert
  queue_full: mark_degraded_and_alert
  retry: bounded_exponential_backoff_with_jitter
  tenant_topic_wildcards: deny
```

Set separate API, broker connection, message-size, queue-depth and export quotas per tenant/service. Alert before exhaustion; prevent retry storms and unbounded replay. Validate limits using a simulator or isolated test broker, never by load-generating traffic against an OT/field network.

## Device onboarding, AI guardrails and immutable audit

### Onboarding states

- `Unverified Proxy`: initial state; accept no telemetry into customer datasets and expose no tools/commands.
- `Attestation Pending`: identity, owner, provenance, firmware/support status, certificate chain and approved schema/profile under review.
- `Verified Read-only`: approved identity and tags; bounded telemetry only.
- `Quarantined`: revoked/expired identity, signature/schema/range/replay failure, tenant mismatch or anomalous behavior.
- `Decommissioned`: credentials revoked, routes/queues removed, retention actions completed.

A claimed serial number or successful network handshake alone is not attestation.

### Agent/tool controls

- Tool registry is allow-listed and deny-by-default. Give agents only tenant-scoped read/query and advisory tools; expose no raw MQTT publish, shell, PLC/OPC UA write, configuration, credential or safety-system tools.
- Validate tool name, typed arguments, tenant/resource binding, schema, bounds, authorization and current device state before invocation. Treat telemetry, prompts, manuals and model output as untrusted data; do not let them change policy or authorize a write.
- Anomaly detection may alert, rank, summarize and recommend inspection. It must not automatically stop/start a machine, change a setpoint, clear an alarm, update firmware, modify a PLC or disable an interlock. Human review is not a substitute for independent safety engineering.
- Keep immutable, access-controlled audit events for auth decisions, onboarding/attestation, policy changes, agent tool requests/results, approvals, exports, certificate lifecycle and quarantine transitions. Redact secrets and avoid copying raw telemetry or personal data into audit logs. Stream to append-only/WORM storage; monitor integrity, access and retention.

### Audit event format

Illustrative one-record-per-line JSON; store in a tamper-evident, append-only sink:

```json
{
  "event_id": "uuid",
  "occurred_at": "2026-12-31T12:00:00Z",
  "actor": {"type": "user|device|service|agent", "id": "principal-id"},
  "tenant_id": "server-resolved-tenant",
  "action": "telemetry.ingest|access.denied|agent.tool.request|device.quarantined",
  "resource": {"type": "device|topic|dataset|tool", "id": "resource-id"},
  "decision": "allow|deny|quarantine",
  "reason_code": "policy-or-validation-code",
  "request_id": "correlation-id",
  "policy_version": "sha256:...",
  "approval_ids": [],
  "previous_record_hash": "sha256:...",
  "record_hash": "sha256:..."
}
```

## Safe-mode behavior and machine protection

- On telemetry loss, broker/API/AI outage or stale data, mark the twin `degraded/stale`, preserve the last value with its age, and suppress claims that the machine is healthy. Alert a human and use bounded local buffering. Never fall back to anonymous MQTT, plaintext, a shared credential or direct device polling.
- On expired, revoked, untrusted or mismatched certificates, deny the session and quarantine the identity. Never bypass validation or silently renew against an unapproved CA. Recovery requires verified re-enrollment and an audit record.
- RootTwin has no authority over an E-stop, safety PLC/SIS, guard, interlock or machine protection. Those remain local, independent and authoritative. A platform outage or AI anomaly must not change their state. The OT owner defines recovery and manual operating procedures.
- A future write feature requires a separate hazard/risk assessment, explicit customer opt-in, independent safety review, offline/simulator testing, dual human control, dead-man/expiry behavior, rollback plan and a physically enforceable disable path. It must remain absent/disabled until approvals pass; software gates never replace machine safety-rated controls.

## Non-destructive pre-deployment safety gate

Run negative and load checks against synthetic identities, test tenants, a simulator or isolated staging broker. **No active port scan, fuzzing, protocol probing, high-rate polling or destructive test is permitted on an OT/field network.** Any unresolved check blocks connection.

| Gate / test | Safe method | Pass evidence |
|---|---|---|
| Asset-owner authorization and hazard review | Signed scope, owners, approved tags, data purpose/retention, risk assessment and change window; review zone/conduit and SL-T decisions | Named OT and safety owners approve; scope excludes unapproved write paths |
| Topology and egress | Offline firewall/route/ACL review plus configuration inspection; verify no path from enterprise/cloud/vendor to L0–L2 | Only documented, outbound, allow-listed telemetry conduit; no direct route or unapproved listener |
| Identity and mTLS denials | Isolated broker; present valid test cert, unknown CA, expired/revoked cert, wrong identity and tenant-mismatched identity | Only correctly mapped test identity is accepted; denied cases create redacted audit events and no data access |
| Cross-tenant isolation | Seed two synthetic tenants and attempt reads, writes, search, cache, export, backup restore and topic subscription across boundaries | Every cross-tenant operation is denied; no rows, topic data or existence details leak |
| Schema/signature/replay | Submit bounded synthetic valid, malformed, extra-field, wrong-unit, out-of-profile-range, invalid-signature, duplicate-sequence and stale-event fixtures | Invalid inputs are rejected/quarantined, not stored or sent to agents; alert and audit refer to reason code |
| Rate/resource handling | Generate bounded traffic to an isolated test broker; test quotas, queue saturation and outage recovery | Quotas hold, queues stay bounded, backoff avoids retry storm, data is marked degraded on drops |
| Certificate expiry and offline behavior | In simulator, expire/revoke certs and disconnect broker/API/analytics | Ingestion stops safely; twin marks data stale; no plaintext fallback or machine-side action |
| Agent boundary | Synthetic tool-call tests for unknown tool, wrong tenant, unverified device, malformed arguments and attempted write | Denied before tool invocation; no direct control tool exists; anomaly path only alerts/recommends |
| Audit, recovery and key lifecycle | Verify append-only integrity, access restrictions, key rotation/revocation, backup restore and deletion workflow | Integrity failures alert; keys are not in logs/repos; restore preserves tenant isolation and retention policy |
| Final commissioning | Review exact deployed image/config, open listeners, secrets, routes, broker ACL and customer approvals; repeat after changes | Independent security review and OT owner sign-off recorded; production profile has no demo defaults |

Record evidence, versions, deviations, approvers and rollback owner. Re-run affected gates after firmware, network, schema, identity, broker, agent-tool or policy changes. This plan is not an instruction to scan a production plant.

## Enterprise buyer / judge Q&A

| Question | Answer |
|---|---|
| Is RootTwin IEC 62443 certified or already at SL 2/3? | No certification or achieved security level is claimed. SL-T must come from the customer's SuC and zone/conduit risk assessment; deployed controls require independent verification. |
| Does it write to a PLC or change setpoints? | The target architecture is read-only and has no OT command conduit. The checked-in demo includes simulator command paths and a demo OPC UA configuration; it is not approved for real machines. |
| Can another customer, vendor or non-privileged user see our telemetry? | The target design uses verified tenant identity, per-device/site topic ACLs, tenant enforcement at every data path, encryption and audited privileged access. These controls are not yet implemented end-to-end in the checked-in demo stack, so do not put real customer telemetry in that stack. |
| What happens when telemetry, certificates or AI are unavailable? | Data is marked stale/degraded; invalid identities are denied/quarantined; no insecure fallback or automatic actuation occurs. The local PLC/SIS and physical E-stop remain authoritative. |
| Can an agent execute a recommendation? | No. Agents are advisory: they analyze approved, tenant-scoped data and raise alerts/recommendations. Any future command path requires separate customer opt-in, risk review and dual human approval, and remains subordinate to machine safety controls. |
| What crosses our plant boundary? | Only asset-owner-approved, rate-bounded telemetry and minimum required metadata through the approved conduit. No direct internet connection or general-purpose cloud route to control networks is part of this design. |
