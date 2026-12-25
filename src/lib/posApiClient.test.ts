import { describe, expect, it, vi, afterEach } from 'vitest';
import {
  isValidPurchaseAmendmentRequest,
  isValidPurchaseAmendmentSave,
  previewPurchaseAmendment,
  savePurchaseAmendment,
  posFetch,
} from './posApiClient';

const VALID_RECEIPT_ID = 'direct_' + 'a'.repeat(64);
const VALID_TOKEN = 'b'.repeat(64);

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('posApiClient PR #129 contract', () => {
  it('always sends credentials: include and cache: no-store', async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    }));
    vi.stubGlobal('fetch', fetchMock);

    await posFetch('/api/candidate/session', { method: 'GET', token: 'tok' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0];
    expect(init?.credentials).toBe('include');
    expect(init?.cache).toBe('no-store');
    expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer tok');
  });

  it('validates purchaseAmendmentPreview request strictly per PR #129 schema', () => {
    expect(isValidPurchaseAmendmentRequest({
      receiptId: VALID_RECEIPT_ID,
      expectedTotalPaise: 5000,
      correctedTotalPaise: 4200,
      reason: 'Supplier revised billed rate',
    })).toBe(true);

    // Must be strictly lower than original
    expect(isValidPurchaseAmendmentRequest({
      receiptId: VALID_RECEIPT_ID,
      expectedTotalPaise: 5000,
      correctedTotalPaise: 5000,
      reason: 'Same total not allowed',
    })).toBe(false);

    // Extra keys rejected
    expect(isValidPurchaseAmendmentRequest({
      receiptId: VALID_RECEIPT_ID,
      expectedTotalPaise: 5000,
      correctedTotalPaise: 4000,
      reason: 'Valid reason',
      extra: true,
    })).toBe(false);

    // Reason too short rejected
    expect(isValidPurchaseAmendmentRequest({
      receiptId: VALID_RECEIPT_ID,
      expectedTotalPaise: 5000,
      correctedTotalPaise: 4000,
      reason: 'no',
    })).toBe(false);
  });

  it('validates purchaseAmendmentSave token format strictly', () => {
    expect(isValidPurchaseAmendmentSave({
      receiptId: VALID_RECEIPT_ID,
      expectedTotalPaise: 5000,
      correctedTotalPaise: 4200,
      reason: 'Invoice credit note verified',
      token: VALID_TOKEN,
    })).toBe(true);

    expect(isValidPurchaseAmendmentSave({
      receiptId: VALID_RECEIPT_ID,
      expectedTotalPaise: 5000,
      correctedTotalPaise: 4200,
      reason: 'Invoice credit note verified',
      token: 'not-a-hex-token',
    })).toBe(false);
  });

  it('routes purchaseAmendmentPreview and purchaseAmendmentSave to /api/candidate/owner-admin', async () => {
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      const parsed = JSON.parse(String(init?.body ?? '{}'));
      if (parsed.op === 'purchaseAmendmentPreview') {
        return new Response(JSON.stringify({
          ok: true,
          result: { status: 'preview_only', canPost: true, token: VALID_TOKEN, message: 'Review ready' },
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      return new Response(JSON.stringify({
        ok: true,
        result: { status: 'saved', receiptId: VALID_RECEIPT_ID },
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    });
    vi.stubGlobal('fetch', fetchMock);

    const preview = await previewPurchaseAmendment('tok', {
      receiptId: VALID_RECEIPT_ID,
      expectedTotalPaise: 5000,
      correctedTotalPaise: 4200,
      reason: 'Verified invoice discount',
    });
    expect(preview.body.ok).toBe(true);
    expect(preview.body.result?.token).toBe(VALID_TOKEN);

    const saved = await savePurchaseAmendment('tok', {
      receiptId: VALID_RECEIPT_ID,
      expectedTotalPaise: 5000,
      correctedTotalPaise: 4200,
      reason: 'Verified invoice discount',
      token: VALID_TOKEN,
    });
    expect(saved.body.ok).toBe(true);
    expect(saved.body.result?.status).toBe('saved');

    for (const [url, init] of fetchMock.mock.calls) {
      expect(url.endsWith('/api/candidate/owner-admin')).toBe(true);
      expect(init?.credentials).toBe('include');
      expect(init?.cache).toBe('no-store');
    }
  });

  it('keeps loopback harnesses same-origin when VITE_API_BASE_URL is unset and preserves Render fallback on preview hosts', async () => {
    const { resolveApiBaseUrl, DEFAULT_RENDER_BACKEND_URL } = await import('./apiBase');

    // Isolated loopback browser tests (no VITE_API_BASE_URL) stay same-origin.
    expect(resolveApiBaseUrl(undefined, { origin: 'http://127.0.0.1:41234', hostname: '127.0.0.1' })).toEqual({ url: '', error: null });
    expect(resolveApiBaseUrl('', { origin: 'http://localhost:41234', hostname: 'localhost' })).toEqual({ url: '', error: null });

    // Explicit VITE_API_BASE_URL still wins on loopback (local Vite dev with .env).
    expect(resolveApiBaseUrl(DEFAULT_RENDER_BACKEND_URL, { origin: 'http://localhost:3000', hostname: 'localhost' })).toEqual({
      url: DEFAULT_RENDER_BACKEND_URL,
      error: null,
    });

    // Non-loopback preview hosts fall back to Render backend.
    expect(resolveApiBaseUrl(undefined, { origin: 'https://ais-dev-example.run.app', hostname: 'ais-dev-example.run.app' })).toEqual({
      url: DEFAULT_RENDER_BACKEND_URL,
      error: null,
    });

    // Approved POS origins always stay same-origin.
    expect(resolveApiBaseUrl(DEFAULT_RENDER_BACKEND_URL, { origin: 'https://pos.96degree.co.in', hostname: 'pos.96degree.co.in' })).toEqual({
      url: '',
      error: null,
    });
  });
});
