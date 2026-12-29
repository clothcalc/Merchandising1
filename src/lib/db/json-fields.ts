/**
 * SQLite has no scalar list type, so the former String[] columns
 * (TnaActivity.dependsOnCodes, TnaTemplateLine.dependsOnCodes,
 * PaymentGatewayConfig.countries, PaymentGatewayConfig.currencies) are stored
 * as JSON text. PostgreSQL returns arrays directly. This helper accepts either
 * shape so the same code runs against both databases while the port lands.
 */
export function parseStringList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.filter((item): item is string => typeof item === 'string');
  }
  if (typeof value === 'string') {
    try {
      const parsed: unknown = JSON.parse(value);
      if (Array.isArray(parsed)) {
        return parsed.filter((item): item is string => typeof item === 'string');
      }
    } catch {
      // Fall through to an empty list for malformed JSON.
    }
  }
  return [];
}

/** Serializes a list into the JSON text SQLite stores in String[] columns. */
export function serializeStringList(value: unknown): string {
  return JSON.stringify(parseStringList(value));
}
