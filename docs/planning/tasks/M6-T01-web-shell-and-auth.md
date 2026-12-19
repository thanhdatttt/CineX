# M6-T01 — Build the web app shell and account access

**Objective.** Replace the Vite starter screen with the CineX shell and let users register, sign in, and sign out.

**Requirements references.** [Frontend requirements](../../requirements.md#13-frontend-requirements), [API design](../../architecture/api-design.md), and [Cinematic Prestige](../../UI_reference/cinematic_prestige/DESIGN.md).

**Dependencies.** M0-T01, M1-T02.

**Files/modules affected.** React app shell, shared layout and styles, auth routes, and API client.

**Implementation steps.** Apply the design's typography, colors, layout, and shared component styles. Add responsive navigation and accessible registration and login forms. Use CineX auth endpoints for registration, login, refresh, and logout. Use the server's current-user response for role-aware navigation and handle unauthenticated and forbidden responses. Validate and normalize input before submission.

**Acceptance criteria.** Valid registration leads to sign-in without disclosing existing accounts. Invalid input shows actionable field errors before submission. Users can sign in, refresh their session, and sign out, and rejected sessions lead to sign-in. Navigation reflects the current role, API authorization is enforced, and auth credentials are kept out of persistent browser storage.

**Implementation evidence (2026-12-19).** Playwright drove Chromium through the desktop account flow against NestJS, disposable PostgreSQL 18 with the committed migrations, and Redis 7. The API returned the same registration acknowledgement for a new and an existing email, including a normalized Unicode address. The run verified sign-in, the current user response, customer denial on an admin endpoint, refresh token rotation, and refresh rejection after logout. Browser scenarios with controlled API responses also verified keyboard focus, input errors before submission, mobile admin and staff navigation, rejected refresh, empty browser credential storage, and the login redirect after reload. The web build and lint passed.

The five account endpoints required by this task are connected. The password recovery screen displays an unavailable state and sends no request while the reset API is absent. Admin and staff landing pages link back to the account screen while their feature UIs are tracked under M6-T06 and M6-T07.
