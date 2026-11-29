---
name: implement-task
description: Implement a selected CineX task from a brief or specification, clarify unresolved decisions before editing, and verify completion against its acceptance criteria and Definition of Done.
---

# Implement a CineX task

1. **Understand context.** Read `AGENTS.md` and inspect `git status`. Find the selected task in `docs/planning/tasks/` or use the specification supplied by the user. Read its dependencies and requirements, the applicable parts of `docs/requirements.md` including the Definition of Done (DoD), and the relevant architecture documents and ADRs. Inspect the affected source, tests, and schema or migrations where applicable. List every applicable requirement, acceptance criterion, and DoD item.
2. **Clarify before implementation.** Resolve questions from the repository and task specification first. If the task, requirements, business rules, technical decisions, or implementation context are still missing, ambiguous, or conflicting, ask the user focused questions. Continue read-only investigation while waiting. Begin edits only after the user resolves the outstanding questions. Do not fill gaps with assumptions.
3. **Implement.** Make the smallest complete change that follows CineX's architecture and conventions. Preserve unrelated changes. Add or update relevant tests, migrations, and documentation as applicable.
4. **Verify.** Check every requirement, acceptance criterion, and DoD item against concrete evidence. Run relevant tests, checks, and builds when the user requests verification, as required by `AGENTS.md`. Use an isolated test database for database-backed checks. Fix issues within scope and rerun affected checks. Record the commands and actual results, including why any applicable check did not run. Mark the task complete and update its status only when evidence supports every applicable requirement, acceptance criterion, and DoD item.
5. **Report.** Use the four headings below. Write “None” for empty sections.

- **Completed** — What was implemented.
- **Verification** — What was checked, the commands and observed results, and what could not be verified.
- **Incomplete** — Each unfinished requirement, acceptance criterion, or DoD item and why it remains open.
- **Blockers** — Remaining issues or dependencies that prevent progress or verification.
