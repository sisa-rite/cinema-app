// Company screening requests (FR-036). Mirrors the POST /api/company-requests validation in
// docs/api.md; the server stays the real check.
export const NAME_MAX = 100;
export const PURPOSE_MAX = 500;
export const WISH_MAX = 1000;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_PATTERN = /^[0-9 +()-]{6,20}$/;
export const SCREENING_OR_WISH = "Choose a screening or describe your wish";

// The server counts characters, not UTF-16 units.
function characterLength(value) {
  return Array.from(value).length;
}

export function toPayload(values) {
  return {
    city: values.city,
    name: values.name.trim(),
    email: values.email.trim(),
    phone: values.phone.trim(),
    purpose: values.purpose.trim() || null,
    screeningId: values.screeningId ? Number(values.screeningId) : null,
    wish: values.wish.trim() || null,
  };
}

export function validate(payload) {
  const errors = {};
  if (!payload.city) errors.city = "Choose a theatre";

  if (!payload.name) errors.name = "Enter your name or the company name";
  else if (characterLength(payload.name) > NAME_MAX) errors.name = `Use at most ${NAME_MAX} characters`;

  if (!payload.email) errors.email = "Enter an e-mail";
  else if (!EMAIL_PATTERN.test(payload.email)) errors.email = "Enter a valid e-mail address";

  if (!payload.phone) errors.phone = "Enter a phone number";
  else if (!PHONE_PATTERN.test(payload.phone)) {
    errors.phone = "Use 6–20 characters: digits, spaces, + - ( )";
  }

  if (payload.purpose && characterLength(payload.purpose) > PURPOSE_MAX) {
    errors.purpose = `Use at most ${PURPOSE_MAX} characters`;
  }
  if (payload.wish && characterLength(payload.wish) > WISH_MAX) {
    errors.wish = `Use at most ${WISH_MAX} characters`;
  }
  if (payload.screeningId === null && payload.wish === null) errors.screeningId = SCREENING_OR_WISH;
  return errors;
}
