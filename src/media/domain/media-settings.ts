import { z } from '../../shared/validation';

export const mediaSettingsLimits = {
  receiverCharacters: 128,
  labelCharacters: 120,
  hostnameCharacters: 253,
} as const;

export const mediaRecipientSchema = z.object({
  receiver: z.string().min(1).max(mediaSettingsLimits.receiverCharacters),
  kind: z.enum(['group', 'user']),
  label: z.string().min(1).max(mediaSettingsLimits.labelCharacters),
  /** Group: from CtrlEm when known; omitted means overlay allowed. Ignored for users. */
  videoOverlayEnabled: z.boolean().optional(),
}).strict();
export type MediaRecipient = z.infer<typeof mediaRecipientSchema>;

const hostnameSchema = z.string().min(1).max(mediaSettingsLimits.hostnameCharacters)
  .transform(value => value.toLowerCase())
  .refine(value => { try { return new URL(`https://${value}`).hostname === value; } catch { return false; } });

export const mediaSettingsSchema = z.object({
  enabled: z.boolean(),
  discordOnly: z.boolean(),
  excludedHosts: z.array(hostnameSchema),
}).strict().refine(value => new Set(value.excludedHosts).size === value.excludedHosts.length);
export type MediaSettings = z.infer<typeof mediaSettingsSchema>;

export const defaultMediaSettings = (): MediaSettings => ({
  enabled: true,
  discordOnly: false,
  excludedHosts: [],
});

export function mediaEnabledOn(settings: MediaSettings, url: string): boolean {
  if (!settings.enabled) return false;
  try {
    const host = new URL(url).hostname.toLowerCase();
    return (!settings.discordOnly || host === 'discord.com') && !settings.excludedHosts.includes(host);
  }
  catch { return false; }
}
