# MediVault — UI/UX Design System & Specification Document

> **Design Asset Source:** Figma Exported Vector Specifications (`/Designs/*.svg`)  
> **Platform Targets:** Web Prototype (React 18 + Tailwind CSS), Native Mobile (Flutter / React Native)  
> **Target Audience:** Patients, Doctors, and Clinic Chamber Assistants in Bangladesh

---

## 1. Design System Overview

The MediVault visual language is engineered specifically for clinical clarity, accessibility under high-stress medical conditions, and rapid visual comprehension by non-technical patients and busy healthcare providers.

### 1.1 Color Palette

The color system comes from `Designs/01 Design System.svg` ("Color / semantic tokens"). The same values are in `frontend/tailwind.config.js` (as `medivault-*`) and in `frontend/src/index.css`. If they ever disagree, the SVG wins.

| Token | Hex | Tailwind | Use |
|---|---|---|---|
| `primary` | `#087E8B` | `medivault-primary` (also `teal-600`) | Primary actions, active navigation, brand |
| `primaryDark` | `#075E68` | `medivault-primaryDark` (also `teal-700`) | Pressed states, small teal text on light backgrounds |
| `navy` | `#16324F` | `medivault-navy` | Headings, hero backgrounds |
| `background` | `#F6F9FB` | `medivault-background` | App canvas |
| `surface` | `#FFFFFF` | `medivault-surface` | Cards, dialogs |
| `text` | `#172B3A` | `medivault-text` (also `slate-900`) | Body text |
| `secondary` | `#617486` | `medivault-secondary` (also `slate-500`) | Secondary text, units, timestamps |
| `border` | `#E2EAF0` | `medivault-border` (also `slate-200`) | Borders, dividers |
| `success` | `#16865C` | `medivault-success` (also `emerald-600`) | Normal range, taken, confirmed |
| `warning` | `#B7791F` | `medivault-warning` (also `amber-600`) | Elevated values, pending review, refill soon. Warning body copy uses the `text` token. |
| `danger` | `#C53D43` | `medivault-danger` (also `rose-600` / `red-600`) | Critical and destructive states only (danger alerts, revoke, logout with active shares) |
| `info` | `#2878B5` | `medivault-info` (also `sky-600` / `blue-600`) | Informational notices, "not a safety confirmation" messages |
| `disabled` | `#EDF1F4` | `medivault-disabled` (also `slate-100`) | Disabled fills |
| `disabledText` | `#7B8B98` | `medivault-disabledText` (also `slate-400`) | Disabled text |

Rules from the design:
- Red is reserved for critical and destructive states. Non-critical validation uses an amber border.
- In Tailwind, shades 500–900 of `rose`/`red`, `amber`, `emerald`/`green`, `sky`/`blue` and `teal` are remapped to these tokens. Shades 50–400 stay as Tailwind's light tints for backgrounds and borders.
- New code should prefer the `medivault-*` names.

---

### 1.2 Typography Hierarchy

Fonts: **Inter** for Latin text and **Noto Sans Bengali** for Bangla, with English used for units. All sizes use a 1.45 line height. The smallest size is **11 px**.

| Tailwind class | Size / weight | Use |
|---|---|---|
| `text-display` | 32 px / 650 | Hero greeting |
| `text-page-title` | 24 px / 650 | Page titles |
| `text-section` | 18 px / 600 | Section headings |
| `text-card-title` | 16 px / 600 | Card titles |
| `text-body` | 14 px / 400 | Body text |
| `text-secondary` | 13 px / 400 | Secondary text |
| `text-label` | 12 px / 600 | Form labels, buttons in dense UI |
| `text-caption` | 11 px / 400 | Captions, badges (minimum size) |
| `text-numeric` | 28 px / 600 | Health numbers, always with explicit units and timestamps |
| `text-critical` | 20 px / 700 | Critical messages (the only 700 weight) |

---

### 1.3 Spacing, Borders & Elevation

- **Spacing:** 8 pt foundation — 8 / 16 / 24 / 32 / 48 px. Surfaces use 16 px padding.
- **Radii:** cards and surfaces 12–16 px (`rounded-card` = 16 px); pills and avatars `rounded-full`.
- **Touch targets:** 48 px by default, 44 px minimum (`min-h-touch` = 44 px).
- **Focus:** a visible 2 px `primary` outline on every focusable element (`:focus-visible` in `index.css`).
- **Icons:** one Lucide line-icon family; 20 px in navigation, 24 px for actions.
- **Elevation:** subtle shadows only on dialogs, toasts and the hero; cards rely on borders.

---

## 2. Screen Inventory & Architecture

Based on Figma Design exports:
- `00 Cover and Product Overview.svg`
- `02 Authentication and Onboarding.svg`
- `03 Patient App.svg`
- `04 Doctor App.svg`
- `05 Clinic Assistant App.svg`
- `06 Shared Workflows.svg`
- `07 Components and States.svg`
- `08 Flow Specifications.svg`
- `09 Feature Coverage Audit.svg`

```mermaid
graph TD
    subgraph Auth_Module [02 Authentication]
        SCR_A01[Splash & Language Selector]
        SCR_A02[Phone Number Entry & OTP]
        SCR_A03[Role Selection Screen]
        SCR_A04[Profile Onboarding Wizard]
    end

    subgraph Patient_Module [03 Patient App]
        SCR_P01[Home Dashboard & Vitals]
        SCR_P02[Daily Health Log Entry Modal]
        SCR_P03[Document Vault & Scanner]
        SCR_P04[Document Detail & OCR Extractor]
        SCR_P05[Medication Schedule & Refills]
        SCR_P06[Ask AI Chat Screen]
        SCR_P07[Monthly Health Report Viewer]
        SCR_P08[Family Member Manager]
        SCR_P09[QR Handshake Generator Modal]
        SCR_P10[Pre-Consultation 3-Q Intake]
    end

    subgraph Doctor_Module [04 Doctor App]
        SCR_D01[Doctor Chamber Dashboard]
        SCR_D02[Live Chamber Queue List]
        SCR_D03[QR Handshake Scanner View]
        SCR_D04[AI Pre-Consultation 10s Brief]
        SCR_D05[Digital Prescription Canvas]
        SCR_D06[Drug Interaction Dialogue]
        SCR_D07[Patient History Timeline]
        SCR_D08[Follow-Up Due Registry]
    end

    subgraph Assistant_Module [05 Assistant App]
        SCR_C01[Today's Chamber Roster]
        SCR_C02[Token Generation & Print Desk]
        SCR_C03[Walk-in Registration Drawer]
        SCR_C04[Queue Controller Board]
        SCR_C05[End-of-Day Chamber Report]
    end
```

---

## 3. Navigation Structures by Application Role

MediVault is built **web app first**; a native mobile app follows.
- The mobile frames in `Designs/` use a 5-tab bottom bar per role.
- The web app (`frontend/src/components/common/AppShell.tsx`) uses the same sections, in a navigation bar under the header that scrolls sideways on narrow screens.
- Only sections that exist are shown; planned sections are listed below with their TODO ids.

### 3.1 Patient

```
┌──────────────────────────────────────────────────────────────┐
│ Header: MediVault · [বাংলা/EN] · Name · Log out              │
│ Nav:    Home · Records · Medications · Ask AI · More         │
├──────────────────────────────────────────────────────────────┤
│                       Active page                            │
└──────────────────────────────────────────────────────────────┘
```

| Section | Route | Contents (design frames) |
|---|---|---|
| Home | `/patient` | Readings and danger alerts, today's doses, consultation QR pass, shortcuts (P05) |
| Records | `/patient/records` | Upload, processing, review and confirm extracted details, document list (P12–P19) |
| Medications | `/patient/medications` | Medicines waiting for review, today's doses, active list with provenance and refills (P20–P21) |
| Ask AI | `/patient/ask` | Questions answered from the patient's own records, with citations and labels (P26–P27) |
| More | `/patient/more` | Profile, language, active sharing with revoke, emergency note, logout (P34) |

Planned: appointments and pre-visit intake (T10.29), monthly reports (T10.30), family profiles (T10.60), notifications (T10.61).

### 3.2 Doctor

| Section | Route | Contents |
|---|---|---|
| Chamber | `/doctor` | Live queue, QR scan → patient brief, prescription writer with interaction check (D04–D10) |
| Prescriptions | `/doctor/prescriptions` | Signed prescriptions with search and PDF (D14) |
| More | `/doctor/more` | Profile, BM&DC and verification status, chambers, language, logout |

Planned: dashboard (T10.38), patient registry (T10.65), follow-up due list (T10.62), lab orders (T10.64).

### 3.3 Clinic assistant

| Section | Route | Contents |
|---|---|---|
| Queue desk | `/assistant` | Today's metrics, walk-in token issue with doctor picker and SMS status, live queue board (A01–A07) |
| TV display | `/display/<clinic_id>` | Public waiting-room screen (opens in a new tab) |
| More | `/assistant/more` | Clinic, desk, language, logout |

Planned: appointments list (T10.67), patient lookup (T10.44).

---

## 4. Key UI Components & Behavioral Specifications

### 4.1 Danger Alert Banner (`DangerBanner.tsx`)
Rendered persistently at the top of the patient dashboard when vitals exceed safety boundaries.

- **Hypoglycemia Alert:**
  - Container: Red fill (`#FEF2F2`), border 1.5px solid `#DC2626`.
  - Icon: Pulsing warning triangle with blood drop glyph.
  - Text: **"Danger: Low Blood Glucose Detected (3.4 mmol/L)"**
  - Subtext: *"Take 15g fast-acting sugar immediately (1/2 cup fruit juice or 3 sugar candies). Recheck in 15 mins."*
  - CTA: `[Emergency Call Doctor / Family]` (direct phone dial link).

### 4.2 Document OCR Processing Card (`DocumentTimelineCard.tsx`)
- **States:**
  - `Uploading`: Progress bar with percentage and cancel icon.
  - `Processing OCR`: Animated shimmer effect with text *"Scanning document and extracting clinical terms..."*.
  - `Completed`: Clean card displaying extracted Doctor Name, Clinic, Date, and pill tags for detected medications (e.g., `Tab. Metformin 500mg`, `Tab. Telmisartan 40mg`).
  - `Failed`: Amber border with *"Text unclear. Tap to retry or review manually."*

### 4.3 QR Consultation Handshake Modal (`QRHandshakeModal.tsx`)
- Displays high-contrast SVG QR code.
- Circular animated countdown timer showing remaining seconds (e.g. `29:45 remaining`).
- Clear text: *"Show this QR to your consulting doctor to grant temporary read-only access to your 90-day clinical record."*
- Real-time status indicator:
  - Yellow: `Waiting for doctor to scan...`
  - Green (Instant change on scan): `Connected with Dr. Nasreen Akhter (Valid for 30m)`

### 4.4 Drug-Drug Interaction Dialogue (`DrugInteractionModal.tsx`)
- Appears automatically if the doctor prescribes a medication that conflicts with active patient drugs.
- **Severity Levels:**
  - `Severe / Contraindicated` (Red): Requires typing an override reason before submission.
  - `Moderate` (Amber): Warning with suggested dose adjustment or monitoring note.
  - `Minor` (Blue): Informational disclaimer.

---

## 5. Responsive Design & Prototype Mapping

For the Phase 2 React.js prototype, the design is structured to be responsive across:
1. **Mobile Web (375px - 430px):** Emulates the Flutter/React Native patient experience with fixed bottom navigation.
2. **Tablet / iPad (768px - 1024px):** Ideal for the Clinic Assistant token desk.
3. **Desktop (1280px+):** Full multi-pane chamber layout for the Doctor Consultation desk and Digital Prescription canvas.

