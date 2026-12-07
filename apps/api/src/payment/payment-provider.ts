/**
 * Payment is OUT OF SCOPE for this slice. This is only the seam.
 * Default provider later: Land Bank (土地銀行) behind this adapter; other acquirers can be
 * plugged in per tenant without touching booking code.
 */
export interface ChargeRequest {
  tenantId: string;
  memberId: string;
  amount: string; // decimal string, TWD
  currency: 'TWD';
  description: string;
  idempotencyKey: string;
  /** Saved card token for RECURRING memberships. */
  cardToken?: string;
}

export interface ChargeResult {
  status: 'SUCCEEDED' | 'PENDING' | 'FAILED';
  providerRef?: string;
  failureReason?: string;
}

export interface PaymentProvider {
  readonly name: string;
  charge(req: ChargeRequest): Promise<ChargeResult>;
  refund(providerRef: string, amount: string, idempotencyKey: string): Promise<ChargeResult>;
}

export const PAYMENT_PROVIDER = Symbol('PAYMENT_PROVIDER');

/** Placeholder until the Land Bank adapter exists. Always throws. */
export class NotImplementedPaymentProvider implements PaymentProvider {
  readonly name = 'not-implemented';
  async charge(): Promise<ChargeResult> {
    throw new Error('Payment provider not implemented (Land Bank adapter TODO)');
  }
  async refund(): Promise<ChargeResult> {
    throw new Error('Payment provider not implemented (Land Bank adapter TODO)');
  }
}
