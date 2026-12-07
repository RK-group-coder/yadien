# Coach workspace and monthly compensation

The coach app uses the same development `X-Tenant-Id` / `X-Staff-Id` authentication stub as the existing staff app. It is **not production authentication**; replace these identity headers with verified sessions/JWT before exposing real personal or pay data. A coach-only role cannot enter the legacy `/admin` controller.

## Identity and data scope

- `coach.workspace` plus an active `Coach.staffId` association is required. A requested coach ID never selects the principal.
- Both `staff_branch` and `coach_branch` must match the selected tenant and branch.
- Course rosters, student lists and student histories contain only this coach's courses at that branch.
- Phones are masked. Financial memberships, sales files, front-desk notes, email and arbitrary custom fields are not exposed.
- Student/course APIs are read-only. No new attendance, lesson notes, assessments, or training measurements are fabricated.
- Course records use actual sessions and booking statuses. `REDEEMED` means recorded attendance; an ended but still `BOOKED` reservation is not attendance.

## API

| Method | Route | Purpose |
| --- | --- | --- |
| GET | `/coach/me` | Linked coach profile and accessible branches |
| GET | `/coach/branches/:branchId/sessions?from=YYYY-MM-DD&to=YYYY-MM-DD` | Inclusive date range, at most 62 days, including cancelled classes |
| GET | `/coach/branches/:branchId/students` | Related students, scoped counts and latest 30 booking records each |
| GET | `/coach/branches/:branchId/payroll?month=YYYY-MM` | Own preview and, if finalized, immutable settlement |
| GET | `/admin/branches/:branchId/coach-payroll?month=YYYY-MM` | Branch compensation list; requires `coach-payroll.manage` or `*` |
| PUT | `/admin/branches/:branchId/coach-payroll/:coachId/rule` | Save `{baseSalary, perSession, perAttendee}` |
| POST | `/admin/branches/:branchId/coach-payroll/:coachId/finalize` | Confirm `{month, previewToken}` for a closed month |

All amounts are whole New Taiwan dollars, not cents. Each rule field must be an integer between 0 and 10,000,000. Rules remain unconfigured until explicitly saved. An unconfigured zero preview cannot be finalized.

## Monthly calculation rule

1. Determine the course month from its start time in the branch timezone.
2. At the displayed calculation cutoff, count only ended, non-cancelled courses with at least one `REDEEMED` reservation.
3. `sessionCount` counts those courses; `attendeeCount` counts their `REDEEMED` reservations. Cancelled reservations and no-shows do not count.
4. `total = baseSalary + sessionCount × perSession + attendeeCount × perAttendee`.
5. The base salary is a **branch-specific fixed monthly amount**, not prorated for start dates, leave or attendance. Coaches working at multiple branches require separate settings and review; the app does not merge or de-duplicate those fixed amounts across branches. Current saved rates apply to any not-yet-finalized month.
6. The current/future month is preview-only. Closed months can be finalized after explicit confirmation.

The preview token covers the source courses/attendance, rule version, policy, branch, coach and month. Changed inputs require reloading the preview. Confirmation recalculates within a serializable transaction and stores the actual cutoff, copied rates, source IDs, totals and confirming staff ID. A unique key prevents duplicate month finalization; a database trigger rejects update/delete of finalized records. Later rule/attendance changes do not rewrite the finalized amount.

This is a compensation calculation and confirmation workflow, **not a payroll transfer**. It has no payment state, bank information, tax, insurance, deductions, overtime, bonuses or statutory payroll calculation. Those rules need a separate approved specification. Corrections after finalization require a future auditable adjustment workflow rather than editing the snapshot.

## Local setup

From `apps/api`, after installing dependencies:

```sh
npm run prisma:generate
npm run prisma:migrate
./node_modules/.bin/ts-node --transpile-only prisma/seed-coach-workspace.ts
```

The setup script only runs on a local, non-production database, validates the known synthetic tenant and coach, and refuses identity collisions. It links the original synthetic staff coach to limited demo staff ID `11111111-1111-4111-8111-1111111111c4`; it adds only the new payroll permission to the known synthetic manager when present. It does not clear records, replace existing account bindings, or create pay/attendance examples. Never run the full destructive seed merely to add this role.

Tests: `npm test -- --runTestsByPath test/coach-workspace.e2e-spec.ts` uses the separate `TEST_DATABASE_URL`, creates isolated tenants, and checks scopes, input validation, calculation, stale preview detection, concurrency and immutable snapshots.
