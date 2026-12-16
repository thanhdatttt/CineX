import { IsIn } from 'class-validator';
import { OptionalField } from '../common/request-validation';
import { mockPaymentScenarios } from './mock-payment-gateway';
import type { MockPaymentScenario } from './mock-payment-gateway';

export class StartPaymentDto {
  @OptionalField()
  @IsIn(mockPaymentScenarios)
  scenario?: MockPaymentScenario;
}
