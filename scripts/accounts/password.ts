export const PASSWORD_MIN_LENGTH = 15;
export const PASSWORD_MAX_BYTES = 72;
export const BCRYPT_ROUNDS = 10;

// bcrypt ignores bytes past 72, so reject instead of silently truncating
export function newPasswordProblem(password: string): string | null {
  if ([...password].length < PASSWORD_MIN_LENGTH) {
    return `Password must be at least ${PASSWORD_MIN_LENGTH} characters.`;
  }
  if (new TextEncoder().encode(password).length > PASSWORD_MAX_BYTES) {
    return `Password must be at most ${PASSWORD_MAX_BYTES} bytes.`;
  }
  return null;
}
