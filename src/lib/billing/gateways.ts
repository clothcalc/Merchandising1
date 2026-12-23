import { AppError } from '../errors';
import { hmacSha256Hex, safeEqual } from '../mail/signature';

/**
 * Payment gateway adapters (Phase 8).
 *
 * Every provider is driven through one contract:
 *   - `createGatewayCheckout` builds a hosted checkout for an invoice amount
 *     that was recomputed on the server from the invoice record.
 *   - `parsePaymentWebhook` verifies the provider signature (or, for providers
 *     whose live webhook is only a callback, re-fetches the transaction from the
 *     provider API) and normalises the result to a `PaymentEvent`.
 *
 * SANDBOX mode is fully local: the checkout URL points at the sandbox simulator
 * route, which posts a signed event through the same webhook pipeline. LIVE
 * mode uses fetch-based provider APIs and secrets read from the environment —
 * no provider secret is ever stored in the database. Nagad LIVE additionally
 * requires merchant RSA keys from the provider onboarding and currently returns
 * GATEWAY_LIVE_NOT_READY until those credentials are provisioned.
 */

export const PAYMENT_PROVIDERS = ['stripe', 'paypal', 'sslcommerz', 'bkash', 'nagad', 'bank_transfer'] as const;
export type PaymentProvider = (typeof PAYMENT_PROVIDERS)[number];

export const PROVIDER_LABELS: Record<PaymentProvider, string> = {
  stripe: 'Stripe (cards and wallets)',
  paypal: 'PayPal',
  sslcommerz: 'SSLCOMMERZ',
  bkash: 'bKash',
  nagad: 'Nagad',
  bank_transfer: 'Manual bank transfer'
};

export type GatewayMode = 'SANDBOX' | 'LIVE';

export type GatewayConfigLike = {
  provider: string;
  label: string;
  enabled: boolean;
  mode: GatewayMode;
  countries: string[];
  currencies: string[];
  priority: number;
  instructions: string | null;
};

export type GatewayCheckoutRequest = {
  reference: string;
  amount: string;
  currency: string;
  invoiceNumber: string;
  workspaceId: string;
  invoiceId: string;
  customerEmail: string | null;
  customerName: string | null;
  appUrl: string;
  mode: GatewayMode;
  config: Record<string, unknown> | null;
};

export type GatewayCheckout = {
  checkoutUrl: string | null;
  providerRef: string | null;
  instructions: string | null;
  extra: Record<string, unknown> | null;
};

export type NormalizedEventType = 'PAYMENT_SUCCEEDED' | 'PAYMENT_FAILED' | 'IGNORED';

export type PaymentEvent = {
  eventId: string;
  type: NormalizedEventType;
  reference: string | null;
  providerPaymentId: string | null;
  amount: string | null;
  currency: string | null;
  paidAt: Date | null;
  rawType: string | null;
};

function envValue(name: string): string {
  return (process.env[name] ?? '').trim();
}

function requireEnv(name: string): string {
  const value = envValue(name);
  if (!value) {
    throw new AppError(
      'GATEWAY_NOT_CONFIGURED',
      'The ' + name + ' environment variable is required for this live payment gateway.',
      { httpStatus: 503 }
    );
  }
  return value;
}

function webhookSecret(provider: string): string {
  const specific = envValue('PAYMENT_' + provider.toUpperCase() + '_WEBHOOK_SECRET');
  const shared = envValue('PAYMENT_WEBHOOK_SECRET');
  const value = specific || shared;
  if (value.length < 16) {
    throw new AppError('WEBHOOK_SECRET_NOT_CONFIGURED', 'Payment webhook secret is not configured.', { httpStatus: 503 });
  }
  return value;
}

function normalizeAmount(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const numeric = typeof value === 'number' ? value : Number(String(value));
  if (!Number.isFinite(numeric)) return null;
  return (Math.round(numeric * 100) / 100).toFixed(2);
}

function normalizeAmountMinor(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const numeric = typeof value === 'number' ? value : Number(String(value));
  if (!Number.isFinite(numeric)) return null;
  return (Math.round(numeric) / 100).toFixed(2);
}

function normalizeCurrency(value: unknown): string | null {
  if (typeof value !== 'string' || value.trim().length === 0) return null;
  return value.trim().toUpperCase().slice(0, 3);
}

function normalizeDate(value: unknown, fallback: Date = new Date()): Date {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value;
  if (typeof value === 'string' || typeof value === 'number') {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  return fallback;
}

/** Builds a sandbox-signed webhook request body/headers for the simulator and tests. */
export function signGatewayWebhook(
  provider: string,
  payload: Record<string, unknown>,
  options: { secret?: string } = {}
): { rawBody: string; headers: Record<string, string> } {
  const rawBody = JSON.stringify(payload);
  const secret = options.secret ?? webhookSecret(provider);
  return {
    rawBody,
    headers: {
      'content-type': 'application/json',
      'x-gmms-signature': 'sha256=' + hmacSha256Hex(secret, rawBody)
    }
  };
}

function verifyGenericSignature(provider: string, rawBody: string, headers: Headers): boolean {
  const signature = headers.get('x-gmms-signature');
  if (!signature) return false;
  const expected = hmacSha256Hex(webhookSecret(provider), rawBody);
  const provided = signature.replace(/^sha256=/i, '').trim().toLowerCase();
  return safeEqual(provided, expected);
}

function verifyStripeSignature(rawBody: string, headers: Headers): boolean {
  const header = headers.get('stripe-signature');
  if (!header) return false;
  const secret = envValue('STRIPE_WEBHOOK_SECRET');
  if (!secret) {
    throw new AppError('WEBHOOK_SECRET_NOT_CONFIGURED', 'STRIPE_WEBHOOK_SECRET is not configured.', { httpStatus: 503 });
  }
  const parts = new Map<string, string[]>();
  for (const pair of header.split(',')) {
    const [key, value] = pair.split('=');
    if (!key || value === undefined) continue;
    parts.set(key.trim(), [...(parts.get(key.trim()) ?? []), value.trim()]);
  }
  const timestamp = parts.get('t')?.[0];
  const signatures = parts.get('v1') ?? [];
  if (!timestamp || signatures.length === 0) return false;
  const expected = hmacSha256Hex(secret, timestamp + '.' + rawBody);
  return signatures.some((candidate) => safeEqual(candidate, expected));
}

function parseSandboxEvent(rawBody: string, headers: Headers): PaymentEvent {
  const payload = JSON.parse(rawBody) as {
    eventId?: string;
    id?: string;
    type?: string;
    reference?: string;
    providerPaymentId?: string;
    amount?: string | number;
    currency?: string;
    paidAt?: string;
  };
  const eventId = (headers.get('x-gmms-event-id') ?? payload.eventId ?? payload.id ?? '').trim();
  if (!eventId) throw new AppError('VALIDATION_ERROR', 'A webhook event id is required.', { httpStatus: 422 });
  const type = String(payload.type ?? '').toLowerCase();
  const normalized: NormalizedEventType =
    type === 'payment.succeeded' || type === 'payment_success' || type === 'payment_succeeded'
      ? 'PAYMENT_SUCCEEDED'
      : type === 'payment.failed' || type === 'payment_failed'
        ? 'PAYMENT_FAILED'
        : 'IGNORED';
  return {
    eventId,
    type: normalized,
    reference: typeof payload.reference === 'string' ? payload.reference.trim() : null,
    providerPaymentId: typeof payload.providerPaymentId === 'string' ? payload.providerPaymentId.trim() : null,
    amount: normalizeAmount(payload.amount),
    currency: normalizeCurrency(payload.currency),
    paidAt: normalizeDate(payload.paidAt),
    rawType: payload.type ?? null
  };
}

function parseStripeEvent(rawBody: string): PaymentEvent {
  const payload = JSON.parse(rawBody) as {
    id?: string;
    type?: string;
    data?: { object?: Record<string, unknown> };
  };
  const object = (payload.data?.object ?? {}) as Record<string, unknown>;
  const rawType = typeof payload.type === 'string' ? payload.type : '';
  const succeeded = rawType === 'checkout.session.completed' || rawType === 'payment_intent.succeeded';
  const failed = rawType === 'checkout.session.expired' || rawType === 'payment_intent.payment_failed';
  return {
    eventId: String(payload.id ?? ''),
    type: succeeded ? 'PAYMENT_SUCCEEDED' : failed ? 'PAYMENT_FAILED' : 'IGNORED',
    reference: typeof object.client_reference_id === 'string' ? object.client_reference_id : null,
    providerPaymentId:
      typeof object.payment_intent === 'string'
        ? object.payment_intent
        : typeof object.id === 'string'
          ? object.id
          : null,
    amount: object.amount_total !== undefined ? normalizeAmountMinor(object.amount_total) : null,
    currency: normalizeCurrency(object.currency),
    paidAt: normalizeDate((object.created as number | undefined) ? (object.created as number) * 1000 : new Date()),
    rawType
  };
}

function htmlForm(fields: Record<string, string>): string {
  const escape = (value: string) =>
    value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const inputs = Object.entries(fields)
    .map(([name, value]) => '<input type="hidden" name="' + escape(name) + '" value="' + escape(value) + '" />')
    .join('');
  return inputs;
}

async function postJson<T>(url: string, body: unknown, headers: Record<string, string>): Promise<T> {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body)
  });
  const text = await response.text().catch(() => '');
  if (!response.ok) {
    throw new AppError('GATEWAY_ERROR', 'Payment provider rejected the request (' + response.status + ').', { httpStatus: 502 });
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new AppError('GATEWAY_ERROR', 'Payment provider returned an unexpected response.', { httpStatus: 502 });
  }
}

async function createStripeCheckout(input: GatewayCheckoutRequest): Promise<GatewayCheckout> {
  const secret = requireEnv('STRIPE_SECRET_KEY');
  const form = new URLSearchParams();
  form.set('mode', 'payment');
  form.set('success_url', input.appUrl + '/app/' + input.workspaceId + '/billing?payment=success');
  form.set('cancel_url', input.appUrl + '/app/' + input.workspaceId + '/billing?payment=cancelled');
  form.set('client_reference_id', input.reference);
  form.set('line_items[0][quantity]', '1');
  form.set('line_items[0][price_data][currency]', input.currency.toLowerCase());
  form.set('line_items[0][price_data][unit_amount]', String(Math.round(Number(input.amount) * 100)));
  form.set('line_items[0][price_data][product_data][name]', 'GMMS subscription invoice ' + input.invoiceNumber);
  if (input.customerEmail) form.set('customer_email', input.customerEmail);
  form.set('metadata[invoiceId]', input.invoiceId);
  form.set('metadata[reference]', input.reference);
  const response = await fetch('https://api.stripe.com/v1/checkout/sessions', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + secret,
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body: form.toString()
  });
  const payload = (await response.json().catch(() => ({}))) as { id?: string; url?: string };
  if (!response.ok || !payload.url) {
    throw new AppError('GATEWAY_ERROR', 'Stripe could not create the checkout session.', { httpStatus: 502 });
  }
  return { checkoutUrl: payload.url, providerRef: payload.id ?? null, instructions: null, extra: null };
}

async function createPayPalCheckout(input: GatewayCheckoutRequest): Promise<GatewayCheckout> {
  const clientId = requireEnv('PAYPAL_CLIENT_ID');
  const clientSecret = requireEnv('PAYPAL_CLIENT_SECRET');
  const base = envValue('PAYPAL_API_BASE') || 'https://api-m.paypal.com';
  const tokenResponse = await fetch(base + '/v1/oauth2/token', {
    method: 'POST',
    headers: {
      Authorization: 'Basic ' + Buffer.from(clientId + ':' + clientSecret).toString('base64'),
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body: 'grant_type=client_credentials'
  });
  const tokenPayload = (await tokenResponse.json().catch(() => ({}))) as { access_token?: string };
  if (!tokenResponse.ok || !tokenPayload.access_token) {
    throw new AppError('GATEWAY_ERROR', 'PayPal authentication failed.', { httpStatus: 502 });
  }
  const order = await postJson<{ id?: string; links?: Array<{ rel?: string; href?: string }> }>(
    base + '/v2/checkout/orders',
    {
      intent: 'CAPTURE',
      purchase_units: [
        {
          reference_id: input.reference,
          custom_id: input.reference,
          description: 'GMMS subscription invoice ' + input.invoiceNumber,
          amount: { currency_code: input.currency, value: input.amount }
        }
      ],
      application_context: {
        return_url: input.appUrl + '/app/' + input.workspaceId + '/billing?payment=success',
        cancel_url: input.appUrl + '/app/' + input.workspaceId + '/billing?payment=cancelled'
      }
    },
    { Authorization: 'Bearer ' + tokenPayload.access_token }
  );
  const approve = order.links?.find((link) => link.rel === 'approve')?.href ?? null;
  if (!order.id || !approve) {
    throw new AppError('GATEWAY_ERROR', 'PayPal could not create the order.', { httpStatus: 502 });
  }
  return { checkoutUrl: approve, providerRef: order.id, instructions: null, extra: null };
}

async function createSslcommerzCheckout(input: GatewayCheckoutRequest): Promise<GatewayCheckout> {
  const storeId = requireEnv('SSLCOMMERZ_STORE_ID');
  const storePassword = requireEnv('SSLCOMMERZ_STORE_PASSWORD');
  const base = envValue('SSLCOMMERZ_API_BASE') || 'https://securepay.sslcommerz.com';
  const form = new URLSearchParams();
  form.set('store_id', storeId);
  form.set('store_passwd', storePassword);
  form.set('total_amount', input.amount);
  form.set('currency', input.currency);
  form.set('tran_id', input.reference);
  form.set('success_url', input.appUrl + '/api/webhooks/payments/sslcommerz');
  form.set('fail_url', input.appUrl + '/api/webhooks/payments/sslcommerz');
  form.set('cancel_url', input.appUrl + '/api/webhooks/payments/sslcommerz');
  form.set('cus_name', input.customerName ?? 'GMMS customer');
  form.set('cus_email', input.customerEmail ?? 'billing@gmms.local');
  form.set('cus_add1', 'N/A');
  form.set('cus_city', 'Dhaka');
  form.set('cus_country', 'Bangladesh');
  form.set('shipping_method', 'NO');
  form.set('product_name', 'GMMS subscription invoice ' + input.invoiceNumber);
  form.set('product_category', 'subscription');
  form.set('product_profile', 'general');
  const response = await fetch(base + '/gwprocess/v4/api.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form.toString()
  });
  const payload = (await response.json().catch(() => ({}))) as { GatewayPageURL?: string; sessionkey?: string };
  if (!response.ok || !payload.GatewayPageURL) {
    throw new AppError('GATEWAY_ERROR', 'SSLCOMMERZ could not start the checkout.', { httpStatus: 502 });
  }
  return { checkoutUrl: payload.GatewayPageURL, providerRef: payload.sessionkey ?? null, instructions: null, extra: null };
}

async function createBkashCheckout(input: GatewayCheckoutRequest): Promise<GatewayCheckout> {
  const base = requireEnv('BKASH_BASE_URL');
  const appKey = requireEnv('BKASH_APP_KEY');
  const appSecret = requireEnv('BKASH_APP_SECRET');
  const username = requireEnv('BKASH_USERNAME');
  const password = requireEnv('BKASH_PASSWORD');
  const token = await postJson<{ id_token?: string }>(
    base + '/tokenized/checkout/token/grant',
    { app_key: appKey, app_secret: appSecret },
    {
      username,
      password,
      'X-APP-Key': appKey
    }
  );
  if (!token.id_token) throw new AppError('GATEWAY_ERROR', 'bKash authentication failed.', { httpStatus: 502 });
  const payment = await postJson<{ bkashURL?: string; paymentID?: string }>(
    base + '/tokenized/checkout/create',
    {
      amount: input.amount,
      currency: input.currency,
      intent: 'sale',
      merchantInvoiceNumber: input.invoiceNumber,
      merchantAssociationInfo: input.reference,
      callbackURL: input.appUrl + '/api/webhooks/payments/bkash'
    },
    { Authorization: token.id_token, 'X-APP-Key': appKey }
  );
  if (!payment.paymentID || !payment.bkashURL) {
    throw new AppError('GATEWAY_ERROR', 'bKash could not create the payment.', { httpStatus: 502 });
  }
  return { checkoutUrl: payment.bkashURL, providerRef: payment.paymentID, instructions: null, extra: null };
}

export async function createGatewayCheckout(
  provider: PaymentProvider,
  input: GatewayCheckoutRequest
): Promise<GatewayCheckout> {
  if (provider === 'bank_transfer') {
    return {
      checkoutUrl: null,
      providerRef: null,
      instructions:
        input.config && typeof input.config.instructions === 'string'
          ? input.config.instructions
          : 'Transfer the invoice amount to the bank account shown on the invoice, then submit the transfer reference for verification.',
      extra: null
    };
  }
  if (input.mode === 'SANDBOX') {
    return {
      checkoutUrl: input.appUrl + '/api/payments/sandbox/checkout?reference=' + encodeURIComponent(input.reference),
      providerRef: 'sbx_' + input.reference.toLowerCase(),
      instructions: null,
      extra: null
    };
  }
  switch (provider) {
    case 'stripe':
      return createStripeCheckout(input);
    case 'paypal':
      return createPayPalCheckout(input);
    case 'sslcommerz':
      return createSslcommerzCheckout(input);
    case 'bkash':
      return createBkashCheckout(input);
    case 'nagad':
      throw new AppError(
        'GATEWAY_LIVE_NOT_READY',
        'Nagad live checkout requires the merchant RSA key pair issued during onboarding. Use the sandbox configuration until those credentials are provisioned.',
        { httpStatus: 503 }
      );
  }
}

async function verifyPayPalWebhook(rawBody: string, headers: Headers): Promise<Record<string, unknown>> {
  const clientId = requireEnv('PAYPAL_CLIENT_ID');
  const clientSecret = requireEnv('PAYPAL_CLIENT_SECRET');
  const webhookId = requireEnv('PAYPAL_WEBHOOK_ID');
  const base = envValue('PAYPAL_API_BASE') || 'https://api-m.paypal.com';
  const tokenResponse = await fetch(base + '/v1/oauth2/token', {
    method: 'POST',
    headers: {
      Authorization: 'Basic ' + Buffer.from(clientId + ':' + clientSecret).toString('base64'),
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body: 'grant_type=client_credentials'
  });
  const tokenPayload = (await tokenResponse.json().catch(() => ({}))) as { access_token?: string };
  if (!tokenResponse.ok || !tokenPayload.access_token) {
    throw new AppError('GATEWAY_ERROR', 'PayPal authentication failed.', { httpStatus: 502 });
  }
  const verification = await postJson<{ verification_status?: string }>(
    base + '/v1/notifications/verify-webhook-signature',
    {
      auth_algo: headers.get('paypal-auth-algo'),
      cert_url: headers.get('paypal-cert-url'),
      transmission_id: headers.get('paypal-transmission-id'),
      transmission_sig: headers.get('paypal-transmission-sig'),
      transmission_time: headers.get('paypal-transmission-time'),
      webhook_id: webhookId,
      webhook_event: JSON.parse(rawBody)
    },
    { Authorization: 'Bearer ' + tokenPayload.access_token }
  );
  if (verification.verification_status !== 'SUCCESS') {
    throw new AppError('INVALID_SIGNATURE', 'PayPal webhook signature verification failed.', { httpStatus: 401 });
  }
  return JSON.parse(rawBody) as Record<string, unknown>;
}

async function parseLiveEvent(provider: PaymentProvider, rawBody: string, headers: Headers): Promise<PaymentEvent> {
  if (provider === 'stripe') {
    if (!verifyStripeSignature(rawBody, headers)) {
      throw new AppError('INVALID_SIGNATURE', 'Invalid Stripe webhook signature.', { httpStatus: 401 });
    }
    return parseStripeEvent(rawBody);
  }
  if (provider === 'paypal') {
    const payload = await verifyPayPalWebhook(rawBody, headers);
    const resource = (payload.resource ?? {}) as Record<string, unknown>;
    const rawType = String(payload.event_type ?? '');
    const succeeded = rawType === 'CHECKOUT.ORDER.APPROVED' || rawType === 'PAYMENT.CAPTURE.COMPLETED';
    const purchase = Array.isArray(resource.purchase_units) ? (resource.purchase_units[0] as Record<string, unknown>) : null;
    const amount = purchase && purchase.amount ? (purchase.amount as Record<string, unknown>) : null;
    return {
      eventId: String(payload.id ?? ''),
      type: succeeded ? 'PAYMENT_SUCCEEDED' : rawType.includes('DENIED') || rawType.includes('FAILED') ? 'PAYMENT_FAILED' : 'IGNORED',
      reference:
        typeof resource.custom_id === 'string'
          ? resource.custom_id
          : typeof resource.invoice_id === 'string'
            ? resource.invoice_id
            : null,
      providerPaymentId: typeof resource.id === 'string' ? resource.id : null,
      amount: amount ? normalizeAmount(amount.value) : null,
      currency: amount ? normalizeCurrency(amount.currency_code) : null,
      paidAt: normalizeDate(payload.create_time),
      rawType
    };
  }
  if (provider === 'sslcommerz') {
    // SSLCOMMERZ posts form-encoded IPN; the validator API is the source of truth.
    const params = new URLSearchParams(rawBody);
    const storeId = requireEnv('SSLCOMMERZ_STORE_ID');
    const storePassword = requireEnv('SSLCOMMERZ_STORE_PASSWORD');
    const base = envValue('SSLCOMMERZ_API_BASE') || 'https://securepay.sslcommerz.com';
    const valId = params.get('val_id');
    if (!valId) throw new AppError('VALIDATION_ERROR', 'Missing SSLCOMMERZ val_id.', { httpStatus: 422 });
    const url =
      base + '/validator/api/validationserverAPI.php?val_id=' + encodeURIComponent(valId) +
      '&store_id=' + encodeURIComponent(storeId) +
      '&store_passwd=' + encodeURIComponent(storePassword) +
      '&format=json';
    const response = await fetch(url);
    const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    const status = String(payload.status ?? '');
    const valid = status === 'VALID' || status === 'VALIDATED' || status === 'VALIDATED_SUCCESS';
    return {
      eventId: 'sslcommerz_' + (valId || params.get('tran_id') || ''),
      type: valid ? 'PAYMENT_SUCCEEDED' : 'PAYMENT_FAILED',
      reference: params.get('tran_id'),
      providerPaymentId: typeof payload.bank_tran_id === 'string' ? payload.bank_tran_id : valId,
      amount: normalizeAmount(payload.amount ?? params.get('amount')),
      currency: normalizeCurrency(payload.currency ?? params.get('currency')),
      paidAt: normalizeDate(payload.tran_date),
      rawType: status || 'sslcommerz'
    };
  }
  if (provider === 'bkash') {
    // bKash callback carries paymentID; executing the payment confirms the state with bKash.
    const raw = JSON.parse(rawBody) as Record<string, unknown>;
    const paymentId = typeof raw.paymentID === 'string' ? raw.paymentID : (new URLSearchParams(rawBody)).get('paymentID');
    if (!paymentId) throw new AppError('VALIDATION_ERROR', 'Missing bKash paymentID.', { httpStatus: 422 });
    const base = requireEnv('BKASH_BASE_URL');
    const token = await postJson<{ id_token?: string }>(
      base + '/tokenized/checkout/token/grant',
      { app_key: requireEnv('BKASH_APP_KEY'), app_secret: requireEnv('BKASH_APP_SECRET') },
      { username: requireEnv('BKASH_USERNAME'), password: requireEnv('BKASH_PASSWORD'), 'X-APP-Key': requireEnv('BKASH_APP_KEY') }
    );
    if (!token.id_token) throw new AppError('GATEWAY_ERROR', 'bKash authentication failed.', { httpStatus: 502 });
    const executed = await postJson<Record<string, unknown>>(
      base + '/tokenized/checkout/execute',
      { paymentID: paymentId },
      { Authorization: token.id_token, 'X-APP-Key': requireEnv('BKASH_APP_KEY') }
    );
    const completed = executed.transactionStatus === 'Completed';
    return {
      eventId: 'bkash_' + paymentId,
      type: completed ? 'PAYMENT_SUCCEEDED' : executed.transactionStatus === 'Failed' ? 'PAYMENT_FAILED' : 'IGNORED',
      reference: typeof executed.merchantAssociationInfo === 'string' ? executed.merchantAssociationInfo : null,
      providerPaymentId: typeof executed.trxID === 'string' ? executed.trxID : paymentId,
      amount: normalizeAmount(executed.amount),
      currency: normalizeCurrency(executed.currency) ?? 'BDT',
      paidAt: normalizeDate(executed.paymentExecuteTime),
      rawType: String(executed.transactionStatus ?? 'bkash')
    };
  }
  // nagad and any future sandbox-only provider: verified signed payload.
  if (!verifyGenericSignature(provider, rawBody, headers)) {
    throw new AppError('INVALID_SIGNATURE', 'Invalid payment webhook signature.', { httpStatus: 401 });
  }
  return parseSandboxEvent(rawBody, headers);
}

export async function parsePaymentWebhook(
  provider: PaymentProvider,
  mode: GatewayMode,
  rawBody: string,
  headers: Headers
): Promise<PaymentEvent> {
  if (mode === 'SANDBOX') {
    if (!verifyGenericSignature(provider, rawBody, headers)) {
      throw new AppError('INVALID_SIGNATURE', 'Invalid payment webhook signature.', { httpStatus: 401 });
    }
    return parseSandboxEvent(rawBody, headers);
  }
  return parseLiveEvent(provider, rawBody, headers);
}

export function isPaymentProvider(value: string): value is PaymentProvider {
  return (PAYMENT_PROVIDERS as readonly string[]).includes(value);
}
