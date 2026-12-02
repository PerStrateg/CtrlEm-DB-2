import type { AutoExecution, AutoOutcome, SendFailureCode } from '../../model/auto-send';
import { reportCtrlemDiagnostic } from '../../diagnostics/relay';
import { CtrlemApiError, ctrlemDiagnosticCode, ctrlemHttpCode, readCtrlemJson, requestCtrlem } from '../../shared/ctrlem-api';
import { apiCommandKey, serializeApiCommand, type ApiCommandKey, type ApiCommand } from '../domain/api-command';
import { commands } from '../../model/commands';
import type { CommandApiPort } from '../ports/command-api-port';

export interface CommandApiDiagnostic {
  event: 'start' | 'response' | 'failure';
  requestId: string;
  receiverKind: 'group' | 'user';
  command: ApiCommandKey;
  durationMs?: number;
  status?: number;
  code?: ReturnType<typeof ctrlemDiagnosticCode> | 'validation' | 'site-rejected';
  failureCode?: SendFailureCode;
  retryAfterMs?: number;
  recipientCount?: number;
}

export type CommandApiReporter = (diagnostic: CommandApiDiagnostic) => void;

export function apiCommandFromExecution(execution: AutoExecution): ApiCommand {
  const command = apiCommandKey(execution.command);
  const fields = execution.parameters?.fields;
  return { command: execution.command,
    value: execution.value ?? (command && command !== 'sendOrDelete' ? fields?.find(field => field.id === commands[command].fieldId)?.value : undefined),
    count: Number(fields?.find(field => field.id === 'val-writeForMe-count')?.value) };
}

function retryAfter(response: Response, now: number): number | undefined {
  const value = response.headers.get('retry-after');
  if (!value) return undefined;
  const seconds = Number(value);
  const milliseconds = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(value) - now;
  return Number.isFinite(milliseconds) && milliseconds > 0 ? milliseconds : undefined;
}

export class CtrlemCommandApiAdapter implements CommandApiPort {
  constructor(private readonly request: typeof fetch, private readonly report: CommandApiReporter,
    private readonly now = Date.now) {}

  async execute(execution: AutoExecution): Promise<AutoOutcome> {
    const command = apiCommandKey(execution.command);
    const receiverKind: CommandApiDiagnostic['receiverKind'] = execution.receiver.startsWith('group:') ? 'group' : 'user';
    if (!command) return { status: 'paused', reason: 'invalid', failureCode: 'rejected' };
    const serialized = serializeApiCommand(apiCommandFromExecution(execution));
    if (!serialized.ok) return this.invalid(execution, receiverKind, command, serialized.failureCode);

    const requestId = execution.token, startedAt = this.now();
    if (execution.deadline <= startedAt) return { status: 'paused', reason: 'unknown' };
    this.report({ event: 'start', requestId, receiverKind, command });
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), Math.max(0, execution.deadline - this.now()));
    try {
      const groupId = receiverKind === 'group' ? execution.receiver.slice('group:'.length) : undefined;
      const targetDevice = execution.parameters?.device?.toUpperCase() || undefined;
      const body = groupId ? { command: serialized.value, targetDevice } :
        { controlCode: execution.receiver.toUpperCase(), command: serialized.value, targetDevice };
      const response = await requestCtrlem(this.request, groupId
        ? `/api/groups/${encodeURIComponent(groupId)}/command`
        : '/api/command', {
        method: 'POST', signal: controller.signal,
        headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
      });
      const resultDetails = { requestId, receiverKind, command, status: response.status };
      if (response.ok) {
        const result = await readCtrlemJson(response, controller.signal);
        const details = { ...resultDetails, durationMs: this.now() - startedAt };
        if (!result || typeof result !== 'object' || !('success' in result) || typeof result.success !== 'boolean') {
          this.report({ event: 'failure', ...details, code: 'invalid-response' });
          return { status: 'paused', reason: 'unknown' };
        }
        if (result.success) {
          const count = receiverKind === 'group' && 'sent' in result ? result.sent : undefined;
          const recipientCount = typeof count === 'number' && Number.isSafeInteger(count) && count >= 0 ? count : undefined;
          this.report({ event: 'response', ...details, recipientCount });
          return recipientCount === undefined ? { status: 'success' } : { status: 'success', recipientCount };
        }
        this.report({ event: 'failure', ...details, code: 'site-rejected', failureCode: 'rejected' });
        return { status: 'paused', reason: 'invalid', failureCode: 'rejected' };
      }
      const retryAfterMs = retryAfter(response, this.now());
      const code = ctrlemHttpCode(response.status);
      const failureCode = code === 'unavailable' ? undefined : code;
      this.report({ event: 'failure', ...resultDetails, durationMs: this.now() - startedAt, code: 'http', failureCode, retryAfterMs });
      if (failureCode === 'rateLimit') return { status: 'paused', reason: 'failed', failureCode, retryAfterMs };
      if (failureCode === 'signIn') return { status: 'paused', reason: 'signIn', failureCode };
      return failureCode ? { status: 'paused', reason: 'invalid', failureCode } : { status: 'paused', reason: 'unknown' };
    } catch (error) {
      const failure = error instanceof CtrlemApiError ? error : new CtrlemApiError('network');
      this.report({ event: 'failure', requestId, receiverKind, command, durationMs: this.now() - startedAt,
        code: ctrlemDiagnosticCode(failure), status: failure.status });
      return { status: 'paused', reason: 'unknown' };
    } finally { clearTimeout(timeout); }
  }

  private invalid(execution: AutoExecution, receiverKind: 'group' | 'user', command: ApiCommandKey,
    failureCode: SendFailureCode): AutoOutcome {
    this.report({ event: 'failure', requestId: execution.token, receiverKind, command, code: 'validation', failureCode });
    return { status: 'paused', reason: 'invalid', failureCode };
  }
}

export function reportCommandApi(diagnostic: CommandApiDiagnostic): void {
  const method = diagnostic.event === 'failure' ? 'warn' : 'info';
  console[method]('[CtrlEm DB][command-api]', diagnostic);
  const details = {
    requestId: diagnostic.requestId, receiverKind: diagnostic.receiverKind, command: diagnostic.command,
    outcome: diagnostic.event === 'start' ? 'start' as const : diagnostic.event === 'response' ? 'success' as const : 'failed' as const,
    durationMs: diagnostic.durationMs, status: diagnostic.status, code: diagnostic.code,
    retryAfterMs: diagnostic.retryAfterMs, failureCode: diagnostic.failureCode, count: diagnostic.recipientCount,
  };
  reportCtrlemDiagnostic('command.api', details);
}
