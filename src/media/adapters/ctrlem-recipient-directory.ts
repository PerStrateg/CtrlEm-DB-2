import { z } from '../../shared/validation';
import { recipientProfileLimits } from '../domain/recipient-profile';
import type { MediaRecipient } from '../domain/media-settings';
import type { RecipientDirectoryPort } from '../ports/recipient-directory-port';
import { CtrlemApiError, readCtrlemJson, requestCtrlem } from '../../shared/ctrlem-api';
import { trackRecipientRequest, type RecipientApiReporter } from './recipient-api-diagnostics';

const recipientApiLimits = { timeoutMs: 15_000, searchResults: 10 } as const;

const groupSchema = z.object({
  id: z.string().min(1), name: z.string().min(1), isMember: z.boolean().optional(), isOwner: z.boolean().optional(),
}).loose();

const groupsPageSchema = z.object({
  groups: z.array(groupSchema),
  pagination: z.object({ page: z.number().int().positive(), totalPages: z.number().int().nonnegative() }).loose().optional(),
}).loose().transform(page => ({
  groups: page.groups,
  pagination: page.pagination ?? { page: 1, totalPages: page.groups.length ? 1 : 0 },
}));
const friendUserSchema = z.object({
  id: z.string().min(1), username: z.string().min(1),
});
const friendSchema = z.union([
  z.object({ user: friendUserSchema }),
  friendUserSchema,
]);
const usersPayloadSchema = z.union([
  z.array(z.unknown()),
  z.object({ users: z.array(z.unknown()) }),
  z.object({ results: z.array(z.unknown()) }),
]);
const userRecordSchema = z.object({
  id: z.string().min(1), username: z.string().min(1),
  controlCode: z.string().min(1).optional(), code: z.string().min(1).optional(), control_code: z.string().min(1).optional(),
  sendCode: z.string().min(1).optional(),
}).loose().transform(user => ({
  id: user.id,
  username: user.username,
  controlCode: user.controlCode ?? user.code ?? user.control_code ?? user.sendCode ?? null,
}));
type ParsedUser = z.infer<typeof userRecordSchema>;

const parseUsersPayload = (payload: z.infer<typeof usersPayloadSchema>): ParsedUser[] => {
  let rows: unknown[];
  if (Array.isArray(payload)) rows = payload;
  else if ('users' in payload) rows = payload.users;
  else rows = payload.results;
  return rows.flatMap((row: unknown) => {
    const parsed = userRecordSchema.safeParse(row);
    return parsed.success ? [parsed.data] : [];
  });
};

const recipientFromUser = (user: ParsedUser): MediaRecipient | null => {
  const code = user.controlCode;
  if (!code || !recipientProfileLimits.codePattern.test(code)) return null;
  return { receiver: code.toLowerCase(), kind: 'user', label: user.username };
};

type ParsedFriend = z.infer<typeof friendSchema>;
type FriendUser = z.infer<typeof friendUserSchema>;
const friendUser = (entry: ParsedFriend): FriendUser =>
  'user' in entry ? entry.user : entry;

export class CtrlemRecipientDirectoryAdapter implements RecipientDirectoryPort {
  constructor(private readonly request: typeof fetch, private readonly report: RecipientApiReporter) {}

  async list(): Promise<MediaRecipient[]> {
    const [groups, users] = await Promise.all([this.groups(), this.users()]);
    return [...groups, ...users];
  }

  search(kind: MediaRecipient['kind'], query: string): Promise<MediaRecipient[]> {
    return kind === 'group' ? this.groups(query) : query ? this.searchUsers(query) : this.users();
  }

  private groups(query = ''): Promise<MediaRecipient[]> {
    return trackRecipientRequest('groups', this.report, async recordStatus => {
      const first = await this.groupPage(1, query, recordStatus);
      const pages = [first];
      for (let page = 2; page <= first.pagination.totalPages; page++) pages.push(await this.groupPage(page, query, recordStatus));
      return pages.flatMap(page => page.groups)
        .filter(group => group.isMember === undefined && group.isOwner === undefined
          ? true : Boolean(group.isMember || group.isOwner))
        .map(group => ({ receiver: `group:${group.id}`, kind: 'group' as const, label: group.name }));
    });
  }

  private groupPage(page: number, query: string, recordStatus: (status: number) => void) {
    const search = query ? `&q=${encodeURIComponent(query)}` : '';
    return this.read(`/api/groups?page=${page}&myGroups=true${search}`, groupsPageSchema, recordStatus);
  }

  private users(): Promise<MediaRecipient[]> {
    return trackRecipientRequest('friends', this.report, async recordStatus => {
      const friends = await this.read('/api/friends', z.array(friendSchema), recordStatus);
      const users = await Promise.all(friends.map(friendUser).map(async ({ id, username }) =>
        (await this.findUsers(username)).find(user => user.id === id)));
      return users.flatMap(user => {
        if (!user) return [];
        const recipient = recipientFromUser(user);
        return recipient ? [recipient] : [];
      });
    });
  }

  private searchUsers(query: string): Promise<MediaRecipient[]> {
    return trackRecipientRequest('users-search', this.report, async recordStatus =>
      (await this.findUsers(query, recordStatus)).flatMap(user => {
        const recipient = recipientFromUser(user);
        return recipient ? [recipient] : [];
      }));
  }

  private async findUsers(query: string, recordStatus?: (status: number) => void): Promise<ParsedUser[]> {
    const term = encodeURIComponent(query);
    const payload = await this.read(`/api/users/search?q=${term}&limit=${recipientApiLimits.searchResults}`, usersPayloadSchema, recordStatus);
    return parseUsersPayload(payload);
  }

  private async read<T>(path: `/api/${string}`, schema: z.ZodType<T>, recordStatus?: (status: number) => void): Promise<T> {
    const signal = AbortSignal.timeout(recipientApiLimits.timeoutMs);
    const response = await requestCtrlem(this.request, path, { signal });
    recordStatus?.(response.status);
    const parsed = schema.safeParse(await readCtrlemJson(response, signal));
    if (!parsed.success) throw new CtrlemApiError('invalid-response', response.status);
    return parsed.data;
  }
}
