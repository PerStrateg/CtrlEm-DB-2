import { CtrlemApiError, ctrlemDiagnosticCode } from '../../shared/ctrlem-api';
import type { DiagnosticDetails } from '../../diagnostics/session-log';

type RecipientEndpoint = NonNullable<DiagnosticDetails['endpoint']>;
export type RecipientApiDiagnostic = Pick<DiagnosticDetails, 'status' | 'durationMs' | 'count' | 'code' | 'failureCode'> & {
  endpoint: RecipientEndpoint;
  requestId: string;
  outcome: 'start' | 'success' | 'failed';
};
export type RecipientApiReporter = (diagnostic: RecipientApiDiagnostic) => void;

export async function trackRecipientRequest<T>(endpoint: RecipientEndpoint, report: RecipientApiReporter,
  operation: (recordStatus: (status: number) => void) => Promise<T>): Promise<T> {
  const detail = { endpoint, requestId: crypto.randomUUID() };
  const startedAt = performance.now();
  let status: number | undefined;
  report({ ...detail, outcome: 'start' });
  try {
    const value = await operation(resultStatus => { status = resultStatus; });
    report({ ...detail, outcome: 'success', status, durationMs: performance.now() - startedAt,
      count: Array.isArray(value) ? value.length : undefined });
    return value;
  } catch (error) {
    const failure = error instanceof CtrlemApiError ? error : new CtrlemApiError('invalid-response', status);
    const failureCode = failure.code === 'signIn' || failure.code === 'accessDenied' ||
      failure.code === 'notFound' || failure.code === 'rateLimit' ? failure.code : undefined;
    report({ ...detail, outcome: 'failed', status: failure.status, durationMs: performance.now() - startedAt,
      code: ctrlemDiagnosticCode(failure), failureCode });
    throw failure;
  }
}
