import { z } from '../../shared/validation';

export const groupCommandPolicySchema = z.object({
  id: z.string(),
  allowedCommands: z.array(z.string()).nullable(),
  ownerOnlySends: z.boolean(),
  isOwner: z.boolean(),
});

export function allowsGroupCommand(policy: z.infer<typeof groupCommandPolicySchema>, command: string): boolean {
  return (!policy.ownerOnlySends || policy.isOwner) &&
    (policy.allowedCommands === null || policy.allowedCommands.includes(command));
}
