-- Additive only: no existing business rows are rewritten.
CREATE UNIQUE INDEX "coach_tenant_id_id_key" ON "coach"("tenant_id", "id");

CREATE TABLE "coach_pay_rule" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "branch_id" UUID NOT NULL,
  "coach_id" UUID NOT NULL,
  "base_salary" INTEGER NOT NULL,
  "per_session" INTEGER NOT NULL,
  "per_attendee" INTEGER NOT NULL,
  "updated_by" UUID NOT NULL,
  "updated_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "coach_pay_rule_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "coach_pay_rule_nonnegative" CHECK (
    "base_salary" BETWEEN 0 AND 10000000 AND "per_session" BETWEEN 0 AND 10000000 AND "per_attendee" BETWEEN 0 AND 10000000),
  CONSTRAINT "coach_pay_rule_branch_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branch"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "coach_pay_rule_coach_fkey" FOREIGN KEY ("tenant_id", "coach_id") REFERENCES "coach"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "coach_pay_rule_tenant_id_branch_id_coach_id_key" ON "coach_pay_rule"("tenant_id", "branch_id", "coach_id");

CREATE TABLE "coach_pay_settlement" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "branch_id" UUID NOT NULL,
  "coach_id" UUID NOT NULL,
  "month" VARCHAR(7) NOT NULL,
  "currency" VARCHAR(3) NOT NULL DEFAULT 'TWD',
  "timezone" TEXT NOT NULL,
  "base_salary" INTEGER NOT NULL,
  "per_session" INTEGER NOT NULL,
  "per_attendee" INTEGER NOT NULL,
  "session_count" INTEGER NOT NULL,
  "attendee_count" INTEGER NOT NULL,
  "session_amount" INTEGER NOT NULL,
  "attendee_amount" INTEGER NOT NULL,
  "total" INTEGER NOT NULL,
  "policy" TEXT NOT NULL,
  "source_sessions" JSONB NOT NULL,
  "cutoff_at" TIMESTAMPTZ(3) NOT NULL,
  "finalized_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "finalized_by" UUID NOT NULL,
  CONSTRAINT "coach_pay_settlement_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "coach_pay_settlement_month" CHECK ("month" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  CONSTRAINT "coach_pay_settlement_nonnegative" CHECK (
    "base_salary" >= 0 AND "per_session" >= 0 AND "per_attendee" >= 0 AND "session_count" >= 0 AND "attendee_count" >= 0 AND "session_amount" >= 0 AND "attendee_amount" >= 0 AND "total" >= 0),
  CONSTRAINT "coach_pay_settlement_sum" CHECK (
    "session_amount"::bigint = "per_session"::bigint * "session_count" AND
    "attendee_amount"::bigint = "per_attendee"::bigint * "attendee_count" AND
    "total"::bigint = "base_salary"::bigint + "session_amount" + "attendee_amount"),
  CONSTRAINT "coach_pay_settlement_branch_fkey" FOREIGN KEY ("tenant_id", "branch_id") REFERENCES "branch"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "coach_pay_settlement_coach_fkey" FOREIGN KEY ("tenant_id", "coach_id") REFERENCES "coach"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "coach_pay_settlement_tenant_id_branch_id_coach_id_month_key" ON "coach_pay_settlement"("tenant_id", "branch_id", "coach_id", "month");
CREATE INDEX "coach_pay_settlement_tenant_id_coach_id_month_idx" ON "coach_pay_settlement"("tenant_id", "coach_id", "month");

-- A finalized computation must not be silently changed, even by another API path.
CREATE FUNCTION reject_coach_pay_settlement_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Finalized coach pay settlements are immutable';
END;
$$;
CREATE TRIGGER coach_pay_settlement_immutable BEFORE UPDATE OR DELETE ON "coach_pay_settlement"
FOR EACH ROW EXECUTE FUNCTION reject_coach_pay_settlement_mutation();
