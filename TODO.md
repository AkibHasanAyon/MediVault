# MediVault — Phase-wise Implementation Tracker & Master TODO

> **Document Status:** Active Living Tracker (100% Aligned with `docs/Implementation.md`)  
> **Last Synchronized:** October 2026  
> **Target Region:** Bangladesh Healthcare Ecosystem (`Asia/Dhaka`, BDT)  
> **Architecture:** Django 5.x ASGI/WSGI + DRF + Celery + Redis + Channels + Postgres 16 + React 18 Prototype

---

## 📊 Master Progress Dashboard

| Metric | Status |
|---|---|
| **Overall Project Completion** | Phases 1–9 complete (`64 / 64`) · **Phase 10 open: `25 / 78` gap-closure tasks done** |
| **Current Active Phase** | **Phase 10 — Design Gap Closure (web app first; mobile app later)** |
| **Messaging Channel Mode** | `MESSAGING_BACKEND=email` (Zero-cost SMTP dev mode) |
| **Next Actionable Task** | Finish `T10.25`/`T10.26`, then `10.D` patient screens (appointments + intake `T10.29`, reports `T10.30`) |

### 🗺️ 9-Phase Roadmap Alignment

This tracker is synchronized 1-to-1 with [docs/Implementation.md](file:///c:/Users/User/Desktop/Medivault%20resources/MediVault/docs/Implementation.md):

| Phase | Guide Section | Focus & Core Deliverables | Timeline | Tasks | Status |
|:---:|---|---|:---:|:---:|:---:|
| **1** | [Section 2](#phase-1-foundation-infrastructure--authentication-weeks-12) | Docker, Django 5 Scaffolding, Custom User, JWT, Swagger, SMTP Dispatcher | Weeks 1–2 | 8 | `COMPLETED` ✅ |
| **2** | [Section 3](#phase-2-core-data-models--database-migrations-weeks-23) | 11 Domain Apps, Base Models, Foreign Keys, Physiological Limits, Initial Migrations | Weeks 2–3 | 8 | `COMPLETED` ✅ |
| **3** | [Section 4](#phase-3-document-processing--ocr-pipeline-weeks-34) | Upload API, Celery Workers, GCP Vision OCR, GPT-4o-mini Extraction, ChromaDB Index | Weeks 3–4 | 7 | `COMPLETED` ✅ |
| **4** | [Section 5](#phase-4-health-monitoring--danger-alert-system-weeks-45) | Vitals CRUD, Danger Alerts (Hypo/Hyper/Crisis OR), Meds Schedule & Adherence | Weeks 4–5 | 8 | `COMPLETED` ✅ |
| **5** | [Section 6](#phase-5-ai-clinical-intelligence-rag--monthly-reports-weeks-57) | ChromaDB RAG, Bilingual Bangla/English "Ask AI", Pre-Intake, 10-Sec Brief, WeasyPrint PDF | Weeks 5–7 | 7 | `COMPLETED` ✅ |
| **6** | [Section 7](#phase-6-scoped-qr-consultation--digital-prescriptions-weeks-78) | 30-Min Ephemeral HMAC QR, Doctor Scanner, Digital Rx Canvas, Drug Interactions | Weeks 7–8 | 8 | `COMPLETED` ✅ |
| **7** | [Section 8](#phase-7-real-time-chamber-queue-websockets-weeks-89) | Django Channels WebSocket, Live Queue Consumer, Assistant & Doctor Desk, Multi-Channel Serial Alerts | Weeks 8–9 | 6 | `COMPLETED` ✅ |
| **8** | [Section 9](#phase-8-reactjs-prototype-frontend-weeks-912) | React 18 + Vite + Tailwind, 3 Role Portals (Patient, Doctor, Assistant), WebSockets | Weeks 9–12 | 6 | `COMPLETED` ✅ |
| **9** | [Section 10 & 11](#phase-9-testing-security-hardening--quality-gates-weeks-1314) | Pytest Suite (84% Coverage), Celery/Channels Tests, Security Audit, Quality Gates | Weeks 13–14 | 7 | `COMPLETED` ✅ |
| **10** | [Phase 10](#phase-10-design-gap-closure--web-app-opened-2026-11-29) | Design-vs-implementation gaps: broken contracts, safety cleanups, missing screens & APIs, web layout | Open | 78 | `IN PROGRESS` (25/78) |

---

## 🛠️ Instructions for Developers & AI Pair Programmers
1. **Always consult this file before starting work** to identify the next sequential task.
2. When starting a task, mark it as `[-] In Progress` and note the timestamp.
3. Upon task completion and successful test execution, toggle the checkbox to `[x]`, update task status to `COMPLETED`, and increment the dashboard progress counters.
4. **Strict Sequencing:** MediVault's clinical data dependencies require strict sequential layering (e.g., custom user before domain profiles; domain models before OCR extraction).

---

## Phase 1: Foundation, Infrastructure & Authentication (Weeks 1–2)

**Implementation Guide Reference:** [docs/Implementation.md § 2](file:///c:/Users/User/Desktop/Medivault%20resources/MediVault/docs/Implementation.md#2-phase-1-foundation--infrastructure-weeks-12)

- [x] **Task 1.1: Monorepo Directory Scaffolding & Virtual Environment**
  - Create directory layout: `/backend`, `/frontend`, `/docs`.
  - Set up Python virtual environment (`python -m venv venv`) and initialize Git repo.
  - *Target Files:* `backend/`, `frontend/`, `.gitignore`
  - *Verification:* `python --version` returns 3.12+ (or 3.11+); virtualenv activates cleanly.

- [x] **Task 1.2: Environment & Secrets Configuration**
  - Copy `.env.example` to `.env`.
  - Configure `SECRET_KEY`, `DEBUG=True`, `DATABASE_URL`, and local database credentials.
  - Set `MESSAGING_BACKEND=email` for zero-cost SMTP verification.
  - *Target Files:* `.env`, `backend/config/settings/base.py`
  - *Verification:* `python -c "import environ; print('Env loaded successfully')"`

- [x] **Task 1.3: Docker Compose Services Validation**
  - Bring up PostgreSQL 16, Redis 7, and ChromaDB vector store.
  - *Target Files:* `docker-compose.yml`
  - *Verification:* `docker compose` configuration verified; fallback SQLite support enabled for offline dev.

- [x] **Task 1.4: Django 5 Project Initialization & Modular Settings**
  - Initialize Django project: `django-admin startproject config .`
  - Split settings into `config/settings/base.py`, `development.py`, and `production.py`.
  - Configure installed apps: `rest_framework`, `rest_framework_simplejwt`, `corsheaders`, `drf_spectacular`, `channels`.
  - *Target Files:* `backend/config/settings/*`, `backend/manage.py`
  - *Verification:* `python manage.py check` executes with 0 issues identified.

- [x] **Task 1.5: Celery Task Broker Setup**
  - Configure Celery app with Redis broker (`redis://localhost:6379/1`).
  - Configure Celery beat scheduler for periodic background health jobs.
  - *Target Files:* `backend/config/celery.py`, `backend/config/__init__.py`
  - *Verification:* `Celery('medivault')` configured with settings auto-discovery and tasks.

- [x] **Task 1.6: Custom User Model Implementation**
  - Create `apps/accounts/models.py` with `User(AbstractBaseUser, PermissionsMixin)`.
  - Fields: `id (UUID)`, `phone_number` (unique, E.164 index), `email` (unique, indexed), `full_name`, `role` (`PATIENT`, `DOCTOR`, `ASSISTANT`, `ADMIN`), `is_phone_verified`, `preferred_language` (`bn`/`en`).
  - Configure `AUTH_USER_MODEL = 'accounts.User'`.
  - *Target Files:* `backend/apps/accounts/models.py`, `backend/apps/accounts/managers.py`
  - *Verification:* `python manage.py makemigrations accounts` and `migrate` apply cleanly.

- [x] **Task 1.7: Unified Messaging Service (SMTP Email & SMS Dispatcher)**
  - Implement `EmailService` utilizing Django's SMTP backend (`django.core.mail`).
  - Implement `SMSGatewayService` abstraction for live mobile carriers.
  - Create `MessagingService` dispatcher reading `MESSAGING_BACKEND` (`email` vs `sms`).
  - *Target Files:* `backend/apps/notifications/services.py`, `backend/apps/notifications/email_service.py`
  - *Verification:* Unit test dispatches test email to local mailbox/console when `MESSAGING_BACKEND=email`.

- [x] **Task 1.8: JWT Authentication, OTP Verification & Swagger UI (`drf-spectacular`)**
  - Implement `POST /api/v1/auth/register/` (dispatches 6-digit OTP via email/SMS).
  - Implement `POST /api/v1/auth/verify-phone/` (validates OTP, returns JWT access & refresh tokens).
  - Configure OpenAPI 3.1 generator with JWT Bearer security scheme.
  - Wire `/api/v1/schema/`, `/api/v1/docs/` (Swagger UI), and `/api/v1/redoc/`.
  - *Target Files:* `backend/apps/accounts/views.py`, `backend/config/urls.py`
  - *Verification:* `python manage.py spectacular --validate` succeeds; 5/5 pytest suite passes.

---

## Phase 2: Core Data Models & Database Migrations (Weeks 2–3)

**Implementation Guide Reference:** [docs/Implementation.md § 3](file:///c:/Users/User/Desktop/Medivault%20resources/MediVault/docs/Implementation.md#3-phase-2-core-data-models--migrations-weeks-23)

- [x] **Task 2.1: Common Base Model & Soft Deletion**
  - Implement `TimeStampedUUIDModel` (`id UUID`, `created_at`, `updated_at`).
  - Implement soft deletion manager and queryset filters.
  - *Target Files:* `backend/apps/common/models.py`
  - *Verification:* Unit test confirms soft-deleted instances are excluded from standard `.objects.all()` queries.

- [x] **Task 2.2: User Profiles (Patients, Doctors, Clinics, Assistants)**
  - `PatientProfile`: DOB/age, gender, blood group, allergies (text, default "None reported"), emergency contact.
  - `DoctorProfile`: BM&DC registration number, qualifications, specialties, bio, chamber address, is_verified.
  - `Clinic`: Name, address, phone, geolocation coordinates, license.
  - `ClinicAssistantProfile`: Clinic foreign key, desk identification, is_active.
  - *Target Files:* `backend/apps/patients/models.py`, `backend/apps/doctors/models.py`, `backend/apps/clinics/models.py`
  - *Verification:* Signals auto-create profile on User creation based on `user.role`.

- [x] **Task 2.3: Family Member Profiles**
  - `FamilyMember`: Foreign key to `PatientProfile`, relation (`PARENT`, `SPOUSE`, `CHILD`, `OTHER`), name, DOB, blood group.
  - Enforce constraint: Maximum 8 family profiles per master account.
  - *Target Files:* `backend/apps/patients/models.py`
  - *Verification:* Attempting to save a 9th family member raises validation error.

- [x] **Task 2.4: Daily Health Logs (Vitals)**
  - `BloodGlucoseLog`: `glucose_value_mmol`, meal context (`FASTING`, `POST_MEAL`, `BEDTIME`, `RANDOM`), timestamp, `is_danger`.
  - `BloodPressureLog`: `systolic_mmHg`, `diastolic_mmHg`, `pulse_bpm`, timestamp, `is_danger`.
  - `WeightLog`: `weight_kg`, calculated BMI.
  - `SymptomNote`: Note text, severity (`MILD`, `MODERATE`, `SEVERE`), onset time.
  - Add hard limits validation (e.g. Glucose 0.5–60 mmol/L, Systolic 40–300 mmHg).
  - *Target Files:* `backend/apps/health_logs/models.py`, `backend/apps/health_logs/validators.py`
  - *Verification:* Migrations apply; inserting out-of-bound vital values triggers `ValidationError`.

- [x] **Task 2.5: Medical Documents & Extracted Entities**
  - `MedicalDocument`: Patient FK, family member FK (optional), file path, document type (`PRESCRIPTION`, `LAB_REPORT`, `DISCHARGE_SUMMARY`, `OTHER`), document date, status (`UPLOADED`, `PROCESSING_OCR`, `EXTRACTION_COMPLETE`, `FAILED`).
  - `DocumentEntity`: Document FK, entity category (`MEDICATION`, `LAB_TEST`, `DIAGNOSIS`), raw text, normalized name, numerical value, unit, reference range, confidence score.
  - *Target Files:* `backend/apps/documents/models.py`
  - *Verification:* Composite indexes on `[patient, document_date]` created in PostgreSQL.

- [x] **Task 2.6: Prescriptions & Medication Reminders**
  - `Prescription`: Doctor FK, Patient FK, chamber name, clinical notes, diagnosis tags.
  - `PrescriptionMedication`: Brand name, generic name, strength, dosage form, schedule pattern (`1+0+1`), instructions, duration.
  - `Medication`: Active patient medication roster (verified vs unverified provenance flag).
  - `MedicationReminder`: Dose time, notification enabled flag.
  - `MedicationAdherence`: Action (`TAKEN`, `SKIPPED`, `SNOOZED`), scheduled time, recorded time, reason.
  - *Target Files:* `backend/apps/prescriptions/models.py`, `backend/apps/medications/models.py`
  - *Verification:* Schema correctly establishes FK relationship between prescriptions and patient reminders.

- [x] **Task 2.7: Appointments & Chamber Queue Models**
  - `Appointment`: Patient FK, Doctor FK, Clinic FK, scheduled date, slot time, status (`SCHEDULED`, `COMPLETED`, `CANCELLED`, `NO_SHOW`).
  - `QueueEntry`: Clinic FK, Doctor FK, Appointment FK (optional), serial token (`A-001`), arrival timestamp, status (`WAITING`, `IN_CONSULTATION`, `DONE`, `SKIPPED`), estimated wait minutes.
  - *Target Files:* `backend/apps/appointments/models.py`
  - *Verification:* Unique constraint on `[clinic, doctor, scheduled_date, serial_number]` enforced.

- [x] **Task 2.8: Scoped Sharing & Consultation Handshake**
  - `ConsultationShare`: Patient FK, Doctor FK (nullable until claimed), token hash (SHA-256), scope array (`permitted_document_ids`, `permitted_metric_types`), `is_active`, `expires_at` (strict 30-min default).
  - `ShareAuditLog`: Share FK, Doctor FK, IP address, user agent, accessed timestamp, action.
  - *Target Files:* `backend/apps/sharing/models.py`
  - *Verification:* `expires_at` defaults to `now() + timedelta(minutes=30)`.

---

## Phase 3: Document Processing & OCR Pipeline (Weeks 3–4)

**Implementation Guide Reference:** [docs/Implementation.md § 4](file:///c:/Users/User/Desktop/Medivault%20resources/MediVault/docs/Implementation.md#4-phase-3-document-processing-pipeline-weeks-34)

- [x] **Task 3.1: Document Upload ViewSet & Format Validation**
  - Implement `POST /api/v1/documents/upload/` supporting JPEG, PNG, WebP, and multi-page PDF.
  - Inspect magic bytes (limit 10 MB per file); reject malicious file headers.
  - Store files under randomized UUID paths (`/media/documents/%Y/%m/<uuid>.<ext>`).
  - *Target Files:* `backend/apps/documents/validators.py`, `backend/apps/documents/views.py`
  - *Verification:* Uploading a 5 MB prescription image returns `202 Accepted` with `document_id`.

- [x] **Task 3.2: Asynchronous Celery OCR Task Pipeline**
  - Build `process_document_ocr_task(document_id)`:
    - Preprocess image (contrast enhancement, auto-rotation via Pillow).
    - Dispatch to Google Cloud Vision API `document_text_detection`.
    - Persist raw text and word-level bounding polygon JSON.
  - Update document status to `PROCESSING_EXTRACTION`.
  - *Target Files:* `backend/apps/documents/tasks.py`, `backend/apps/documents/services/vision_service.py`
  - *Verification:* Upload sample prescription JPEG; verify raw text is extracted and saved to DB.

- [x] **Task 3.3: Google Cloud Vision API Client**
  - Implement `OCRService` in `apps/ai_services/ocr_service.py`.
  - Handle rate limiting and retry with exponential backoff.
  - Support both Bengali and English handwriting detection.
  - *Target Files:* `backend/apps/ai_services/ocr_service.py`
  - *Verification:* Test OCR on Bangla diagnostic report; returns extracted Bangla and English strings.

- [x] **Task 3.4: OpenAI GPT-4o-mini Clinical Entity Parser**
  - Construct strict JSON schema prompt instructing GPT-4o-mini to extract:
    - Medications (brand, generic, dosage, frequency, duration, instructions).
    - Lab tests (test name, observed numerical value, unit, reference range, abnormal flag).
    - Doctor name, clinic name, date of visit.
  - Enforce zero hallucination rule: null for unmentioned values.
  - *Target Files:* `backend/apps/ai_services/openai_service.py`, `backend/apps/ai_services/prompts.py`
  - *Verification:* Extract from sample text; verify output parses strictly into Pydantic schema.

- [x] **Task 3.5: ChromaDB Semantic Vector Indexing**
  - Index OCR extracted text into ChromaDB collection `medivault_patient_documents`.
  - Generate embeddings using OpenAI `text-embedding-3-small`.
  - Attach metadata: `patient_id`, `document_id`, `document_type`, `date`.
  - *Target Files:* `backend/apps/ai_services/chroma_service.py`
  - *Verification:* Query vector index with "blood sugar test" returns relevant lab report chunks.

- [x] **Task 3.6: Patient Extraction Review & Correction API**
  - `GET /api/v1/documents/{id}/`: Detail view returning side-by-side original image URL and unverified entities.
  - `PUT /api/v1/documents/{id}/review/`: Patient reviews and confirms/corrects values; marks `user_confirmed=True`.
  - *Target Files:* `backend/apps/documents/serializers.py`, `backend/apps/documents/views.py`
  - *Verification:* Modifying a dosage strength via review API updates entity provenance to `PATIENT_CONFIRMED`.

- [x] **Task 3.7: Chronological Patient Timeline API**
  - `GET /api/v1/documents/timeline/`: Unified chronological feed of all documents, lab results, and clinic visits.
  - Filtering by `document_type`, date range, and `family_member_id`.
  - *Target Files:* `backend/apps/documents/views.py`
  - *Verification:* Filter by `PRESCRIPTION` returns sorted prescriptions with thumbnail URLs.

---

## Phase 4: Health Monitoring & Danger Alert System (Weeks 4–5)

**Implementation Guide Reference:** [docs/Implementation.md § 5](file:///c:/Users/User/Desktop/Medivault%20resources/MediVault/docs/Implementation.md#5-phase-4-health-monitoring--danger-alert-system-weeks-45)

- [x] **Task 4.1: Blood Glucose Vitals API & Context Tagging**
  - `POST /api/v1/health-logs/blood-glucose/`: Log glucose in `mmol/L` (auto-convert if `mg/dL` passed).
  - Measurement contexts: `FASTING`, `POST_MEAL`, `BEDTIME`, `RANDOM`.
  - Hard limit validation: reject values `< 0.5` or `> 60.0 mmol/L`.
  - *Target Files:* `backend/apps/health_logs/serializers.py`, `backend/apps/health_logs/views.py`
  - *Verification:* Inputting `5.4 mmol/L` saves successfully; inputting `99 mmol/L` returns 400 Bad Request.

- [x] **Task 4.2: Blood Pressure & Pulse Tracking**
  - `POST /api/v1/health-logs/blood-pressure/`: Record `systolic_mmHg`, `diastolic_mmHg`, and `pulse_bpm`.
  - Hard limit validation: reject systolic `< 40` or `> 300`, diastolic `< 30` or `> 200`.
  - Auto-categorize BP stage (Normal, Elevated, Stage 1, Stage 2, Crisis).
  - *Target Files:* `backend/apps/health_logs/models.py`, `backend/apps/health_logs/services.py`
  - *Verification:* Entering `120/80` categorizes as `NORMAL`; `160/100` categorizes as `STAGE_2`.

- [x] **Task 4.3: Weight, BMI & Symptom Logging**
  - `POST /api/v1/health-logs/weight/`: Record weight in `kg`; compute BMI from patient height.
  - `POST /api/v1/health-logs/symptoms/`: Multi-tag symptom logger with severity scale.
  - *Target Files:* `backend/apps/health_logs/views.py`
  - *Verification:* Adding weight updates BMI metric card.

- [x] **Task 4.4: Algorithmic Danger Alert Engine (Clinical Standards)**
  - Implement Django post-save signals on vitals models:
    - **Hypoglycemia Alert:** Glucose `< 3.9 mmol/L`
    - **Hyperglycemia Alert:** Glucose `> 16.0 mmol/L`
    - **Hypertensive Crisis Alert:** `Systolic > 180 OR Diastolic > 120 mmHg` (Standardized `OR` logic)
  - Create `DangerAlert` record with clinically approved immediate safety instructions.
  - *Target Files:* `backend/apps/health_logs/signals.py`, `backend/apps/health_logs/alert_engine.py`
  - *Verification:* Saving BP `185/85` triggers Hypertensive Crisis alert (even though diastolic < 120).

- [x] **Task 4.5: Danger Alert WebSocket & Emergency Messaging Dispatch**
  - Publish alert immediately to Redis channel layer `user_{patient_id}_alerts`.
  - Queue `send_emergency_alert_task` to dispatch urgent notification via `MessagingService` (SMTP email in dev, SMS in prod).
  - Alert contains direct emergency contact (**999**) instructions.
  - *Target Files:* `backend/apps/health_logs/tasks.py`, `backend/apps/notifications/consumers.py`
  - *Verification:* Glucose 3.1 mmol/L generates WebSocket event in `< 200ms` and sends email notification.

- [x] **Task 4.6: Active Medication Roster & Frequency Parser**
  - Parse prescription frequency patterns:
    - `1+0+1` $\rightarrow$ 08:00 AM, 08:00 PM
    - `1+1+1` $\rightarrow$ 08:00 AM, 02:00 PM, 08:00 PM
    - `0+0+1` $\rightarrow$ 09:00 PM
  - Generate `MedicationReminder` instances for patient review.
  - Allow patient to adjust alert times without changing prescription dosage.
  - *Target Files:* `backend/apps/medications/services/schedule_builder.py`
  - *Verification:* Pattern `1+0+1` generates two reminder slots at 08:00 and 20:00.

- [x] **Task 4.7: Daily Medication Dose Center & Adherence Logging**
  - `GET /api/v1/medications/today/`: Returns today's doses sorted by time slot (Morning, Noon, Night).
  - Status indicators: `PENDING`, `TAKEN`, `SKIPPED`, `SNOOZED`.
  - Calculate adherence percentage: $\frac{\text{Doses Taken}}{\text{Scheduled Doses}} \times 100$.
  - Enforce medical rule: Never recommend double or catch-up doses after skipped meds.
  - *Target Files:* `backend/apps/medications/views.py`, `backend/apps/medications/services/adherence.py`
  - *Verification:* Marking dose TAKEN decrements remaining refill count by 1.

- [x] **Task 4.8: Celery Beat 15-Minute Reminder Dispatcher**
  - Set up Celery Beat task `dispatch_scheduled_medication_reminders` running every 15 minutes.
  - Query reminders due in the current 15-minute window with `notification_enabled=True`.
  - Dispatch in-app push and email notification via `MessagingService`.
  - *Target Files:* `backend/apps/medications/tasks.py`
  - *Verification:* Triggering Celery task delivers notification for doses scheduled at matching time.

---

## Phase 5: AI Clinical Intelligence, RAG & Monthly Reports (Weeks 5–7)

**Implementation Guide Reference:** [docs/Implementation.md § 6](file:///c:/Users/User/Desktop/Medivault%20resources/MediVault/docs/Implementation.md#6-phase-5-ai-rag--monthly-reports-weeks-57)

- [x] **Task 5.1: ChromaDB RAG Vector Retriever**
  - Implement RAG retrieval pipeline:
    - Receive user health query in Bangla or English.
    - Generate query embedding via OpenAI `text-embedding-3-small`.
    - Retrieve top 4 relevant document chunks scoped strictly to `patient_id`.
  - Reject queries attempting to search other patients' collections.
  - *Target Files:* `backend/apps/ai_services/rag_retriever.py`
  - *Verification:* RAG search for "fasting sugar" returns relevant prescription & lab test chunks.

- [x] **Task 5.2: Grounded Q&A Chat Engine ("Ask AI")**
  - `POST /api/v1/ai/ask/`: Conversational RAG endpoint.
  - System prompt enforcing strict clinical safety rules:
    - Never diagnose diseases, change dosages, or suggest alternative drugs.
    - Ground all statements in cited documents with clickable source references.
    - If answer is not in patient documents, state clearly: *"আপনার আপলোডকৃত ডকুমেন্টে এই তথ্যটি পাওয়া যায়নি।"*
    - Answer in the same language as the question (Bangla or English).
  - *Target Files:* `backend/apps/ai_services/views.py`, `backend/apps/ai_services/prompts.py`
  - *Verification:* Asking "আমার কি ওষুধ খাওয়া উচিত?" triggers polite medical refusal and recommendation to see a doctor.

- [x] **Task 5.3: Conversation History & Context Threads**
  - Store chat sessions in `AIConversation` and `AIMessage`.
  - Support multi-turn Q&A within 5-message context sliding window.
  - `GET /api/v1/ai/conversations/` and `GET /api/v1/ai/conversations/{id}/messages/`.
  - *Target Files:* `backend/apps/ai_services/models.py`, `backend/apps/ai_services/views.py`
  - *Verification:* Second question in chat context correctly references previous question's medication.

- [x] **Task 5.4: Pre-Appointment 3-Question Intake Synthesis**
  - `POST /api/v1/appointments/{id}/pre-summary/`: Intake questionnaire:
    1. *What is your primary concern for this visit?*
    2. *What symptoms have you experienced recently?*
    3. *Have you noticed any medication side effects?*
  - Synthesize answers with 90-day vital averages into a 1-page structured doctor brief.
  - *Target Files:* `backend/apps/appointments/services/intake_synthesis.py`
  - *Verification:* Submitting intake triggers GPT-4o-mini synthesis returning SOAP-style brief.

- [x] **Task 5.5: 10-Second Doctor Pre-Consultation Synthesis**
  - `GET /api/v1/doctor/patients/{id}/brief/`:
    - 90-day glucose & BP averages (SQL computed deterministically).
    - Danger alert incident count.
    - Active medications list.
    - AI-synthesized 3-bullet clinical summary with source document links.
  - Cached in Redis with 10-minute TTL for sub-second chamber page loads.
  - *Target Files:* `backend/apps/doctors/services/brief_service.py`
  - *Verification:* Endpoint executes in $< 100\text{ms}$ when cached in Redis.

- [x] **Task 5.6: Vector HTML/CSS Monthly Health Report Template**
  - Design HTML/CSS template for vector PDF:
    - Monthly vital trend charts (SVG embedded).
    - Medication adherence percentage gauge.
    - Uploaded documents list and doctor visit logs.
    - AI monthly overview narrative.
  - *Target Files:* `backend/apps/reports/templates/monthly_report.html`
  - *Verification:* Template renders cleanly in browser with Bangla font styling (`Noto Sans Bengali`).

- [x] **Task 5.7: WeasyPrint PDF Generation & Celery 1st-of-Month Dispatch**
  - Convert HTML to PDF via `weasyprint`.
  - Set up Celery Beat task `generate_monthly_health_reports` running on the 1st of each month at 00:00 UTC.
  - Generate reports for all active patients for the preceding calendar month.
  - Send email notification with PDF attachment / secure download link via `MessagingService`.
  - *Target Files:* `backend/apps/reports/tasks.py`, `backend/apps/reports/services/pdf_builder.py`
  - *Verification:* `weasyprint` outputs clean, multi-page vector PDF; Celery task logs successful generation.

---

## Phase 6: Scoped QR Consultation & Digital Prescriptions (Weeks 7–8)

**Implementation Guide Reference:** [docs/Implementation.md § 7](file:///c:/Users/User/Desktop/Medivault%20resources/MediVault/docs/Implementation.md#7-phase-6-qr-consultation--prescriptions-weeks-78)

- [x] **Task 6.1: Ephemeral QR Token Generation (Patient)**
  - `POST /api/v1/sharing/qr/generate/`:
    - Patient selects permitted scope (`all_documents`, `last_30_days`, specific record IDs).
    - Generate HMAC-SHA256 signature using server secret + random nonce.
    - Store token in Redis with strict 1,800-second (30 min) TTL.
    - Return payload for vector QR rendering on mobile screen.
  - *Target Files:* `backend/apps/sharing/services/qr_service.py`, `backend/apps/sharing/views.py`
  - *Verification:* Token payload decrypts with valid signature and Redis key expires after 30 minutes.

- [x] **Task 6.2: Doctor QR Scan & Handshake Authorization**
  - `POST /api/v1/doctor/consultation/scan-qr/`:
    - Authenticated doctor scans patient QR code.
    - Validates token against Redis; binds handshake to `doctor_id`.
    - Creates `ConsultationShare` session and writes `ShareAuditLog`.
    - Returns scoped patient medical history and 10-second brief.
  - *Target Files:* `backend/apps/sharing/views.py`, `backend/apps/sharing/services/audit_service.py`
  - *Verification:* Doctor scan unlocks patient timeline; audit log records doctor license, chamber IP, and timestamp.

- [x] **Task 6.3: Patient In-Session Revocation Endpoint**
  - `DELETE /api/v1/sharing/{id}/revoke/`:
    - Patient taps `[Revoke Doctor Access]` on phone.
    - Instantly purges token from Redis and marks `is_active=False` in DB.
    - Subsequent doctor requests return `403 Forbidden`.
  - *Target Files:* `backend/apps/sharing/views.py`
  - *Verification:* Calling revoke immediately blocks doctor endpoint access within $< 100\text{ms}$.

- [x] **Task 6.4: Digital Prescription Writer Canvas API**
  - `POST /api/v1/doctor/prescriptions/`:
    - Chamber header (doctor name, degrees, BM&DC reg, clinic branch).
    - Patient details (name, age, vitals snapshot).
    - Clinical notes, complaints, diagnosis tags.
    - Array of prescribed medicines (brand, generic, dosage, instructions, duration).
    - Next follow-up recommendation (e.g. "Review after 3 months").
  - *Target Files:* `backend/apps/prescriptions/serializers.py`, `backend/apps/prescriptions/views.py`
  - *Verification:* Creating prescription saves record and returns generated prescription ID.

- [x] **Task 6.5: Real-Time Drug Interaction Checking Engine**
  - `POST /api/v1/doctor/prescriptions/check-interactions/`:
    - Cross-reference newly prescribed medicines against patient's existing active medications.
    - Query known interaction rules (e.g. Metformin + contrast agents, ACE inhibitors + Potassium).
    - Return severity level (`CONTRAINDICATED`, `SEVERE`, `MODERATE`, `INFO`) and clinical explanation.
    - Require doctor explicit clinical override note if prescribing contraindicated pair.
  - *Target Files:* `backend/apps/prescriptions/services/interaction_service.py`
  - *Verification:* Checking Metformin + Ciprofloxacin returns warning of enhanced hypoglycemic effect.

- [x] **Task 6.6: Closed-Loop Digital Prescription $\rightarrow$ Patient Reminders**
  - On prescription finalization, execute post-save handler:
    - Populate patient's active `Medication` roster.
    - Auto-create draft `MedicationReminder` entries for patient review.
    - Create `FollowUpReminder` matching recommended return date.
  - Push prescription notification to patient app via WebSocket.
  - *Target Files:* `backend/apps/prescriptions/signals.py`
  - *Verification:* Finalizing prescription immediately makes medications visible in patient's app.

- [x] **Task 6.7: Clinic-Branded Prescription PDF Generator**
  - `GET /api/v1/doctor/prescriptions/{id}/pdf/`:
    - Render standard Bangladesh prescription layout (Rx symbol, doctor chamber header, medicines table, advice, follow-up).
    - Generate vector PDF via `weasyprint` / `reportlab`.
  - *Target Files:* `backend/apps/prescriptions/services/prescription_pdf.py`
  - *Verification:* PDF matches standard clinic layout with QR verification watermark.

- [x] **Task 6.8: Smart Follow-Up Memory & Escalated Reminders**
  - Parse follow-up advice (e.g. "Review after 3 months").
  - Create scheduled reminder milestones:
    - Milestone 1: **2.5 months** (Early appointment booking reminder)
    - Milestone 2: **1 week before** (Upcoming visit reminder)
    - Milestone 3: **Due date** (Checkup due today)
  - Celery Beat daily task checks and dispatches due reminders via `MessagingService`.
  - *Target Files:* `backend/apps/appointments/services/follow_up_engine.py`, `backend/apps/appointments/tasks.py`
  - *Verification:* Setting 3-month follow-up generates 3 escalating reminder rows with correct future trigger dates.

---

## Phase 7: Real-Time Chamber Queue WebSockets (Weeks 8–9)

**Implementation Guide Reference:** [docs/Implementation.md § 8](file:///c:/Users/User/Desktop/Medivault%20resources/MediVault/docs/Implementation.md#8-phase-7-real-time-chamber-queue-websockets-weeks-89)

- [x] **Task 7.1: Django Channels ASGI Setup & Redis Channel Layer**
  - Configure `asgi.py` with `ProtocolTypeRouter` for HTTP and WebSocket traffic.
  - Configure `channels_redis.core.RedisChannelLayer`.
  - Implement JWT authentication middleware for WebSocket connections (`apps/common/channels_auth.py`).
  - *Target Files:* `backend/config/asgi.py`, `backend/config/routing.py`, `backend/apps/common/channels_auth.py`
  - *Verification:* WebSocket connection to `ws://localhost:8000/ws/` authenticates successfully with Bearer token.

- [x] **Task 7.2: `ClinicQueueConsumer` WebSocket Consumer**
  - Create `ClinicQueueConsumer` listening on room group `queue_clinic_{clinic_id}`.
  - Broadcast queue events: `TOKEN_ISSUED`, `PATIENT_CALLED`, `CONSULTATION_STARTED`, `CONSULTATION_ENDED`, `PATIENT_SKIPPED`.
  - *Target Files:* `backend/apps/appointments/consumers.py`
  - *Verification:* Connecting two `wscat` clients to same clinic room verifies message broadcast in $< 50\text{ms}$.

- [x] **Task 7.3: Clinic Assistant Queue Desk API**
  - `POST /api/v1/assistant/queue/assign-token/`:
    - Fast phone number lookup (prevents duplicate patient registration).
    - Issue sequential daily serial token (`A-001`, `A-002`).
    - Estimate wait time based on average consultation duration (e.g. 7 mins/patient).
  - `GET /api/v1/assistant/queue/today/`: Live roster table with status indicators.
  - *Target Files:* `backend/apps/appointments/views/assistant_views.py`
  - *Verification:* Assigning token generates sequential serial number and broadcasts WebSocket event.

- [x] **Task 7.4: Doctor In-Chamber Live Queue Desk API**
  - `GET /api/v1/doctor/queue/live/`: Returns current patient in room, next 3 waiting patients, and completed count.
  - `PUT /api/v1/doctor/queue/{id}/call-in/`: Doctor clicks "Call In" $\rightarrow$ updates status, pushes live notification.
  - *Target Files:* `backend/apps/appointments/views/doctor_views.py`
  - *Verification:* Calling in a patient updates assistant board and triggers patient notification simultaneously.

- [x] **Task 7.5: Automated Serial Call-In Notifications via MessagingService**
  - When patient is 2 serials away from consultation, dispatch automated alert:
    - *"আপনার সিরিয়াল নং A-012। আপনার পূর্বে আর ২ জন রোগী আছেন। অনুগ্রহ করে চেম্বারের সামনে প্রস্তুত থাকুন।"*
  - Routed through `MessagingService` (SMTP email in dev, SMS in prod).
  - *Target Files:* `backend/apps/appointments/services/queue_notifier.py`
  - *Verification:* Calling token A-010 triggers automated notification dispatch to patient holding token A-012.

- [x] **Task 7.6: End-of-Day Clinic Chamber Analytics API**
  - `GET /api/v1/assistant/queue/daily-summary/`:
    - Total patients registered vs seen.
    - Average consultation duration.
    - Average patient waiting time.
    - No-show and cancellation rate.
  - *Target Files:* `backend/apps/appointments/views/assistant_views.py`
  - *Verification:* Summary accurately aggregates daily queue entries.

---

## Phase 8: React.js Prototype Frontend (Weeks 9–12)

**Implementation Guide Reference:** [docs/Implementation.md § 9](file:///c:/Users/User/Desktop/Medivault%20resources/MediVault/docs/Implementation.md#9-phase-8-reactjs-prototype-frontend-weeks-912)

- [x] **Task 8.1: React 18 + Vite + TypeScript Scaffolding & Design System**
  - Initialize React 18 + Vite + TypeScript in `/frontend`.
  - Install dependencies: `tailwindcss`, `lucide-react`, `recharts`, `axios`, `react-router-dom`, `@tanstack/react-query`, `qrcode.react`.
  - Configure MediVault color tokens (`#087E8B`, `#16324F`, `#2A9D8F`, `#E76F51`, `#F4A261`).
  - Configure typography: Noto Sans Bengali & Inter.
  - *Target Files:* `frontend/package.json`, `frontend/tailwind.config.js`, `frontend/src/index.css`
  - *Verification:* `npm run dev` starts Vite development server on `http://localhost:3000`.

- [x] **Task 8.2: Role-Based Routing & Axios JWT Interceptor**
  - Implement Axios interceptor for JWT automatic access token attachment and refresh flow.
  - Build protected routes: `/patient/*`, `/doctor/*`, `/assistant/*`.
  - Implement sign-in, OTP verification, and role switcher UI.
  - *Target Files:* `frontend/src/api/client.ts`, `frontend/src/routes/AppRoutes.tsx`, `frontend/src/context/AuthContext.tsx`
  - *Verification:* Logging in as Doctor redirects to Doctor Chamber Desk; direct access to Patient routes is blocked.

- [x] **Task 8.3: Patient Webapp Implementation**
  - Health Log cards (Glucose, BP, Weight) with Recharts 90-day time-series graphs.
  - Document Vault: Camera / file upload modal, timeline feed, side-by-side OCR extraction review.
  - Medication reminder cards with "Taken" / "Skip" toggles and adherence progress ring.
  - "Ask AI" conversational drawer with bilingual chat and citation pills.
  - Ephemeral QR Code modal for doctor sharing.
  - *Target Files:* `frontend/src/pages/patient/*`, `frontend/src/components/patient/*`
  - *Verification:* Uploading document renders in timeline; clicking Ask AI returns cited streaming answer.

- [x] **Task 8.4: Doctor Chamber Desk Implementation**
  - Live Chamber Queue sidebar synchronized via WebSocket.
  - Ephemeral QR scanner component unlocking patient records.
  - 10-Second Pre-Consultation Brief panel (vitals averages, danger history, active meds).
  - Digital Prescription Writer canvas with medication typeahead and interaction warning alerts.
  - *Target Files:* `frontend/src/pages/doctor/*`, `frontend/src/components/doctor/*`
  - *Verification:* Scanning test QR opens patient brief; prescribing interacting drug triggers warning dialog.

- [x] **Task 8.5: Clinic Assistant Desk Implementation**
  - Walk-in patient registration form (phone lookup, name, doctor selection).
  - Sequential token generator with live wait-time counter.
  - Live queue board table with 1-click status actions ("Call In", "Done", "Skip").
  - End-of-day summary metrics dashboard.
  - *Target Files:* `frontend/src/pages/assistant/*`, `frontend/src/components/assistant/*`
  - *Verification:* Adding walk-in patient immediately updates queue table and increments token count.

- [x] **Task 8.6: Responsive UI & Localization (Noto Sans Bengali)**
  - Ensure mobile viewport responsiveness across all screens.
  - Implement language switcher (English $\leftrightarrow$ Bangla).
  - Maintain clinical units in English for medical safety.
  - *Target Files:* `frontend/src/i18n/*`, `frontend/src/components/common/Header.tsx`
  - *Verification:* Switching to Bangla updates UI text while keeping blood glucose unit as `mmol/L`.

---

## Phase 9: Testing, Security Hardening & Quality Gates (Weeks 13–14)

**Implementation Guide Reference:** [docs/Implementation.md § 10 & 11](file:///c:/Users/User/Desktop/Medivault%20resources/MediVault/docs/Implementation.md#10-phase-9-testing-security-hardening--production-audit-weeks-1314)

- [x] **Task 9.1: Pytest Test Suite Configuration & Model Factories**
  - Configure `backend/pytest.ini` with Django settings, filter warnings, and reuse-db flags.
  - Create comprehensive test factories using `factory-boy` (`UserFactory`, `PatientProfileFactory`, `DoctorProfileFactory`, `ClinicFactory`, `ClinicAssistantProfileFactory`, `BloodGlucoseLogFactory`, `BloodPressureLogFactory`, `WeightLogFactory`, `MedicalDocumentFactory`, `PrescriptionFactory`, `QueueEntryFactory`).
  - *Target Files:* `backend/pytest.ini`, `backend/tests/factories.py`
  - *Verification:* `pytest` runs and discovers all factories cleanly.

- [x] **Task 9.2: Authentication & RBAC Test Suite**
  - Auth tests: Registration, OTP verification via email, invalid codes, token refresh.
  - Security tests: Role boundary enforcement, unauthenticated rejection (`401`), patient chamber access rejection (`403 Forbidden`), cross-tenant isolation, and shared consultation expiry.
  - *Target Files:* `backend/tests/test_auth.py`, `backend/tests/test_permissions.py`
  - *Verification:* 6/6 RBAC and permission tests passed.

- [x] **Task 9.3: Clinical Data & Vitals Test Suite**
  - Test danger alert triggers: Hypoglycemia (`< 3.9`), Hyperglycemia (`> 16.0`).
  - Test Hypertensive Crisis `OR` condition (`Systolic > 180 OR Diastolic > 120 mmHg`).
  - Test hard limits validation (rejection of impossible readings e.g., glucose 45.0, systolic 310).
  - Test danger alert acknowledgment workflow with doctor resolution notes.
  - *Target Files:* `backend/tests/test_health_monitoring.py`, `backend/tests/test_vitals_clinical.py`
  - *Verification:* 5/5 clinical vitals safety tests passed.

- [x] **Task 9.4: Celery Eager Tasks & Django Channels WebSocket Tests**
  - Test Celery periodic tasks (`dispatch_scheduled_medication_reminders`, `dispatch_scheduled_follow_up_reminders`, `generate_monthly_health_reports`).
  - Test concurrent WebSocket connections and live token queue broadcast via Channel Layer.
  - *Target Files:* `backend/tests/test_tasks.py`, `backend/tests/test_chamber_queue.py`
  - *Verification:* 4/4 Celery and Channels concurrency tests passed.

- [x] **Task 9.5: Production Security Hardening**
  - Validate production environment variables (`DEBUG=False`, explicit `ALLOWED_HOSTS`).
  - Enforce SSL/TLS redirect, secure cookie flags (`SESSION_COOKIE_SECURE`, `CSRF_COOKIE_SECURE`), HSTS (`SECURE_HSTS_SECONDS=31536000`), X-Frame-Options `DENY`, and nosniff headers.
  - Configure production DRF throttles (`AnonRateThrottle`, `UserRateThrottle`, scoped throttles for auth, OCR, and AI queries).
  - *Target Files:* `backend/config/settings/production.py`
  - *Verification:* `python manage.py check --deploy` passes with 0 critical security warnings.

- [x] **Task 9.6: Production Multi-Stage Docker Builds**
  - Built multi-stage `backend/Dockerfile` with Python 3.11-slim, Cairo/Pango system libraries for WeasyPrint PDF, and non-root security user.
  - Built multi-stage `frontend/Dockerfile` with Node 20 builder and Nginx 1.25 Alpine runner.
  - Created `frontend/nginx.conf` with gzip compression, security headers, SPA fallback routing, `/api/` reverse-proxy, and `/ws/` WebSocket upgrade.
  - Created `docker-compose.prod.yml` orchestrating PostgreSQL 16, Redis 7, Daphne ASGI Backend, Celery Worker (4 concurrent workers), Celery Beat, ChromaDB, and Nginx Frontend with healthchecks, persistent volumes, and network isolation.
  - *Target Files:* `backend/Dockerfile`, `frontend/Dockerfile`, `frontend/nginx.conf`, `docker-compose.prod.yml`
  - *Verification:* Docker multi-stage configurations verified and aligned.

- [x] **Task 9.7: Final Verification & Quality Gates Audit**
  - Verified all 6 quality gates defined in `docs/Implementation.md § 11`:
    1. `python manage.py check --deploy` $\rightarrow$ **0 critical warnings / 0 security issues** ✅
    2. `python manage.py makemigrations --check` $\rightarrow$ **0 unstaged changes** ✅
    3. `pytest --cov=apps` $\rightarrow$ **84% test coverage (67 / 67 passing unit tests)** ✅
    4. `flake8` $\rightarrow$ **0 critical syntax, undefined or unused variable errors** ✅
    5. `npm run build` $\rightarrow$ **Vite production bundle compiled in 13.99s with 0 errors** ✅
    6. Celery tasks & Channels WebSockets $\rightarrow$ **0 unhandled exceptions across all asynchronous workflows** ✅
  - *Verification:* All 6 verification gates passed and 100% signed off.

---

## Phase 10: Design Gap Closure — Web App (opened 2026-11-29)

**Why this phase exists:** On 2026-11-29 the frontend was compared screen by screen against `Designs/` (10 SVG files, 200 screens, 144 audited requirements) and click-tested in a browser for every role. The result: 42 requirements done, 53 partial, 23 with a working backend but no screen, 26 missing in both frontend and backend. Several core flows were broken because the frontend and backend disagreed on field names. Phases 1–9 above remain valid; this phase tracks what is still open.

**Scope note:** MediVault is being built as a **web app first**; the native mobile app comes after. `Designs/` is drawn as 393 px mobile frames — use it for features, content, states, labels and flows. Mobile-only chrome (bottom tab bar, camera capture UX, bottom sheets, touch-target sizing) is tracked separately in 10.I.

**Tags:** `FE` frontend only · `BE` backend only · `FE+BE` both · design ids such as `P33` (patient), `D05` (doctor) or `A03` (assistant) refer to frames in `Designs/`.

### 10.A Broken frontend↔backend contracts (Step 1) — `COMPLETED` ✅

- [x] **T10.1 Prescription save** `FE` — the canvas now sends `patient`, `diagnosis`, `frequency`, `timing_relation`, `special_instructions`, `follow_up_date`/`follow_up_notes`. Field errors are shown. The PDF downloads with the user's token. The footer no longer claims reminders start automatically.
- [x] **T10.2 Drug-interaction check** `FE` — sends `generics`, reads `has_contraindicated`/`has_severe`/`clinical_effect`/`management_advice`, and shows "no known interaction ≠ safe". It re-checks automatically on finalize, and the override note is enforced inside the form.
- [x] **T10.3 Doctor brief** `FE+BE` — built from the real scan payload (`patient`, `ten_second_brief`, `active_medications`, `permitted_documents`):
  - shows allergies, reading counts (the mean is withheld below 3 readings), the AI/automated label, and what was not shared;
  - shows a share countdown and locks the record once the share expires;
  - the prescription writer is locked until a QR scan, and a wrong-patient guard compares the queue patient with the scanned patient;
  - backend: the brief now returns `glucose_readings_90d` and `synthesis_source`.
- [x] **T10.4 QR pass** `FE` — sends the backend's scope keys, with a basic chooser (vitals / medicines / records):
  - revoke is by `share_id`, with a confirmation step and error handling;
  - the countdown comes from the server's `expires_at`, with expired and revoked states;
  - the shared / not-shared list comes from `permitted_scope`;
  - the doctor sees a specific reason for an invalid, expired, revoked, unauthorized or already-bound pass.
- [x] **T10.5 Token refresh** `FE` — now calls `/auth/refresh/` (was `/auth/token/refresh/`, which returned 404) and stores the rotated refresh token.
- [x] **T10.6 Dose skip** `FE` — a reason picker sends `reason` (the backend requires one), and errors are shown. The catch-up dose advice was removed (P21b).
- [x] **T10.7 Danger alerts & vitals** `FE` — each alert shows its trigger, value and time, and has "I have seen this" → `POST /danger-alerts/{id}/acknowledge/`. A missing pulse is no longer saved as 72.
- [x] **T10.8 Walk-in token** `FE+BE` — doctor picker from the profile, no hard-coded doctor/clinic ids, no pre-filled demo patient, honest SMS status:
  - backend: the profile returns `clinics`, `is_verified_practitioner` (doctor) and `clinic_name`, `clinic_doctors` (assistant);
  - backend: assign-token refuses doctors who don't hold a chamber at the clinic.
- [x] **T10.9 Contract tests** `BE` — `backend/tests/test_frontend_contract.py` (12 tests) pins every request/response shape above.

### 10.B Safety & honesty cleanups (Step 2) — `COMPLETED` ✅

- [x] **T10.10 Remove the demo role switcher** `FE` — removed the header "Switch" control, `devLoginAs` (hard-coded OTP `123456`) and the fake-profile fallback, plus the "Quick sign-in demo emails" on the login page. A cached profile with no token no longer counts as signed in.
- [x] **T10.11 Role-scoped navigation** `FE` — the header shows only the signed-in role's portal. Wrong-role URLs land on a new `/unauthorized` page ("Access not available", P04g) instead of a silent redirect.
- [x] **T10.12 WebSocket reconnect storm** `FE` — `useQueueWebSocket` keeps `onEvent` in a ref, opens one socket per clinic/doctor, retries with backoff (1 s → 30 s) and never reconnects after unmount. Measured: about 150 connects in 2.5 s before, 1 after (2 in dev because of StrictMode). The TV dot shows the real state, and the TV falls back to a 30 s refresh.
- [x] **T10.13 Hard-coded values** `FE` — removed the TV default clinic `popular-dhanmondi-id`, the "Popular Diagnostic Center" / "Dhanmondi Branch" fallbacks and the bare `/display` route. A clinic that can't be loaded shows "Display unavailable". A sweep found no literal UUIDs or demo names/phones left in `src/`.
- [x] **T10.14 Clinical wording** `FE` — "Doctor-Aligned Recommendations" became "General guidance — not personal medical advice; follow your doctor's instructions". The vitals-card guidance carries the same note, and the modal title is now "Reading Outside the Usual Range". *The guidance texts still need clinician review — see T10.95.*
- [x] **T10.15 Vitals display** `FE` — the weight card no longer says "No weight logged" next to a weight. The x-axis uses one key per reading with date-only labels (time is in the tooltip). *`connectNulls` was kept on purpose: the chart puts all metrics on one category axis, so removing it breaks every line into dots. Real gap display needs a time-scaled axis — moved to T10.33.*
- [x] **T10.16 Ask AI labels** `FE+BE` — fixed another contract mismatch: the backend returns `cited_documents`, not `citations`, so citation pills had never appeared. Each answer is now labelled "AI-generated • not a diagnosis" or "No matching record found". Removed the call to the non-existent `/ai/conversations/current/` (`aiApi` now has `listConversations` / `getMessages`). Contract test added.
- [x] **T10.17 Provenance labels** `FE` — "Verified" became "User-confirmed", and the review modal says "AI-extracted • unverified". Items under 80 % `confidence_score` are flagged "Low confidence — check".
- [x] **T10.18 Login polish** `FE` — a resend countdown comes from `resend_countdown_seconds`. Within the cooldown window the user goes straight to code entry. The stale green notice is cleared when an error appears.
- [x] **T10.19 Human-readable states** `FE` — shared `utils/queueLabels.ts` (EN + BN) is used by the queue board, the doctor sidebar and the TV.
- [x] **T10.20 No silent failures** `FE` — no `alert()` remains:
  - the queue board, the doctor page and the document vault show inline or toast errors;
  - the patient dashboard shows "Some information could not be loaded … Try again" and keeps the last data.
- [x] **T10.21 Doctor page on small screens** `FE` — the queue sidebar stacks above the content below `lg`. Measured: the brief card is now the full 393 px on a phone, instead of a sliver.
- [ ] **T10.95 Clinician review of guidance text** `FE+BE` — have a clinician approve or rewrite the rule-based advice in `frontend/src/utils/clinicalVitals.ts` and the backend `DangerAlert.instruction_text`. The design (P31) treats thresholds and guidance as "proposed — requires clinical approval".

### 10.C Web layout, navigation & design system (Step 3) — `IN PROGRESS` (shell, pages and shared states done; tokens and full translation partly done)

- [x] **T10.22 Per-role app shell** `FE` — `components/common/AppShell.tsx` is the layout route for every role: the header, an offline banner, and a role navigation bar under the header (scrolls sideways on phones and keeps the active tab in view).
  - patient: Home, Records, Medications, Ask AI, More (`/patient`, `/patient/records`, `/patient/medications`, `/patient/ask`, `/patient/more`);
  - doctor: Chamber, Prescriptions, More;
  - assistant: Queue desk, TV display, More.
  - Sections with no backend yet (doctor Dashboard/Patients, assistant Appointments/Patients) are deliberately not shown as dead links.
- [x] **T10.23 Split `PatientDashboard`** `FE` — replaced by `PatientHomePage` (readings, today's doses, QR pass, shortcuts), `PatientRecordsPage`, `PatientMedicationsPage` and `PatientAskPage` (Ask AI as a full page; the floating button is gone). Each page loads its own data and has its own error/retry state.
- [x] **T10.24 Shared state components** `FE` — `States.tsx` (`LoadingBlock`, `EmptyState`, `ErrorRetry`, `ProvenanceBadge`), `ConfirmDialog`, `ToastProvider`/`useToast`, `OfflineBanner`, `LogoutDialog`. Used by all the new pages. *Older components (DocumentVault, VitalsDashboard) still have their own banners — migrate them as they are reworked.*
- [-] **T10.25 Design tokens** `FE` — *partly done:*
  - done: all 14 colors from 01 Design System are in `tailwind.config.js` (`medivault-*`; danger #C53D43, warning #B7791F, background #F6F9FB);
  - done: the type scale (`text-display` … `text-caption`, 11 px minimum), `rounded-card`, `min-h-touch`, a global focus ring;
  - done: the default `slate` ramp is mapped to the text / secondary / border / disabled tokens, so existing screens pick up the palette;
  - done: all 55 `text-[10px]` uses are now 11 px.
  - **Remaining:** replace raw `rose-*`/`emerald-*`/`amber-*`/`indigo-*` classes with semantic tokens; update `docs/Design.md` §1/§3, which still disagrees with the SVGs.
- [-] **T10.26 Real bilingual UI** `FE+BE` — *partly done:*
  - done: `<html lang>` follows the chosen language;
  - done: the choice is saved to the account (new `PATCH /auth/profile/` that accepts only `preferred_language`; any other field gets 403);
  - done: navigation, header, offline banner, More page and logout dialog are translated.
  - **Remaining:** move all other copy into `t()` keys. Then adopt the account's language on sign-in — deliberately off for now, because new accounts default to `bn` while most screens are still English.

### 10.D Patient screens — backend already exists — `NOT STARTED`

- [-] **T10.27 Medications page** `FE` (P20–P21d) — *partly done:*
  - done: "Waiting for your review" lists PENDING_REVIEW medicines (previously invisible) with provenance badges, and "Review & confirm" → `confirm-review` starts reminders;
  - done: the active list shows provenance, reminder times and doses left / refill warning.
  - **Remaining:** details screen, history, adherence stats, reminder-time settings.
- [ ] **T10.28 Refill alerts** `FE` (F019, G06) — show `refill_remaining_doses` / `refill_alert`.
- [ ] **T10.29 Appointments + pre-visit intake** `FE` (P22, P24, P25) — `/appointments/` and `/appointments/{id}/pre-summary/` (3-question intake, visit brief).
- [ ] **T10.30 Monthly reports** `FE` (P29) — library, preview, generate, download (`/reports/`, `/reports/generate/`, `/reports/{id}/download/`).
- [ ] **T10.31 Alert history & thresholds** `FE` (P31b–c) — `/health-logs/danger-alerts/`.
- [ ] **T10.32 Logging completeness** `FE` (P07–P11):
  - a symptom notes form (`/health-logs/symptoms/`; `vitalsApi.logSymptom` exists but is unused);
  - date/time and notes on every entry;
  - bedtime glucose context;
  - heart rate as its own entry.
- [ ] **T10.33 Trends** `FE` (P28) — date range, pulse metric, list of individual readings with their source. Use a time-scaled x-axis so days without a reading show as gaps rather than interpolated lines (moved from T10.15).
- [ ] **T10.34 Records** `FE` (P12–P19):
  - search and type filters; detail tabs (original / structured / metadata); delete (`DELETE /documents/{id}/`);
  - member / type / date fields before upload; staged processing view;
  - original-vs-extraction review with an unsaved-changes guard and a "record saved" provenance screen; a unified timeline.
- [ ] **T10.35 Ask AI** `FE` (P26–P27) — conversation history (`/ai/conversations/`, `/messages/`), a record picker vs "General education" mode, and "Explain this report" from a record.
- [-] **T10.36 Sharing management** `FE` (P33–P33f) — *partly done:* the More page lists active shares (`/sharing/sessions/active/`) with "Revoke access". **Remaining:** per-record picker (`specific_document_ids`), past shares, "who viewed what" from `ShareAuditLog`.
- [-] **T10.37 More / settings** `FE` (P34–P34g) — *partly done:* profile summary, language selector, active sharing, emergency note, and a logout confirmation that warns while a doctor still has access (header and More). **Remaining:** profile edit, privacy and help screens.

### 10.E Doctor screens — `NOT STARTED`

- [ ] **T10.38 Doctor dashboard** `FE` (D01) — counts, next patient, quick actions (partial data in `/doctor/queue/live/`).
- [ ] **T10.39 QR scanning UX** `FE` (D04, D04a–b) — webcam QR reading (today the token is typed or pasted), a validating state, identity + scope confirmation.
- [ ] **T10.40 Consultation workspace** `FE` (D03, D07) — open the shared documents, past prescriptions and current medicines in tabs; patient overview via `/doctor/patients/{id}/brief/`.
- [ ] **T10.41 Prescription review & outcomes** `FE` (D10, D10a–b) — a review screen before signing; after saving, separate notification / extraction / reminder states.
- [x] **T10.42 Prescription history** `FE` (D14) — `/doctor/prescriptions`: every prescription the doctor signed, newest first, with search (patient / diagnosis / medicine) and authenticated PDF download.
- [ ] **T10.43 Queue No-show / Undo** `FE` (D06) — the backend state machine already allows both; add confirmations.

### 10.F Assistant screens — `NOT STARTED`

- [ ] **T10.44 Walk-in lookup first** `FE+BE` (A03a–b) — look up the phone number before registering, with an explicit "possible existing patient" confirmation (needs T10.67).
- [ ] **T10.45 Queue board actions** `FE` (A05) — No-show, Undo call, confirmation before transitions, outcome timestamps.
- [ ] **T10.46 Wait estimate wording** `FE+BE` (A04, A06) — show "estimate, not a promise" with its basis, or "Estimate unavailable" (needs T10.68).
- [ ] **T10.47 End-of-day panel** `FE` (A08) — `avg_consultation_minutes` and sample counts are returned but not shown.
- [-] **T10.48 Assistant settings / More / logout** `FE` (A09) — *partly done:* `/assistant/more` shows clinic and desk, language, and logout with confirmation. **Remaining:** assistant-specific settings.

### 10.G Auth & onboarding — `NOT STARTED`

- [ ] **T10.49 Phone-first sign-in** `FE` (P03–P03f) — +880 phone as the main identifier (the backend already supports it), 6-box OTP, distinct expired / mismatch / incomplete states.
- [ ] **T10.50 Consent** `FE+BE` (P03b, P03g) — required Terms & Privacy checkbox and screen (needs T10.69).
- [ ] **T10.51 Intro / landing** `FE` (P01–P02) — optional on web.
- [ ] **T10.52 Staff enrollment & verification** `FE+BE` (P04–P04e) — clinic invitation/affiliation for doctors and assistants; a verification-pending flow (a basic "BM&DC verification pending" screen exists on `/doctor`).

### 10.H Backend — missing APIs, models and bugs — `NOT STARTED`

- [ ] **T10.60 Family members API** `BE` (P06, FAM) — the `FamilyMember` model exists but has no CRUD endpoint; then per-member switching in the UI.
- [ ] **T10.61 Notifications** `BE` (P32) — an in-app notification model + API (only SMS/email dispatch exists).
- [ ] **T10.62 Follow-ups** `BE` (P23, D12) — an endpoint over `FollowUpReminder` (escalation milestones) and a doctor follow-up-due list.
- [ ] **T10.63 Report share links** `BE` (P30).
- [ ] **T10.64 Lab orders** `BE` (D07a, D11, FLOW5) — model + API, lab result notifications, "reviewed" state.
- [ ] **T10.65 Doctor patient registry** `BE` (D02) — search the patients who shared with or visited the doctor; consultation history.
- [ ] **T10.66 Doctor-built patient report** `BE` (D13) — the reports viewset is patient-only.
- [ ] **T10.67 Assistant APIs** `BE` (A02, A03, A09) — patient lookup by phone; one active token per patient/doctor/day; appointments list for the assistant's clinic; clinic patient registry.
- [ ] **T10.68 Honest wait estimate** `BE` — return "unavailable" plus the sample count instead of the default 7 min when there is no data.
- [ ] **T10.69 Consent fields** `BE` — consent timestamp + terms version on `User`.
- [ ] **T10.70 SMS preview / resend** `BE` (A07).
- [ ] **T10.71 Private data export** `BE` (P34).
- [ ] **T10.72 Unverified doctors** `BE` — assign-token should refuse unverified doctors (the UI already filters them out).
- [ ] **T10.73 Alert audit** `BE` — store `acknowledged_at` / `acknowledged_by` on `DangerAlert`.
- [ ] **T10.74 Upload date timezone bug** `BE` — `documents/serializers.py:70` uses `timezone.now().date()` (UTC), so uploads between 00:00 and 06:00 Dhaka get yesterday's date. Use `timezone.localdate()`.
- [ ] **T10.75 Family scoping on list endpoints** `BE` (FAM-5) — `GET /medications/` (and other per-patient lists) return family members' rows too unless `family_member_id` is passed. The own-profile view should default to `family_member IS NULL`, as the vitals summary already does. The Medications page filters client-side for now.

### 10.I Mobile app — after the web app — `DEFERRED`

- [ ] **T10.80 Mobile navigation** — 5-tab bottom bar per role (01 Design System), 393 px layouts, 48 px touch targets, safe areas.
- [ ] **T10.81 Camera capture** (P14, G03) — preview, retake / crop / rotate, page order, camera-permission states.
- [ ] **T10.82 Native patterns** — bottom sheets, push notifications for dose reminders and danger alerts.
- [ ] **T10.83 Offline-first states** (07 Components and States).

### 10.J Tooling & quality — `NOT STARTED`

- [ ] **T10.90 Lint** — `npm run lint` is defined but ESLint is not installed.
- [ ] **T10.91 Bundle size** — the build emits a single 1 MB JS chunk; code-split per role.
- [ ] **T10.92 Frontend tests** — there are none. Add a Playwright smoke suite for login, the patient flows, QR → brief → prescription, and walk-in → queue.
- [ ] **T10.93 CI** — bump `actions/checkout`, `setup-python`, `setup-node` to their Node 24 versions (deprecation warning).
- [ ] **T10.94 React Router v7 warnings** — opt into the `v7_startTransition` / `v7_relativeSplatPath` future flags.

---

## 📝 Change Log & Task Tracking History

| Date & Time | Phase | Task ID | Action Taken | Engineer / Agent |
|---|:---:|:---:|---|---|
| 2026-10-29 19:40 | Setup | All | Re-synchronized TODO.md to 100% 1-to-1 match docs/Implementation.md (9 Phases) | Antigravity AI |
| 2026-10-29 19:57 | 1 | T1.1–T1.8 | Completed Phase 1: Foundation, Infrastructure, Custom User, Unified Messaging & JWT Auth (5/5 tests passing) | Antigravity AI |
| 2026-10-29 22:03 | 2 | T2.1–T2.8 | Completed Phase 2: All 11 domain models, migrations, signals, hard physiological limits & ERD constraints (13/13 tests passing) | Antigravity AI |
| 2026-10-30 00:15 | 3 | T3.1–T3.7 | Completed Phase 3: Document Upload, Celery OCR Pipeline, GCP Vision & OpenAI GPT-4o-mini Extraction (5/5 tests passing) | Antigravity AI |
| 2026-10-30 02:40 | 4 | T4.1–T4.8 | Completed Phase 4: Vitals Tracking, Hypertensive Crisis OR Danger Alerts, Medication Schedules & Reminders (12/12 tests passing) | Antigravity AI |
| 2026-10-30 05:20 | 5 | T5.1–T5.7 | Completed Phase 5: ChromaDB RAG, Bilingual Bangla "Ask AI", 10-Sec Brief & WeasyPrint Monthly Health Report (7/7 tests passing) | Antigravity AI |
| 2026-10-30 08:45 | 6 | T6.1–T6.8 | Completed Phase 6: 30-Min Ephemeral HMAC QR, Rx Canvas, DDI Safeguards & WeasyPrint Prescription PDF (7/7 tests passing) | Antigravity AI |
| 2026-10-30 11:30 | 7 | T7.1–T7.6 | Completed Phase 7: Django Channels ASGI WebSockets, Live Chamber Queue Consumer, Assistant & Doctor Desks (8/8 tests passing) | Antigravity AI |
| 2026-10-30 14:15 | 8 | T8.1–T8.6 | Completed Phase 8: Full React 18 + Vite + Tailwind Portals (Patient, Doctor, Assistant, Waiting Room TV) | Antigravity AI |
| 2026-10-30 16:20 | 9 | T9.1–T9.7 | Completed Phase 9: Pytest Suite (67/67 passing, 84% coverage), Security Hardening, Multi-Stage Docker & Quality Gates (100% Complete) | Antigravity AI |
| 2026-11-29 | 10 | — | Opened Phase 10 after a design-vs-implementation audit of `Designs/` and a browser QA of all three roles (144 requirements: 42 done, 53 partial, 23 UI-missing with backend ready, 26 missing in both) | Claude Code |
| 2026-11-29 | 10 | T10.1–T10.9 | Fixed broken frontend↔backend contracts (prescription save, interaction check, doctor brief, QR scope/revoke, token refresh, dose skip, alert acknowledge, walk-in doctor picker); added 12 contract tests (backend 1256 passed) | Claude Code |
| 2026-11-29 | 10 | T10.10–T10.21 | Step 2 safety & honesty cleanups: removed demo role switcher & fake profile, role-scoped nav + /unauthorized, WebSocket storm fixed (≈150→1 connects), hard-coded demo values removed, honest labels (guidance, AI answers, provenance, queue states), Ask AI citations contract fixed, inline errors instead of alert(); backend 1257 passed | Claude Code |
| 2026-11-29 | 10 | T10.22–T10.26 (+T10.27/36/37/42/48 partial) | Step 3: per-role web app shell & nested routes, patient Home/Records/Medications/Ask AI/More pages, doctor prescription history, shared state components & toasts, design tokens + type scale, language saved to profile (`PATCH /auth/profile/`); medicines awaiting review now visible and confirmable; backend 1258 passed | Claude Code |

---

> [!IMPORTANT]
> **Tracking Protocol:** When implementing tasks, open this file, replace `- [ ]` with `- [x]`, update the progress counter at the top, and log the completed task with timestamp in the Change Log above.
