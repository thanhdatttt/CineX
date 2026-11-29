---
name: verify-task
description: Independently verify task completion against specifications, requirements, acceptance criteria, implementation, and required tests. Use when invoked with /verify-task.
---

## Command Usage

```text
/verify-task <file-name>
```

**Arguments:**
- `<file-name>`: Path to the task specification or task description file.

**Execution rules:**
1. Read the specified file to understand the task requirements and acceptance criteria.
2. Use the file as the primary verification specification.
3. Inspect the repository instructions, implementation, tests, and related documentation for additional context.
4. Verify the task using the six steps below.
5. If the file does not exist or cannot be accessed, report the issue and stop verification.
6. Never modify source code, tests, specifications, or configuration during verification.

**Examples:**

```text
/verify-task docs/tasks/user-authentication.md
/verify-task specs/booking-system.md
/verify-task tasks/TASK-123.md
```

## Verification Workflow

Follow the six steps in order:

1. Understand Scope
2. Extract Requirements
3. Inspect Implementation
4. Execute Tests
5. Evaluate Completion
6. Generate Verification Report

# Verify Task

Follow all six steps in order. Verification must be independent and evidence-based.

**Rules:**
- Keep source code, tests, specifications, and configuration read-only.
- Run only authorized verification commands and safe prerequisite setup.
- Never fix issues during verification. Report them for a separate task.
- Treat completion claims and previous reports as leads, not evidence.

## 1. Understand Scope

- Identify the target, inspected revision or working-tree snapshot, affected modules, and current local changes.
- Find authoritative specifications, repository instructions, acceptance criteria, Definition of Done (DoD), and relevant dependencies.
- Follow references to related documentation and decisions.
- Record missing, conflicting, or ambiguous requirements. Continue verifying independent items.

## 2. Extract Requirements

Create two separate checklists:

1. **Requirements:** All applicable functional and non-functional requirements.
2. **Acceptance Criteria:** All applicable acceptance criteria and DoD items.

For each item, record:
- Unique ID.
- Source location.
- Expected obligation.
- Applicability and reason if excluded.

Split compound requirements into independently verifiable items. Cross-check both lists against their original specifications.

## 3. Inspect Implementation

- Trace every requirement from its entry point through implementation, configuration, persistence, and integrations.
- Inspect relevant error handling, boundary conditions, and non-functional constraints.
- Examine tests for meaningful assertions and actual coverage.
- Identify missing implementations, incomplete wiring, disabled paths, and test gaps.
- Record concrete file paths, line numbers, and evidence.
- Mark anything requiring runtime verification.

A related implementation file or passing test suite alone does not prove a requirement is satisfied.

## 4. Execute Tests

Discover required verification commands from repository instructions, CI workflows, manifests, test configurations, and module documentation.

Identify and execute all applicable:
- Unit and integration tests.
- End-to-end tests.
- Builds and type checks.
- Lint and other required quality gates.

**Execution safety:**
- Inspect commands and hooks for side effects before running them.
- Use read-only checks and isolated environments with disposable data.
- Verify database and service targets before state-changing operations.
- Never modify protected files, use live/shared targets, or expose secrets.
- If a check cannot safely run, record the exact blocker and continue independent checks.

**Execution evidence:**

For every command, record:
- Working directory and command.
- Relevant environment or CI matrix.
- Exit status.
- Passed, failed, skipped, and unexecuted counts.

Check for zero-test runs, filtered tests, skipped suites, and early exits.

External test results are acceptable only when primary logs, inspected revision, command coverage, and environment can be independently verified.

Investigate failures using output, test code, and configuration. Retain initial and rerun results. Distinguish confirmed failures from environment or prerequisite blockers.

## 5. Evaluate Completion

Evaluate every checklist item independently.

**Requirement statuses:**
- VERIFIED
- MISSING
- PARTIAL
- INCORRECT
- UNVERIFIED

**Acceptance criteria statuses:**
- SATISFIED
- PARTIALLY SATISFIED
- NOT SATISFIED
- UNABLE TO VERIFY

Every conclusion must have supporting evidence. Use UNVERIFIED when evidence is insufficient; never assume success.

Consolidate findings by root cause and cross-reference affected checklist IDs and failed checks. Explicitly state when the root cause is unknown.

Verify that the starting source, tests, specifications, and configuration remain unchanged.

**Overall verdict (apply in this order):**

1. **FAIL:** Any required check has a confirmed failure, mandatory requirement is missing/partial/incorrect, or mandatory acceptance criterion has a confirmed shortfall.
2. **BLOCKED:** No confirmed mandatory failure, but at least one mandatory item remains unverified due to missing specifications, prerequisites, or unexecuted checks.
3. **PASS:** All mandatory requirements are verified, all acceptance criteria are satisfied, and all required checks completed successfully with zero failures.

## 6. Generate Verification Report

Use the following format. Keep findings concise, evidence-based, and actionable.

### Feature Verification Summary

**Target:** [Feature / Milestone / Task and inspected snapshot]

**Overall Status:** [PASS / FAIL / BLOCKED]

**Summary:**
- Total issues: X
- Test failures: X
- Missing requirements: X
- Unsatisfied completion criteria: X
- Unverified items: X

**Checks:**
- [Command] — [PASS / FAIL / SKIPPED / NOT RUN]
- [Execution counts and relevant evidence]
- [Reason for skipped or unexecuted checks]

### Issues Found

**Issue #X: [Short Description]**

- **Category:** [Test Failure / Missing Requirement / Acceptance Criteria / Other]
- **Location:** `path/to/file:line`
- **Problem:** [Evidence-backed shortfall and affected checklist IDs]
- **Root Cause:** [Confirmed cause or Undetermined]
- **Evidence:** [Relevant source, specification, test, or execution log]

Repeat for each distinct finding. If none, write "None."

### Final Verdict

[One sentence stating whether the target is complete and why.]

---

**Counting rules:**
- Total issues: Number of unique findings.
- Test failures: Number of confirmed failed test cases.
- Missing requirements: Number of missing, partial, or incorrect requirements.
- Unsatisfied completion criteria: Number of partially satisfied or unsatisfied criteria.
- Unverified items: Number of unverified requirements, criteria, and required checks, including skipped or unexecuted tests.

Counts may overlap across a single finding.