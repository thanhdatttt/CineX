export interface GatewayPayment {
  attemptId: string;
  bookingId: string;
  amountMinor: bigint;
  currency: string;
  submittedAt: Date;
}

export interface GatewayResult {
  provider: string;
  providerReference: string;
  bookingId: string;
  amountMinor: bigint;
  currency: string;
  status: 'PENDING' | 'OUTCOME_UNKNOWN' | 'SUCCEEDED' | 'FAILED';
}

export interface PaymentGateway {
  start(payment: GatewayPayment): Promise<GatewayResult>;
  lookup(
    payment: GatewayPayment,
    providerReference: string,
  ): Promise<GatewayResult | null>;
}
