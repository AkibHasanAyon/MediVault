# MediVault — Phase-wise Implementation Tracker & Master TODO

> **Document Status:** Active Living Tracker (100% Aligned with `docs/Implementation.md`)  
> **Last Synchronized:** October 2026  
> **Target Region:** Bangladesh Healthcare Ecosystem (`Asia/Dhaka`, BDT)  
> **Architecture:** Django 5.x ASGI/WSGI + DRF + Celery + Redis + Channels + Postgres 16 + React 18 Prototype

---

## 📊 Master Progress Dashboard

| Metric | Status |
|---|---|
| **Overall Project Completion** | Phases 1–9 complete (`64 / 64`) · **Phase 10 open: `80 / 86` gap-closure tasks done** |
| **Current Active Phase** | **Phase 10 — Design Gap Closure (web app first; mobile app later)** |
| **Messaging Channel Mode** | `MESSAGING_BACKEND=email` (Zero-cost SMTP dev mode) |
| **Next Actionable Task** | `T10.102` (staff notices & real-time); optional `T10.51` landing page. Mobile app later. |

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
| **10** | [Phase 10](#phase-10-design-gap-closure--web-app-opened-2026-11-29) | Design-vs-implementation gaps: broken contracts, safety cleanups, missing screens & APIs, web layout | Open | 86 | `IN PROGRESS` (77/86) |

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
- [x] **T10.95 Alert ranges — general by default, doctor-adjusted during a visit** `FE+BE` (decision 2026-12-04, replaces "clinician review of the thresholds"):
  - Readings outside the normal range warn automatically. Everyone starts on the general ranges (the existing guideline grading).
  - A verified doctor can set personal ranges for **their patient only during the visit** (an active QR share; the share decides account holder vs family profile): Consultation workspace → **Alert ranges** tab. A reason is required; the patient sees it.
  - Safety: allowed limits per value; emergency levels can only be made **more** sensitive (low-sugar ≥ 3.9, high-sugar ≤ 16.0, BP crisis ≤ 180/120); ranges must be coherent.
  - Each change is a new record (who, when, why), written to the share's access log and sent to the patient as a notice. "Use general ranges" switches them off.
  - The alert engine, per-reading warnings (API and the live check in the app) and the patient's Alerts page all use the person's ranges. Model `AlertRangeOverride` (migration `health_logs/0003`); `GET /health-logs/alert-ranges/`, `GET|PUT|DELETE /doctor/patients/{id}/alert-ranges/`.
  - Still general text: the advice wording shown with warnings has not been reviewed by a clinician.

### 10.C Web layout, navigation & design system (Step 3) — `COMPLETED` ✅

- [x] **T10.22 Per-role app shell** `FE` — `components/common/AppShell.tsx` is the layout route for every role: the header, an offline banner, and a role navigation bar under the header (scrolls sideways on phones and keeps the active tab in view).
  - patient: Home, Records, Medications, Ask AI, More (`/patient`, `/patient/records`, `/patient/medications`, `/patient/ask`, `/patient/more`);
  - doctor: Chamber, Prescriptions, More;
  - assistant: Queue desk, TV display, More.
  - Sections with no backend yet (doctor Dashboard/Patients, assistant Appointments/Patients) are deliberately not shown as dead links.
- [x] **T10.23 Split `PatientDashboard`** `FE` — replaced by `PatientHomePage` (readings, today's doses, QR pass, shortcuts), `PatientRecordsPage`, `PatientMedicationsPage` and `PatientAskPage` (Ask AI as a full page; the floating button is gone). Each page loads its own data and has its own error/retry state.
- [x] **T10.24 Shared state components** `FE` — `States.tsx` (`LoadingBlock`, `EmptyState`, `ErrorRetry`, `ProvenanceBadge`), `ConfirmDialog`, `ToastProvider`/`useToast`, `OfflineBanner`, `LogoutDialog`. Used by all the new pages. *Older components (DocumentVault, VitalsDashboard) still have their own banners — migrate them as they are reworked.*
- [x] **T10.25 Design tokens** `FE` — all 14 colors from 01 Design System are in `tailwind.config.js` (`medivault-*`), with the type scale (11 px minimum), `rounded-card`, `min-h-touch` and a focus ring.
  - Shades 500–900 of `slate`, `rose`/`red`, `amber`, `emerald`/`green`, `sky`/`blue` and `teal` are remapped to the text / danger / warning / success / info / primary tokens, so every existing class renders in the design palette.
  - `docs/Design.md` §1 (colors, type, spacing) and §3 (navigation, now describing the web layout) are rewritten to match the SVGs.
- [x] **T10.26 Real bilingual UI** `FE+BE` — *done in 3 parts (2026-12-10 step 18, 2026-12-11 steps 19–20):*
  - done: `<html lang>` follows the chosen language; the choice is saved to the account (`PATCH /auth/profile/`, only `preferred_language`).
  - done: translation layer `src/i18n` — the English text is the key (`t('Save', …)` with `{0}` placeholders, `msg()` for module-level labels, `pl()` for English plurals, `dateLocale()` for Bangla month names with Western digits). Dictionaries in `src/i18n/bn/{common,auth,patient,doctor,assistant}.json`, downloaded only when Bangla is chosen (separate ~150 kB chunk; English users never fetch it).
  - done: every screen's copy goes through `t()` (about 1,680 strings); values sent to the API (symptoms, skip reasons, relationship and gender enums, "None reported", tab and filter keys) stay English — only their display is translated.
  - done: Bangla for the shell, sign-in, help/privacy/more and all patient screens, including the clinical guidance shown after a reading (**needs review by a native-speaking clinician before release**). Terms/Privacy legal text stays English with a Bangla note until the lawyer approves a Bangla version.
  - done: `npm run i18n:check` (also in CI) — coverage per dictionary, placeholder mismatches, duplicates, unused entries, keys that differ from the code only in Unicode form (ড় ঢ় য়).
  - done (part 2): Bangla for the doctor and assistant screens and the waiting-room TV (about 510 strings; every string now has Bangla, so CI runs `i18n:check --strict` and a new untranslated string fails the build). Raw values now shown through labels: gender, relationship ("Child on Rahim's account"), document type, finding type, chamber days ("Sat, Mon"), range-field names in the doctor's alert-range editor, the TV's chamber state (Bangla only in Bangla; both languages in English mode), "None reported" allergies in the brief. Prescription review shows dosage form and timing translated (stored values stay English). Form fields in the prescription writer and walk-in form now have accessible names. Prescription/clinical wording **needs review by a native-speaking clinician**.
  - done (part 3): server text in Bangla. `apps/common/i18n.py` — `tr()` / `msg()` with the English text as key and `apps/common/locale/bn.json` (385 entries), same model as the web app. The language is the request's (`LocaleMiddleware`; the web app sends `Accept-Language` with its chosen language; no header = English). Covered: API errors and field errors (about 200), the queue's state-change errors, reading guidance and danger-alert instructions from the alert engine, alert-range validation, upload/file errors, the doctor brief's template summary (cached per language), the interaction-check note, the TV's default "Chamber 1". DRF/SimpleJWT built-in messages are translated by `apps/common/exceptions.py`, Django's own by its catalogue.
  - done (part 3): in-app notifications (and the approval and follow-up emails built from them) are written in the **recipient's** saved language (`in_language_of(user)`), whatever language the request was in; family-member variants are whole sentences, not glued fragments. Old notifications stay as written.
  - done (part 3): the account's language is adopted on sign-in, unless the person picked a language on that device while signed out (that choice is kept and saved to the account). New accounts start in the language used at registration. Restoring a session on page load changes nothing. Note: older accounts default to `bn`, so someone who never chose a language sees Bangla at their next sign-in and can switch back once.
  - done (part 3): dose names "Custom Dose" and "Dose at 08:00" shown translated. `tests/test_i18n_catalog.py` fails on any `tr()`/`msg()` text without Bangla, placeholder mismatches or unused entries (like `i18n:check --strict`).
  - Not translated (by design or later): AI-written text (the doctor brief's AI bullets are English; Ask AI answers in the patient's language), stored data (document titles, report titles, OCR error notes, interaction-rule descriptions), and the OTP / queue / danger / medicine-reminder emails (OTP is English; the queue emails are already partly bilingual). Bangla server wording, especially clinical guidance, **needs review by a native-speaking clinician**.

### 10.D Patient screens — backend already exists — `COMPLETED` ✅

- [x] **T10.27 Medications page** `FE+BE` (P20–P21d) — "Waiting for your review" with confirm; the active list links to a details page (`/patient/medications/:id`):
  - source (prescribing doctor and date, uploaded document, or added by you), dose pattern, dates, reminder times, supply / refill warning;
  - 30-day adherence as "x of y scheduled doses taken", with skipped and no-entry counts;
  - a dose log with skip reasons.
  - Backend: new `GET /medications/{id}/history/`.
  - Backend bug fixed: dose actions recorded the click time instead of the reminder's slot time, so the log showed "due 1:40 AM" for an 08:00 dose.
- [x] **T10.28 Refill alerts** `FE+BE` (F019, G06):
  - Every medicine used to start with a made-up supply of 30 doses, shown as "30 doses left" and used for refill alerts. Supply is now **not tracked** until the patient enters how many doses they have (`supply_updated_at`, migration `medications/0003`; existing medicines start untracked).
  - Medicine page → Supply: set the count, "I got a refill" (+N), correct it, or stop tracking (`POST /medications/{id}/supply/`). Taking a dose counts down only while tracked; the estimate shows days left and the run-out date; the refill notice fires a few days before.
  - Medications page: "Refill soon" list, and "Supply not tracked — set it" instead of a number. The doctor's brief shows no dose count when the patient never entered one.
- [x] **T10.29 Appointments + pre-visit intake** `FE+BE` (P22, P24, P25) — `/patient/appointments`:
  - Booking uses a clinic → doctor picker that shows session days/times and warns on off-days or out-of-hours times. Appointments are listed as upcoming or past, and cancel has a confirmation (the record is kept).
  - The 3-question pre-visit form ("Send to my doctor") shows the answers back, plus the doctor summary with its AI / automated label.
  - Backend: new `GET /clinics/directory/` (active clinics with verified doctors). Booking now refuses unverified doctors, doctors without a chamber at that clinic, inactive clinics and past dates.
  - Backend: the intake summary lists only confirmed medicines as active; medicines awaiting the patient's confirmation are listed separately.
- [x] **T10.30 Monthly reports** `FE+BE` (P29) — `/patient/reports`:
  - generate or update a report for any of the last 12 months;
  - each report shows reading counts, average glucose (hidden when data is insufficient), danger alerts, adherence, and the summary labelled "AI-generated", "Computed from your readings" or "Not enough readings";
  - the PDF downloads with the user's token.
  - Backend: new `MonthlyHealthReport.narrative_source` field (migration `reports/0003`).
- [x] **T10.31 Alert history & thresholds** `FE` (P31b–c) — `/patient/alerts` (linked from the danger banner and Home):
  - every alert, filterable by all / not yet seen / seen, with "I have seen this" and Call 999;
  - the thresholds the alert engine uses, marked "Proposed thresholds — require clinical approval";
  - a reminder that alerts do not notify a doctor.
- [x] **T10.32 Logging completeness** `FE+BE` (P07–P11):
  - every entry has a "when was this measured" time (future and over-a-year-old times refused); glucose notes and bedtime context; Log Symptoms form; backdated danger guidance states when it was taken; save errors shown;
  - new: **heart rate as its own entry** (`PulseLog`, `/health-logs/pulse/`, resting / after activity / not sure, general 50–100 bpm guidance), and **notes on BP and weight** (migration `health_logs/0004`); the AI context includes the latest heart rate.
- [x] **T10.33 Trends** `FE` (P28) — `/patient/trends` (linked from the vitals card): glucose, blood pressure, weight and heart rate over 7 / 30 / 90 days on a time-scaled axis with one tick per day/week/fortnight; readings more than 36 h apart are **not joined** (gaps stay gaps); dashed lines show the person's warning levels (personal or general); every reading listed with time, context, notes and source (heart rate merges heart-rate entries and pulses taken with BP, and flags readings with no resting status). Follows the "Viewing" profile.
- [x] **T10.34 Records** `FE+BE` (P12–P19):
  - List: search (title / doctor / clinic / date) and type filters; every card opens the record page.
  - Upload asks first (P13): whose record, record type ("Not sure — let MediVault detect it"), date on the document, clinic/lab, title. What the patient enters is kept: the AI pipeline now fills the type only when it is "Other" and the date only when it was the upload-day placeholder.
  - Record page `/patient/records/:id` (P18): tabs **Structured data** (grouped medicines / test results / diagnoses / allergies / advice; units and reference ranges shown as "not provided by source" when missing; low-confidence fields flagged), **Original** (the file shown inline via the authenticated endpoint, open / download), **Details** (person, type, document date and where it came from, doctor, clinic, uploaded, review state, "Clinical verification · Not performed by the app", text read from the page).
  - Staged processing (P15) from the real pipeline states (uploaded → reading → extracting → ready), refreshing by itself; failed records explain the reason and offer "Try reading it again" or delete.
  - Review (P16–P16d): the original stays beside the editable fields (record information + each item); low-confidence count; add/remove items; "Unsaved changes", and leaving by Cancel, a nav link or closing the tab asks "Leave without saving?".
  - "Record saved" screen (P17): added to whose timeline, original preserved, checked by whom and when, not clinically verified.
  - Delete moved to the record page, with a dialog naming the record, person and consequences (P18a).
  - Medical timeline `/patient/timeline` (P19): records, MediVault prescriptions (PDF) and completed visits for the person being viewed, grouped by month, with search and Reports / Prescriptions / Visits filters.
  - Backend: `document_date_source` (PATIENT / EXTRACTED / UPLOAD_DAY) and `confirmed_at` on `MedicalDocument` (migration `documents/0003`).
  - Per-record sharing and "Ask AI about this record" were added in T10.36 / T10.35. Comparing reports (P19a) was added in T10.101. Not done: multi-page camera capture (T10.81, mobile).
- [x] **T10.35 Ask AI** `FE+BE` (P26–P27):
  - New page: conversation history (search, reopen, delete), a start screen to choose **my records**, **explain a record** (record picker) or **general question**, suggested questions, English/বাংলা answers, and numbered sources that open the record.
  - "Ask AI about this record" on the record page starts an explanation of that record.
  - Backend: each conversation stores its `mode` (RECORDS / DOCUMENT / GENERAL), family profile and record (migration `ai_services/0002`); follow-ups keep them. General questions get no personal data; record explanations get only that record; offline (no AI key) a record explanation restates the values without interpretation.
  - Fixed: the context given to the AI referred to models and fields that do not exist (`PatientMedicationSchedule`, `glucose_value`, `measurement_date`…) and silently failed, so the AI never saw medicines or readings; it also mixed every family profile's records under the account holder's name. Context now comes from the real models, per person; retrieved records are limited to that person's.
  - History follows the "Viewing" profile; messages carry readable citations.
- [x] **T10.36 Sharing management** `FE+BE` (P33–P33f):
  - QR pass: records can be **all**, **chosen** (checklist of the viewed person's records) or **none**.
  - New Sharing history page (`/patient/sharing`): active and past passes, status (active / ended / revoked by you), who it was for, what it covered (record titles), and each doctor access with the records opened; revoke from there. The "doctor opened your records" notice links to it.
  - Backend: share list adds `status`, `revoked_at`, `family_member_name`, `shared_documents`, and `accessed_documents` (titles) per access. The doctor's IP address and browser are no longer sent to patients (kept in the audit table).
- [x] **T10.37 More / settings** `FE+BE` (P34–P34g):
  - Edit profile (`/patient/profile`): name, date of birth, gender, blood group, height, allergies, emergency contact (validated BD mobile). Mobile/email changes need verification and stay with support; staff names stay admin-only (they appear on prescriptions). `PATCH /auth/profile/` accepts these for patients; anything else is still refused (403). The profile returns `health_profile`.
  - Privacy & your data and Help pages for every role (`/<role>/privacy`, `/<role>/help`, role-specific answers); More links to them and to Sharing history.
  - Self-service data export added in T10.71; account deletion added in T10.100 (patients). Doctors and assistants still close their accounts through support.

### 10.E Doctor screens — `COMPLETED` ✅

- [x] **T10.38 Doctor dashboard** `FE` (D01) — `/doctor` is now the dashboard:
  - greeting with chambers and BM&DC number, and a verification-pending state;
  - today's counts (waiting, in consultation, seen, skipped) and the next patient with "Open chamber";
  - booked appointments with pre-visit answers, and prescriptions signed today.
  - The chamber moved to `/doctor/chamber`; the nav is Dashboard / Chamber / Prescriptions / More.
- [x] **T10.39 QR scanning UX** `FE+BE` (D04, D04a–b):
  - The doctor's scanner reads the pass with the **webcam** (the browser's QR reader where available, otherwise the `jsqr` decoder — Chrome/Edge on Windows have no built-in reader), or the code can be entered. Camera blocked / missing / unsupported each say so and offer "Enter the code instead"; the camera is released when the dialog closes.
  - Then a **validating** state and an **identity + scope confirmation** (name, age, gender, blood group, relationship, what is shared, when the pass ends) with "Open consultation" or "Not this patient".
  - Fixed: a pass for a **family member** showed the account holder's name, blood group and allergies to the doctor. The scan now describes the person the pass is for (family profiles: their name, age, blood group; allergies "not recorded"), and the brief shows "Child on <holder>'s account".
  - Tested with a real decode: a fake camera playing a video of a generated pass.
- [x] **T10.40 Consultation workspace** `FE+BE` (D03, D07) — under the brief, an active share shows two tabs:
  - **Shared records:** each record opens to its structured findings and provenance, plus "Original file" through the new authenticated endpoint (audited);
  - **Your past prescriptions:** this doctor's earlier prescriptions for the patient, with PDFs.
  - Plus **Lab tests** (T10.64) and **Report** (T10.66) tabs.
- [x] **T10.41 Prescription review & outcomes** `FE` (D10, D10a–b):
  - "Sign & Finalize" now opens a **review before signing** (complaints, diagnosis, medicines table, follow-up, interaction status including the override note); nothing is saved until "Sign & send to patient";
  - afterwards the outcome is spelled out: saved to the record; medicines sent and awaiting the patient's confirmation; a notice sent to the phone/email on file (delivery not confirmed); the follow-up date.
- [x] **T10.42 Prescription history** `FE` (D14) — `/doctor/prescriptions`: every prescription the doctor signed, newest first, with search (patient / diagnosis / medicine) and authenticated PDF download.
- [x] **T10.43 Queue No-show / Undo** `FE+BE` (D06) — the doctor's called-patient card has Undo call and No-show; Skip, No-show and Finish ask for confirmation. Backend: `POST /doctor/queue/{id}/no-show/` and `/undo-call/` (same state machine and audit trail; undo only from "called").

### 10.F Assistant screens — `COMPLETED` ✅

- [x] **T10.44 Walk-in lookup first** `FE+BE` (A03a–b) — the assistant must "Check number" before issuing:
  - an existing patient shows as a masked name ("Rahim A.") with a "who is the visit for" choice of the account holder or a family profile, plus any token already active today;
  - only new numbers ask for name and gender, and existing patients' details are never overwritten.
  - Backend: new `GET /assistant/queue/patients/lookup/?phone=` (assistants only; masked identity, no health data). A family profile that isn't the patient's is refused (400) instead of silently issuing the token to the account holder.
- [x] **T10.45 Queue board actions** `FE` (A05) — the actions follow the state machine: Call, Undo call, In chamber, Done, Skip, No-show, Return to queue. Skip, No-show, Done and re-queueing a no-show ask for confirmation. Each row shows call and finish times, and live position in line replaces the stale wait figure stored at issue time.
- [x] **T10.46 Wait estimate wording** `FE+BE` (A04, A06) — the walk-in result shows "About N min" with its basis ("3 ahead × ~7 min, from 12 recent visits"), or "Estimate unavailable — N ahead". The SMS says the same instead of quoting a made-up number.
- [x] **T10.47 End-of-day panel** `FE` (A08) — the desk shows average consultation time with its sample size (or "unavailable"), waiting / called counts, skipped / no-show counts, and how many finished visits lack timestamps.
- [x] **T10.48 Assistant settings / More / logout** `FE+BE` (A09) — More → Desk settings: rename the desk (`PATCH /auth/profile/ {desk_serial}`), copy the waiting-room TV link, and the clinic's doctors with chamber number, days and hours (and which doctors cannot get tokens yet). Language and logout were already there.

### 10.G Auth & onboarding — `IN PROGRESS` (T10.49, T10.50 done)

- [x] **T10.49 Phone-first sign-in** `FE+BE` (P03–P03f):
  - Sign-in takes "Mobile number or email" (01…, 8801…, +880… with spaces or dashes, Bangla digits accepted); an unknown number opens Create account with it filled in.
  - Registration requires a real mobile number; email is optional. The backend no longer invents placeholder `+88017…` numbers for email-only sign-ups (they could belong to a real person and block their sign-up).
  - 6-box code entry: paste, autofill (`one-time-code`), backspace/arrow keys, auto-verify when complete.
  - Separate states: incomplete ("Enter all 6 digits"), mismatch (attempts left; boxes cleared), expired and too many attempts (boxes locked, "Send a new code").
- [x] **T10.50 Consent** `FE+BE` (P03b, P03g):
  - Public `/terms` page (version `2026-12`). **The wording is a draft and needs legal review before launch.**
  - Registration has a required consent checkbox; the backend refuses sign-up without `accept_terms`.
  - Accounts that have not accepted the current version (all accounts created before this change, or after a version bump) see an "Accept and continue" screen before any page, with Sign out as the alternative (`POST /auth/consent/`).
- [ ] **T10.51 Intro / landing** `FE` (P01–P02) — optional on web.
- [x] **T10.52 Staff approval by an administrator** `FE+BE` (decision 2026-12-04):
  - Doctors: Django admin → Doctor profiles → "Approve selected doctors (BM&DC registration checked)" / "Revoke verification". Records `verified_at` / `verified_by` (migration `doctors/0002`).
  - Clinic assistants: sign-up now requires choosing their clinic (public `GET /clinics/public/`, name + branch only); the desk starts inactive. Django admin → Clinic assistant profiles → "Approve selected assistants" / "Deactivate". Records `approved_at` / `approved_by` (migration `clinics/0002`).
  - Approval sends an in-app notice and an email. Pending doctors and assistants see a "waiting for approval" card with **Check again**, which reloads their profile and notices.
  - Not done: clinic-side approval (clinics confirming their own staff) and linking doctors to clinics outside Django admin.

### 10.H Backend — missing APIs, models and bugs — `COMPLETED` ✅

- [x] **T10.60 Family members API + UI** `FE+BE` (P06, FAM) — backend `/api/v1/patients/family-members/` (CRUD scoped to the patient, the 8-profile limit returns 400):
  - Deleting a profile that still has records is refused (409 `PROFILE_HAS_RECORDS`, listing the linked records), because every health record points at its family member with `SET_NULL` and would silently become the parent's own data.
  - New `/patient/family` page (add, edit, remove, "view their health").
  - A **Viewing: [me / family member]** switcher under the patient nav, remembered per account. Home, Records, Medications, Alerts, uploads, logging and the QR pass all follow it, and the page remounts so every fetch is for that person.
  - Booking has "Who is this appointment for?"; appointments now store `family_member` (ownership-checked).
- [x] **T10.61 Notifications** `FE+BE` (P32):
  - `Notification` model (migration `notifications/0001`) and `/api/v1/notifications/` (latest 50 + `unread_count`, `{id}/read/`, `read-all/`), scoped to the signed-in user.
  - Created automatically for the patient on: a new prescription, a danger alert, a document finishing or failing, a doctor opening a QR share, a serial token, and follow-up reminders. Family-member events name the person.
  - Header bell with unread badge and a panel; clicking a notice opens the related page. It polls every 60 s while the tab is visible.
  - Not done: real-time push (websocket) and notices for doctors and assistants (T10.102).
- [x] **T10.62 Follow-ups** `FE+BE` (P23, D12):
  - backend `follow_ups` service: the latest prescription per doctor and person with a `follow_up_date`, fulfilled once that person is seen by that doctor after the prescription; a booking counts only if strictly after the prescription day;
  - backend endpoints `GET /appointments/follow-ups/` (patient) and `GET /doctor/follow-ups/?within_days=7` (doctor; includes the patient's phone);
  - UI: a "Follow-ups your doctors asked for" section on Appointments (overdue / due soon / upcoming, notes, "Book follow-up" pre-filled with the doctor, clinic, date and person), and "Follow-ups due" on the doctor dashboard with call links.
  - The escalation reminders themselves (2.5 months / 1 week / due) are still sent by the existing `FollowUpReminder` task.
- [x] **T10.63 Report share links** `FE+BE` (P30) — "Share" on each monthly report creates a temporary link (1, 3 or 7 days) that anyone holding it can open; the dialog says so plainly.
  - The token is shown once and stored only as a SHA-256 hash (`ReportShareLink`, migration `reports/0005`). `GET /api/v1/public/reports/<token>/` serves the PDF with `no-store` and `noindex`; expired, revoked or unknown links all return the same 404.
  - The patient sees each link's expiry and how many times it was opened, can revoke it, and gets a notice the first time it is opened. APIs `GET/POST /reports/{id}/share-links/`, `POST /reports/share-links/{id}/revoke/`.
- [x] **T10.64 Lab orders** `FE+BE` (D07a, D11, FLOW5) — testing happens outside MediVault; no lab is booked.
  - `LabOrder` (migration `prescriptions/0003`): ORDERED → RESULT_LINKED → REVIEWED (or CANCELLED). A doctor can order only while the patient's pass is active (consultation tab **Lab tests**).
  - The patient sees "Tests your doctor asked for" on Records and attaches one of their records as the result (can detach until reviewed). Attaching shares only that record, and only with the ordering doctor.
  - Doctor **Lab results** page (`/doctor/lab-results`): new / waiting / reviewed, extracted values with reference ranges, "Open the original", "Mark reviewed" with an optional note. It warns when the attached report is dated before the order.
  - Notices both ways (order, result attached, reviewed). APIs `GET/POST /doctor/lab-orders/`, `GET /doctor/lab-orders/{id}/` + `review/` + `cancel/`, `GET /lab-orders/`, `POST /lab-orders/{id}/attach/` + `detach/`.
- [x] **T10.65 Doctor patient registry** `FE+BE` (D02) — `/doctor/patients`: only people the doctor has seen (completed queue visits or appointments), prescribed for, or who share with them now; search by name or phone (4+ digits), filters All / Sharing now / Seen before; one row per person (family profiles separate). History page: the doctor's own prescriptions (PDF) and chamber visits; other records still need a pass. APIs `GET /doctor/patients/`, `GET /doctor/patients/{id}/history/?family_member_id=`.
- [x] **T10.66 Doctor-built patient report** `FE+BE` (D13) — consultation tab **Report**: a PDF for a chosen period (at most 1 year) with only what the active pass shares: readings (last 90 days at most), confirmed medicines, shared records with their values, and the doctor's own prescriptions. Requires an active pass and is written to the patient's access log. API `POST /doctor/patients/{id}/report/`.
- [x] **T10.67 Assistant APIs** `FE+BE` (A02, A03, A09):
  - one active token per patient/doctor/day; patient lookup by phone (earlier);
  - **Appointments** (`/assistant/appointments`, `GET /assistant/queue/appointments/?date=`): bookings at the clinic for a day with who it is for, doctor, time, phone and check-in state; search, filters (not checked in / in queue / seen) and **one-step check-in** that issues the token linked to the booking;
  - **Patients** (`/assistant/patients`, `GET /assistant/queue/patients/?q=`): people with a token or booking at this clinic — last visit, visits, next booking; no health data;
  - also: a person can no longer book the same doctor twice on the same day.
- [x] **T10.68 Honest wait estimate** `BE` — `wait_estimate()` returns `minutes` (null when there are no completed visits), `patients_ahead`, `per_patient_minutes`, `samples` and `basis` (TODAY / LAST_30_DAYS / NONE). It is in the assign-token response as `wait_estimate`.
- [x] **T10.69 Consent fields** `BE` — `terms_accepted_at` and `terms_version` on `User` (migration `accounts/0003`); `CURRENT_TERMS_VERSION` in `apps/accounts/terms.py`; the profile returns `terms_accepted` and `terms_version_current`.
- [x] **T10.70 Token message preview / resend** `FE+BE` (A07) — each queue row on the desk shows the message status ("Message sent (delivery not confirmed)", "Message failed", "No email — tell them in person"). Clicking it shows the exact text that was emailed, with "Send again". The status is stored on the queue entry (migration `appointments/0003`). API `GET/POST /assistant/queue/{id}/message/`.
- [x] **T10.71 Private data export** `FE+BE` (P34) — "Download my data" on the Privacy page: a ZIP with `data.json` (account, health and family profiles, readings, alerts, medicines and dose log, records with values, prescriptions, lab orders, appointments, tokens, reports, sharing passes and access log, Ask AI conversations, notices), the original record files, the monthly report PDFs, and a README. It contains only the account's own data and never another person's. The patient is notified. Patients only; API `GET /auth/export/`.
- [x] **T10.72 Unverified doctors** `BE` — assign-token refuses a doctor whose BM&DC registration is not verified (400 `DOCTOR_NOT_VERIFIED`); the desk UI already hid them.
- [x] **T10.73 Alert audit** `FE+BE` — `acknowledged_at` / `acknowledged_by` on `DangerAlert` (migration `health_logs/0002`); the first acknowledgement is kept if repeated; the alert history shows "Seen <time> by <name>".
- [x] **T10.74 Upload date timezone bug** `BE` — uploads without a date now use the Dhaka calendar day (`timezone.localdate()`), not UTC; tested at 03:30 Dhaka.
- [x] **T10.75 Family scoping on list endpoints** `BE` (FAM-5) — new `scope_to_profile()`: patient lists (vitals, symptoms, danger alerts, medications list and today, documents list and timeline) default to the account holder's own records; `?family_member_id=<id>` shows one profile and `all` shows everyone. Single-record actions (acknowledge, review) still reach any profile on the account, and doctors' shared views are unaffected. Pre-visit summaries use only that person's readings.
- [x] **T10.76 Doctor sees booked appointments and pre-visit answers** `FE+BE` (D01, D05) — the chamber shows "Booked for today", with time, clinic and status; each row expands to the patient's pre-visit answers and the labelled summary. Backend: the appointment list now includes `patient_name` / `family_member_name`. Full records and prescribing still need the QR pass.
- [x] **T10.77 Adherence with denominators** `FE+BE` — today's card shows "x of y doses taken today". Reports show "x of y scheduled doses taken (z%)" and explain that unlogged doses count as not taken. Backend: `doses_taken` / `doses_scheduled` on `MonthlyHealthReport` (migration `reports/0004`), also in the PDF text.
- [x] **T10.78 Change reminder times for confirmed medicines** `FE+BE` (P21c) — `POST /medications/{id}/reminders/ {"reminder_times": [...]}` (409 if the medicine is not confirmed; `[]` turns reminders off). Old reminders are switched off rather than deleted, so the dose history keeps its slots. The medicine page has "Change times" / "Turn off reminders".
- [x] **T10.79 Patient files were public media URLs** `BE` (security) — originals were linked as `/media/patient_documents/...` with guessable filenames. Development served them to anyone; production didn't serve them at all, so "View original" was broken; a doctor whose share had ended could keep the link.
  - Fixed: new `GET /documents/{id}/file/`, which checks the owner or an active share, writes doctor opens to the audit trail, and sends `no-store`.
  - Fixed: `file_url` and `pdf_url` point at authenticated endpoints; Django no longer serves `/media/`, and nginx returns 404 for it.
  - Fixed: both frontends fetch the file with the user's token.
- [x] **T10.84 Email-only verification** `FE+BE` (decision 2026-12-04: no SMS gateway for now):
  - Email is required at sign-up; codes always go to the account's email, including when signing in with the mobile number. The response never reveals the address.
  - Accounts with no email (e.g. created at a clinic desk) get a clear "no email address" message (409 `NO_EMAIL_ON_ACCOUNT`) instead of a fake "sent"; a failed email returns 503 `CODE_NOT_SENT`.
  - SMS is never reported as sent outside development; walk-in token messages say "No email on file, so no message was sent" for phone-only patients.
  - The clinic desk can add an optional email when registering a **new** walk-in patient so they can sign in later (existing accounts are never changed from the desk).
  - An SMS provider can be added later if wanted (not planned).

### 10.I Mobile app — after the web app — `DEFERRED`

- [ ] **T10.80 Mobile navigation** — 5-tab bottom bar per role (01 Design System), 393 px layouts, 48 px touch targets, safe areas.
- [ ] **T10.81 Camera capture** (P14, G03) — preview, retake / crop / rotate, page order, camera-permission states.
- [ ] **T10.82 Native patterns** — bottom sheets, push notifications for dose reminders and danger alerts.
- [ ] **T10.83 Offline-first states** (07 Components and States).

### 10.J Tooling & quality — `COMPLETED` ✅

- [x] **T10.90 Lint** — ESLint 9 (flat config `frontend/eslint.config.js`: recommended + typescript-eslint + react-hooks); `npm run lint` fails on any warning, and CI runs it.
  - Fixed all 50 findings properly (no blanket disables): API types now match what the serializers return (`GlucoseLog.reading_type`, `ServerAssessment`, `TodayDose`, typed `getRange`), and error handling goes through one helper (`apiErrorInfo`).
  - **Bug found by the typing:** the home dashboard read `context` on the latest glucose reading, which the API never returns. Every latest reading was judged against **fasting** limits (a normal 6.5 mmol/L after-meal reading showed as high) and the context badge was empty. It now uses `reading_type` and shows "2 h after meal" etc.
  - The doctor chamber page had no `<main>` landmark; added.
- [x] **T10.91 Bundle size** — every page loads on first use (`React.lazy` in `routes/AppRoutes.tsx`); the shell keeps its header and navigation while a page loads.
  - First load is now ~350 kB of app code + 48 kB of icons (was one 1.4 MB file). Charts (375 kB) load only for patients, the QR decoder only in the doctor's chamber, the Markdown renderer only on Ask AI. Tiny chunks are merged (`vite.config.ts`).
  - After sign-in, the rest of that role's pages download in the background, so moving between screens stays instant.
  - After a new deploy, a page whose old file is gone reloads the app once (not when offline, at most once a minute); a failed background download never reloads.
- [x] **T10.92 Frontend tests** — Playwright smoke suite in `frontend/e2e/` (`npm run test:e2e`, 13 tests, ~50 s), also run in CI (new `e2e` job; report uploaded on failure).
  - Covers: sign-in (redirect when signed out, phone + emailed code, wrong code refused, unknown number offered registration); patient (glucose judged for its context — guards the step-16 fix, dose taken, lab report values, family view shows only that person's records, trends); QR pass → doctor unlocks and confirms identity → brief and shared records → prescription reviewed and signed → patient receives the medicine; walk-in token → doctor calls → waiting-room screen → patient entered → finished → desk counts them seen.
  - Playwright starts a **throwaway backend** (`backend/scripts/e2e_server.py`, port 8100: fresh SQLite + media in `frontend/e2e/.data/`, AI keys blank, email to memory, login codes logged for the tests; refuses any folder it did not create) and a production build on port 5180. It never reuses a running server, so the dev servers on 8000/3000 and real data are untouched. `MEDIVAULT_API_HOST` lets the Vite proxy point elsewhere (default `localhost:8000`).
  - Browser: bundled Chromium, or `PW_CHANNEL=msedge`. How to run: README → Tests.
- [x] **T10.93 CI** — `actions/checkout@v5`, `setup-python@v6`, `setup-node@v5` (Node 24 runtimes); the frontend job builds on Node 24 and runs the lint step before the build.
- [x] **T10.94 React Router v7** — upgraded to `react-router-dom` 7.18.7 instead of only opting into the flags: v6 had high-severity advisories (open redirect, ReDoS) fixed only in v7, and both flags are v7's defaults. No code changes were needed beyond that.
  - Also `vite` 5 → 6.4.6 (esbuild dev-server advisory). `npm audit`: 0 vulnerabilities.

### 10.K Extra features (added 2026-12-10) — `NOT STARTED`

- [x] **T10.100 Account deletion** `FE+BE` (P34) — a patient can delete their account from the Privacy page (patients only; staff keep the "contact support" line).
  - Flow: the section lists what is removed and what is kept, and offers "Download my data" above it. "Delete my account…" emails a 6-digit code (`POST /auth/delete-account/code/`, a separate `delete-account:<email>` code, so a sign-in code cannot confirm it). Entering it (`POST /auth/delete-account/ {otp_code}`) locks the account. The person is signed out on every device (refresh tokens blacklisted, access tokens refused with `account_pending_deletion`, password login and websockets refused), sharing passes end, and the login page shows the deletion date.
  - 14-day grace (user decision): signing in with a code before the date cancels the deletion, with a notice and a "Welcome back" message. Reminders, follow-up reminders and monthly reports skip locked accounts.
  - Purge (`apps/accounts/deletion.py`, daily beat 03:30 `purge_due_account_deletions`, or `manage.py purge_deleted_accounts [--dry-run]`): readings, symptoms, alerts, range overrides, medicines and reminders, appointments, documents and their files (and search index), monthly reports, prescription PDFs, AI conversations, notices and codes are deleted. Family profiles and the health profile are cleared.
  - Kept, de-identified (user decision): prescriptions, lab orders, queue history and the access log stay in doctors' records as "Deleted account". Name, email and date of birth are wiped, the phone is replaced so the number can register again, and the password is made unusable.
  - DB: migrations `accounts.0004_account_deletion` and `notifications.0004_account_deletion_kind` applied to the dev database after a backup (`backups/db.sqlite3.before-step21-20261211-060443`, md5 `ac0639817eba…`; after: `4928b1452dfd…`). `backups/` is git-ignored.
  - Open: the lawyer should confirm the retention rule and the 14-day grace, and the Terms/Privacy text should describe them.
- [x] **T10.101 Compare reports** `FE` (P19a) — `/patient/records/compare`, opened from the timeline, the records list ("Compare reports") and a lab report's page ("Compare with another report", which picks that report first).
  - Lists the viewed person's read lab reports that have test results (date and where it came from, clinic, number of tests, checked by you or not). The two newest are picked by default; picking a third replaces the earlier pick. The choice is kept in the address (`?a=&b=`).
  - For each test in both reports: both values with units, the change (later minus earlier, same decimals), and "Higher / Lower / No change" in neutral wording (no good/bad colours). Shows "outside range (per report)" when the report flagged it, and the reference range, or "Not provided by source".
  - Notes: units differ (no change shown, never converted); a value that is not a plain number (e.g. "< 0.5"); reference ranges differ (each range shown with its value); same date on both; one or both reports not checked yet. Tests in only one report are listed by name. Footer: not a medical assessment.
  - Matching (`components/patient/reportCompare.ts`): case, punctuation, word order, "serum"/"plasma" ignored, plus common short forms (FBS, RBS, HbA1c, HDL/LDL, TG, Hb, SGPT/ALT, SGOT/AST). Anything else is listed under "only in one report" instead of guessed.
  - Not done: the design's per-test chart across many reports (the Trends page covers home readings; this compares two reports).
- [ ] **T10.102 Staff notices & real-time updates** `FE+BE` — bring the notification bell to doctors (lab results attached, follow-ups due) and assistants, and deliver notices over the existing websocket instead of checking every 60 seconds.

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
| 2026-11-29 | 10 | T10.25, T10.29, T10.30 | Step 4: semantic color ramps + Design.md §1/§3 rewritten; patient Appointments (directory, booking with validation, cancel, 3-question pre-visit intake) and Monthly reports (generate, labelled summary, PDF); backend: `/clinics/directory/`, booking rules, intake lists unconfirmed medicines separately, report `narrative_source` (migration reports/0003); backend 1263 passed | Claude Code |
| 2026-12-04 | 10 | T10.31, T10.76, T10.77 (+T10.32/T10.34 partial) | Step 5: danger alert history & proposed thresholds; reading time on every vitals entry + glucose notes + symptom logging (future/over-a-year times refused server-side); record search, type filter & delete; doctor chamber shows today's booked patients with pre-visit answers; adherence shown as "x of y doses" (migration reports/0004); backend 1267 passed | Claude Code |
| 2026-12-04 | 10 | T10.27, T10.43, T10.45–T10.47, T10.68 (+T10.67 partial) | Step 6: queue No-show / Undo call / Return to queue with confirmations (desk and doctor; new doctor endpoints); honest wait estimate with basis or "unavailable" (UI + SMS); one active token per patient/doctor/day; end-of-day detail; medication details page with 30-day "x of y" adherence and dose log (`/medications/{id}/history/`); fixed dose actions recording the click time instead of the slot time; backend 1272 passed | Claude Code |
| 2026-12-04 | 10 | T10.38, T10.40, T10.41, T10.44, T10.79 (+T10.67 partial) | Step 7: doctor dashboard (`/doctor`, chamber at `/doctor/chamber`); consultation workspace (shared records + original file + past prescriptions); review-before-signing with spelled-out outcomes; phone-first walk-in with masked lookup and family profile choice (`/assistant/queue/patients/lookup/`); SECURITY: patient files no longer public `/media/` URLs — authenticated `/documents/{id}/file/` with audit, PDF links repointed; backend 1275 passed | Claude Code |
| 2026-12-04 | 10 | T10.60, T10.62, T10.75 | Step 8: family profiles (API with safe delete, Family page, "Viewing" switcher driving Home/Records/Medications/Alerts/uploads/QR/booking); patient lists default to own profile (`scope_to_profile`); follow-up tracking for patients (book pre-filled) and doctors (due list); appointments store the family member; pre-visit summaries scoped to that person; backend 1284 passed | Claude Code |
| 2026-12-04 | 10 | T10.49, T10.50, T10.61, T10.69, T10.78 (+T10.84 opened) | Step 9: in-app notifications (model, signals, API, header bell); terms consent (fields, `/auth/consent/`, `/terms`, required checkbox, gate for existing accounts); phone-first sign-in with required mobile number (no more placeholder numbers) and 6-box code entry with distinct error states; reminder-time editing for confirmed medicines; SMS/OTP no longer logged or faked outside `DEBUG`; backend 1287 passed; browser QA 32/32 | Claude Code |
| 2026-12-04 | 10 | T10.34, T10.72, T10.73, T10.74 | Step 10: record page with Structured / Original / Details tabs, staged processing, side-by-side review with unsaved-changes guard, "Record saved" provenance, delete with consequences; details before upload kept over AI guesses (`document_date_source`, `confirmed_at`, migration documents/0003); medical timeline; unverified doctors refused tokens; alert acknowledgement audit (migration health_logs/0002); Dhaka upload date; dialogs now announce as dialogs and take focus; backend 1291 passed; browser QA 29/29 | Claude Code |
| 2026-12-04 | 10 | T10.52, T10.84, T10.95 (+T10.50 text) | Step 11 (product decisions): email-only verification (email required, phone sign-in emails the code, honest no-email/not-sent states, optional email at the desk); general alert ranges with doctor-adjusted personal ranges during a visit (bounded, emergency levels only more sensitive, audited, patient notified; migration health_logs/0003); staff approval by an administrator in Django admin with audit and notices, assistant sign-up picks a clinic (migrations doctors/0002, clinics/0002, notifications/0002); demo Terms & Privacy for legal review (`docs/legal/terms-and-privacy-draft.md`, `/terms`); backend 1298 passed; browser QA 23/23 | Claude Code |
| 2026-12-04 | 10 | T10.35, T10.36, T10.37 | Step 12: Ask AI rebuilt (history, record/general/explain-a-record modes, numbered sources, per-person context; fixed silently broken AI context and family mixing; migration ai_services/0002); per-record QR pass picker and sharing history with who-viewed-what (doctor IP no longer exposed to patients); profile editing, Privacy and Help pages; backend 1302 passed; browser QA 28/28 | Claude Code |
| 2026-12-04 | 10 | T10.28, T10.32, T10.33 | Step 13: honest medicine supply (untracked until entered; set / refill / stop; run-out date; refill-soon list; migration medications/0003); heart rate as its own entry and notes on BP/weight (migration health_logs/0004); Trends page with ranges, gaps, warning lines and every reading with its source; patient screens complete; backend 1304 passed; browser QA 16/16 | Claude Code |
| 2026-12-05 | 10 | T10.39, T10.48, T10.65, T10.67 | Step 14: webcam QR scanning (BarcodeDetector or jsqr) with validating state and identity/scope confirmation; family passes now show the family member, not the account holder; doctor patient registry and history; assistant appointments with one-step check-in, clinic patient registry, desk settings; duplicate same-day bookings refused; doctor and assistant screens complete; backend 1308 passed; browser QA 21/21 (real decode via fake camera) | Claude Code |
| 2026-12-05 | 10 | T10.63, T10.64, T10.66, T10.70, T10.71 | Step 15: lab orders end to end (doctor orders during consultation, patient attaches a record, doctor reviews on the new Lab results page; notices both ways; older-result warning); doctor-built patient report PDF limited to the pass; temporary report share links (hashed token, expiry, view count, revoke); patient data export ZIP; token message preview and resend with stored status; migrations appointments/0003, notifications/0003, prescriptions/0003, reports/0005; Section 10.H complete; backend 1313 passed; browser QA 19/19 | Claude Code |
| 2026-12-10 | 10 | T10.90, T10.91, T10.93, T10.94 (+T10.100–T10.102 added) | Step 16: ESLint 9 with zero findings (50 fixed with real types); fixed the home dashboard judging every latest glucose reading as fasting; pages load on demand (first load ~350 kB instead of 1.4 MB) with background prefetch per role and a safe reload after deploys; React Router v7 and Vite 6 (npm audit 0); CI on Node 24 with a lint step; added tasks for account deletion, report comparison and staff notices; backend suite passed; browser QA 22/22 | Claude Code |
| 2026-12-10 | 10 | T10.92 | Step 17: Playwright smoke suite in the repo (13 tests: sign-in, patient screens, QR → brief → signed prescription → patient, walk-in → call → TV → finish) with its own throwaway backend on :8100 and build on :5180; CI job added; checked that it catches the step-16 glucose bug if reintroduced; 3 consecutive local runs green (Edge); real database unchanged | Claude Code |
| 2026-12-11 | 10 | T10.26 (part 1) | Step 18: translation layer (`src/i18n`, English text as key, placeholders, lazy-loaded Bangla dictionaries); all ~1,680 UI strings routed through `t()` with API values kept English; Bangla for shell, sign-in, common pages and every patient screen (clinical guidance needs native clinical review); dates in Bangla month names; `npm run i18n:check` in CI; fixed: plural/possessive English fragments, unlinked labels in the Log-reading dialog; backend: queue WebSocket updates with UUID/datetime values were dropped (now converted; test added); backend 1314 passed; e2e 13/13; Bangla browser QA desktop + mobile | Claude Code |
| 2026-12-11 | 10 | T10.26 (part 3) | Step 20: server text in Bangla (`tr()` + `apps/common/locale/bn.json`, 385 entries; `LocaleMiddleware` + `Accept-Language` from the web app; DRF built-ins via exception handler): API errors, queue errors, alert-engine guidance and danger instructions, brief template summary (cache per language), interaction note, TV "Chamber 1"; notifications written in the recipient's saved language; account language adopted at sign-in (signed-out choice wins) and set at registration; dose labels "Custom Dose"/"Dose at …"; catalogue test; backend 1321 passed; e2e 15/15 (2 new language tests) | Claude Code |
| 2026-12-11 | 10 | T10.26 (part 2) | Step 19: Bangla for every doctor, assistant and waiting-room screen (1,724/1,724 strings; CI check now `--strict`); shared labels for gender, relationship, weekdays, document and finding types, alert-range fields; TV clock/date and chamber state follow the language; accessible names on prescription-writer and walk-in fields; e2e 13/13; Bangla browser QA (token issue, QR unlock, all workspace tabs, prescription sign, TV) desktop + mobile with no errors or overflow | Claude Code |
| 2026-12-11 | 10 | T10.100 | Step 21: patient account deletion. Privacy page section and emailed-code confirmation; account locked at once (all sessions, shares, websockets and scheduled jobs) and purged after 14 days unless the person signs in again; the patient's own data and files deleted; prescriptions, lab orders, queue history and access log kept as "Deleted account". Daily purge job and command; OTP errors return a `code` so the web app no longer matches English text; Bangla 1,746/1,746 and 402 server entries; each test starts with an empty cache (the anonymous rate limit was leaking across tests); dev DB backed up then migrated; backend 1327 passed; e2e 16/16 (new deletion test) | Claude Code |
| 2026-12-12 | 10 | T10.101 | Step 22: compare two lab reports (P19a) from the timeline, records list or a report; same tests side by side with change and neutral direction; notes for different units (never converted), non-numeric values, different reference ranges (shown per value), same date, unchecked reports; tests in only one report listed; name matching with common short forms; Bangla 1,779/1,779; e2e 17/17 (new compare test with a second seeded lab report); frontend only, backend unchanged | Claude Code |

---

> [!IMPORTANT]
> **Tracking Protocol:** When implementing tasks, open this file, replace `- [ ]` with `- [x]`, update the progress counter at the top, and log the completed task with timestamp in the Change Log above.
