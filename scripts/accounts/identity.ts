export const EMAIL_MAX_LENGTH = 254;

// Match z.email() without adding zod to the compiled operator scripts.
const EMAIL = /^(?:[A-Za-z0-9_'+-]+\.)*[A-Za-z0-9_'+-]*[A-Za-z0-9_+-]@(?:[A-Za-z0-9][A-Za-z0-9-]*\.)+[A-Za-z]{2,}$/;

export function newEmailProblem(email: string): string | null {
  return email.length <= EMAIL_MAX_LENGTH && EMAIL.test(email) ? null : "Please enter a valid email.";
}

export function nameProblem(name: string): string | null {
  return name.length >= 2 ? null : "Name must be at least 2 characters.";
}
