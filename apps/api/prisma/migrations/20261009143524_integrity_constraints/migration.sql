-- Integrity constraints Prisma cannot express. These are the last line of defence
-- against overbooking / negative balances even if application code has a bug.

-- A session can never hold more bookings than seats.
ALTER TABLE "session"
  ADD CONSTRAINT session_booked_count_range CHECK (booked_count >= 0 AND booked_count <= capacity),
  ADD CONSTRAINT session_capacity_positive CHECK (capacity > 0),
  ADD CONSTRAINT session_minutes_positive CHECK (minutes > 0);

-- Stored value can never go negative.
ALTER TABLE "member_wallet"
  ADD CONSTRAINT member_wallet_balance_nonneg CHECK (balance >= 0);

-- Monthly quota counters stay within the quota.
ALTER TABLE "membership_usage"
  ADD CONSTRAINT membership_usage_used_range CHECK (used >= 0 AND used <= quota);

ALTER TABLE "plan_entitlement"
  ADD CONSTRAINT plan_entitlement_per_month_positive CHECK (per_month IS NULL OR per_month > 0);
ALTER TABLE "plan_addon"
  ADD CONSTRAINT plan_addon_per_month_positive CHECK (per_month IS NULL OR per_month > 0);

ALTER TABLE "room"
  ADD CONSTRAINT room_capacity_positive CHECK (capacity > 0);

ALTER TABLE "coach_shift"
  ADD CONSTRAINT coach_shift_range CHECK (end_at > start_at);

-- A member holds at most one live booking per session (different idempotency keys
-- for the same seat are rejected, not double-charged).
CREATE UNIQUE INDEX booking_one_live_per_member_session
  ON "booking" (session_id, member_id) WHERE status = 'BOOKED';

-- Payment-source consistency.
ALTER TABLE "booking"
  ADD CONSTRAINT booking_payment_source_ref CHECK (
    (payment_source = 'WALLET' AND wallet_id IS NOT NULL AND membership_id IS NULL)
    OR (payment_source = 'MEMBERSHIP' AND membership_id IS NOT NULL AND wallet_id IS NULL)
  );
