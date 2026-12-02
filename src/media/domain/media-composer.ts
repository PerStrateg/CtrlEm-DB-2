import { z } from '../../shared/validation';
import { mediaRecipientSchema, type MediaRecipient } from './media-settings';

export const recentRecipientLimit = 20;
export const recipientQueryCharacters = 120;

export const mediaComposerPreferencesSchema = z.object({
  selectedRecipients: z.array(mediaRecipientSchema),
  recentRecipients: z.array(mediaRecipientSchema).max(recentRecipientLimit).default([]),
  imageCategoryId: z.string().min(1).optional(),
  videoCategoryId: z.string().min(1).optional(),
}).strict().refine(value => new Set(value.selectedRecipients.map(item => item.receiver)).size === value.selectedRecipients.length);
export type MediaComposerPreferences = z.infer<typeof mediaComposerPreferencesSchema>;

/** No recipient ships as default: the first send must be an explicit human choice. */
export const defaultMediaComposerPreferences = (): MediaComposerPreferences => (
  { selectedRecipients: [], recentRecipients: [] });

/** Newest selected recipients first, unique by receiver, capped. */
export function touchRecentRecipients(previous: readonly MediaRecipient[],
  added: readonly MediaRecipient[]): MediaRecipient[] {
  const seen = new Set<string>();
  const next: MediaRecipient[] = [];
  for (const recipient of [...added, ...previous]) {
    if (seen.has(recipient.receiver)) continue;
    seen.add(recipient.receiver);
    next.push(recipient);
    if (next.length === recentRecipientLimit) break;
  }
  return next;
}

export const recipientSearchSchema = z.object({
  kind: z.enum(['group', 'user']), query: z.string().max(recipientQueryCharacters),
}).strict();
