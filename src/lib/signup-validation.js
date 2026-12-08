export function isValidSignupEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(
    String(value || '')
      .trim()
      .toLowerCase(),
  );
}

export function isValidEgyptianPhone(value) {
  return /^\d{11}$/.test(String(value || '').replace(/\D/g, ''));
}
