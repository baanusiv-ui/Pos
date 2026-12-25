/**
 * Standalone frontend API origin resolver & connection diagnostics.
 *
 * Verified live Paanagam backend origins:
 *   - Render backend: https://paanagam-pos-supabase-candidate.onrender.com
 *   - Production proxy: https://pos.96degree.co.in
 *
 * Uses VITE_API_BASE_URL when configured (defaulting to the verified Render origin
 * outside approved same-origin hosts). Stays same-origin on approved POS hosts
 * so Sec-Fetch-Site: same-origin and __Host-pos-google-owner cookies remain intact.
 */
export const DEFAULT_RENDER_BACKEND_URL = 'https://paanagam-pos-supabase-candidate.onrender.com';

export const APPROVED_POS_ORIGINS = Object.freeze([
  'https://pos.96degree.co.in',
  'https://paanagam-pos-supabase-candidate.onrender.com',
]);

interface NormalizedResult {
  url: string;
  error: string | null;
}

function normalizeApiBaseUrl(raw: unknown): NormalizedResult {
  if (typeof raw !== 'string') return { url: '', error: null };
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return { url: '', error: null };
  try {
    const parsed = new URL(trimmed);
    const isHttps = parsed.protocol === 'https:';
    const isLocalHttp =
      parsed.protocol === 'http:' &&
      ['localhost', '127.0.0.1'].includes(parsed.hostname.toLowerCase());
    if (!isHttps && !isLocalHttp) {
      return {
        url: '',
        error: `VITE_API_BASE_URL must use HTTPS (got "${parsed.protocol}//${parsed.host}"). Only localhost may use HTTP.`,
      };
    }
    const cleanPath = parsed.pathname === '/' ? '' : parsed.pathname.replace(/\/+$/, '');
    return { url: parsed.origin + cleanPath, error: null };
  } catch {
    return {
      url: '',
      error: `VITE_API_BASE_URL is not a valid URL: "${trimmed}".`,
    };
  }
}

export function resolveApiBaseUrl(
  rawEnv: unknown,
  loc?: { origin: string; hostname: string } | null,
): NormalizedResult {
  const normalized = normalizeApiBaseUrl(rawEnv);
  if (normalized.error) return normalized;

  if (loc) {
    // Stay same-origin on approved hosts so Sec-Fetch-Site: same-origin and
    // __Host-pos-google-owner cookies work without cross-origin restrictions.
    if (APPROVED_POS_ORIGINS.includes(loc.origin)) {
      return { url: '', error: null };
    }
  }

  // Always target the configured Render origin when explicitly configured
  // (for example .env during local Vite dev/preview or Cloudflare Pages).
  if (normalized.url) {
    return normalized;
  }

  // Isolated loopback test harnesses (127.0.0.1/localhost without
  // VITE_API_BASE_URL) serve local Express APIs on the same origin.
  const host = loc?.hostname?.toLowerCase();
  if (host === '127.0.0.1' || host === 'localhost' || host === '[::1]') {
    return { url: '', error: null };
  }

  return { url: DEFAULT_RENDER_BACKEND_URL, error: null };
}

function resolveBaseUrl(): NormalizedResult {
  const rawEnv = (import.meta as { env?: Record<string, unknown> }).env?.VITE_API_BASE_URL;
  const loc = typeof window !== 'undefined' ? window.location : null;
  return resolveApiBaseUrl(rawEnv, loc);
}

const resolved = resolveBaseUrl();

export const API_BASE_URL = resolved.url;
export const API_BASE_URL_ERROR = resolved.error;
const rawConfiguredViteUrl = (import.meta as { env?: Record<string, unknown> }).env?.VITE_API_BASE_URL;
export const CONFIGURED_VITE_API_BASE_URL =
  typeof rawConfiguredViteUrl === 'string' && rawConfiguredViteUrl.trim()
    ? rawConfiguredViteUrl.trim().replace(/\/+$/, '')
    : DEFAULT_RENDER_BACKEND_URL;

export function apiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${API_BASE_URL}${normalizedPath}`;
}

export function isCrossOriginApi(): boolean {
  if (!API_BASE_URL || typeof window === 'undefined') return false;
  try {
    return new URL(API_BASE_URL).origin !== window.location.origin;
  } catch {
    return false;
  }
}

export function currentOrigin(): string {
  return typeof window !== 'undefined' ? window.location.origin : '';
}

export function isApprovedPosOrigin(): boolean {
  return APPROVED_POS_ORIGINS.includes(currentOrigin());
}

export function describeApiTarget(): string {
  if (API_BASE_URL) return API_BASE_URL;
  return currentOrigin() || DEFAULT_RENDER_BACKEND_URL;
}

export type ServerCapabilities = {
  googleOnly: boolean;
  cashRelease: boolean;
  purchaseAmendmentEnabled: boolean;
  websiteMenuSyncEnabled: boolean;
  metaReceiptsEnabled: boolean;
  pbosExchangeEnabled: boolean;
};

export type CandidateConfig = {
  ownerPreview?: boolean;
  publishableKey: string;
  googleOwnerClientId?: string;
  googleLoginPreview?: boolean;
  previewAuthEnabled?: boolean;
  capabilities?: ServerCapabilities;
};

export type ConnectionFailure = {
  code:
    | 'INVALID_API_BASE_URL'
    | 'TIMEOUT'
    | 'CORS_OR_NETWORK'
    | 'NON_JSON_RESPONSE'
    | 'HTTP_ERROR'
    | 'INVALID_CONFIG';
  titleEn: string;
  titleTa: string;
  detailEn: string;
  detailTa: string;
  endpoint: string;
  target: string;
  origin: string;
  httpStatus?: number;
};

export class BackendConnectionError extends Error {
  readonly failure: ConnectionFailure;
  constructor(failure: ConnectionFailure) {
    super(`${failure.code}: ${failure.detailEn}`);
    this.name = 'BackendConnectionError';
    this.failure = failure;
  }
}

const COLD_START_HINT_MS = 4000;
const CONFIG_TIMEOUT_MS = 45000;

export async function fetchCandidateConfig(
  onSlow?: () => void
): Promise<CandidateConfig> {
  const endpoint = apiUrl('/api/candidate/config');
  const target = describeApiTarget();
  const origin = currentOrigin();

  if (API_BASE_URL_ERROR) {
    throw new BackendConnectionError({
      code: 'INVALID_API_BASE_URL',
      titleEn: 'Invalid backend URL configuration',
      titleTa: 'தவறான பின்புற முகவரி அமைப்பு',
      detailEn: API_BASE_URL_ERROR,
      detailTa: API_BASE_URL_ERROR,
      endpoint,
      target,
      origin,
    });
  }

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), CONFIG_TIMEOUT_MS);
  const slowTimer = onSlow ? window.setTimeout(onSlow, COLD_START_HINT_MS) : undefined;

  let response: Response;
  try {
    response = await fetch(endpoint, {
      cache: 'no-store',
      credentials: 'omit',
      signal: controller.signal,
    });
  } catch (err) {
    const isAbort = err instanceof DOMException && err.name === 'AbortError';
    if (isAbort) {
      throw new BackendConnectionError({
        code: 'TIMEOUT',
        titleEn: 'Backend did not respond in time',
        titleTa: 'பின்புற சேவையகம் நேரத்திற்குள் பதிலளிக்கவில்லை',
        detailEn:
          `Timed out after ${CONFIG_TIMEOUT_MS / 1000}s waiting for ${target}. ` +
          'The Render free-tier service may still be waking up. Wait a moment and retry.',
        detailTa:
          `${CONFIG_TIMEOUT_MS / 1000} வினாடிகளுக்கு மேல் ${target} பதிலளிக்கவில்லை. ` +
          'Render சேவையகம் தொடங்கிக் கொண்டிருக்கலாம். சற்றுப் பிறகு மீண்டும் முயற்சிக்கவும்.',
        endpoint,
        target,
        origin,
      });
    }
    const crossOrigin = isCrossOriginApi();
    throw new BackendConnectionError({
      code: 'CORS_OR_NETWORK',
      titleEn: crossOrigin ? 'Blocked by CORS or network error' : 'Cannot reach backend service',
      titleTa: crossOrigin ? 'CORS தடுப்பு அல்லது இணையப் பிழை' : 'பின்புற சேவையகத்தைத் தொடர்புகொள்ள முடியவில்லை',
      detailEn: crossOrigin
        ? `Browser blocked or failed connecting from ${origin} to ${target}. ` +
          `Add "${origin}" to the Render backend CORS allowlist (Access-Control-Allow-Origin) and ownerOrigins, or open https://pos.96degree.co.in or ${DEFAULT_RENDER_BACKEND_URL}.`
        : `Network request to ${endpoint} failed (${err instanceof Error ? err.message : 'network error'}). Check internet connectivity and backend availability.`,
      detailTa: crossOrigin
        ? `${origin} இலிருந்து ${target} க்கு இணைப்பு CORS அல்லது இணையப் பிழையால் தடுக்கப்பட்டது. ` +
          'அங்கீகரிக்கப்பட்ட https://pos.96degree.co.in அல்லது https://paanagam-pos-supabase-candidate.onrender.com முகவரியைப் பயன்படுத்தவும்.'
        : `${endpoint} இணைப்பு தோல்வியடைந்தது. இணைய இணைப்பையும் சேவையக நிலையையும் சரிபார்க்கவும்.`,
      endpoint,
      target,
      origin,
    });
  } finally {
    window.clearTimeout(timer);
    if (slowTimer !== undefined) window.clearTimeout(slowTimer);
  }

  const contentType = response.headers.get('content-type') || '';
  if (!response.ok) {
    let serverDetail = '';
    try {
      const text = await response.text();
      if (text && contentType.includes('application/json')) {
        const parsed = JSON.parse(text) as { code?: string; error?: string };
        serverDetail = parsed.error || parsed.code || '';
      }
    } catch {
      /* ignore unreadable error body */
    }
    throw new BackendConnectionError({
      code: 'HTTP_ERROR',
      titleEn: `Backend returned HTTP ${response.status}`,
      titleTa: `பின்புற சேவையகம் HTTP ${response.status} பிழையைத் திருப்பியது`,
      detailEn: serverDetail
        ? `${endpoint} responded with HTTP ${response.status}: ${serverDetail}`
        : response.status === 404
          ? `${endpoint} was not found (HTTP 404). Verify VITE_API_BASE_URL points to the Paanagam Render backend (${DEFAULT_RENDER_BACKEND_URL}).`
          : response.status >= 502 && response.status <= 504
            ? `Backend gateway error (HTTP ${response.status}) reaching ${target}. The Render service may be restarting or unavailable.`
            : `${endpoint} responded with HTTP ${response.status}.`,
      detailTa:
        response.status === 404
          ? `${endpoint} கிடைக்கவில்லை (HTTP 404). VITE_API_BASE_URL அமைப்பைச் சரிபார்க்கவும்.`
          : `சேவையகம் HTTP ${response.status} பிழையைத் திருப்பியது. சற்றுப் பிறகு மீண்டும் முயற்சிக்கவும்.`,
      endpoint,
      target,
      origin,
      httpStatus: response.status,
    });
  }

  if (!contentType.toLowerCase().includes('application/json')) {
    throw new BackendConnectionError({
      code: 'NON_JSON_RESPONSE',
      titleEn: 'Backend endpoint returned non-JSON response',
      titleTa: 'பின்புற முகவரி தவறான பதிலை (JSON அல்ல) அனுப்பியது',
      detailEn:
        `${endpoint} returned "${contentType || 'unknown content-type'}" instead of JSON. ` +
        'This usually means API calls are hitting the static frontend instead of the Render backend.',
      detailTa:
        `${endpoint} JSON-க்குப் பதிலாக "${contentType || 'unknown'}" வழங்கியது. ` +
        'VITE_API_BASE_URL அல்லது proxy அமைப்பைச் சரிபார்க்கவும்.',
      endpoint,
      target,
      origin,
      httpStatus: response.status,
    });
  }

  const cfg = (await response.json()) as Partial<CandidateConfig>;
  if (
    !cfg ||
    typeof cfg.publishableKey !== 'string' ||
    !/^sb_publishable_[A-Za-z0-9_-]+$/.test(cfg.publishableKey)
  ) {
    throw new BackendConnectionError({
      code: 'INVALID_CONFIG',
      titleEn: 'Invalid authentication configuration from backend',
      titleTa: 'பின்புற சேவையகத்தில் இருந்து தவறான அங்கீகார அமைப்பு',
      detailEn:
        `Connected to ${target}, but /api/candidate/config did not return a valid Supabase publishable key.`,
      detailTa:
        `${target} இணைக்கப்பட்டது, ஆனால் சரியான Supabase publishable key கிடைக்கவில்லை.`,
      endpoint,
      target,
      origin,
      httpStatus: response.status,
    });
  }

  return cfg as CandidateConfig;
}

export function describeGoogleOwnerError(reason: string, ta: boolean): { message: string; showApprovedOrigins: boolean } {
  const origin = currentOrigin() || 'this origin';
  switch (reason) {
    case 'ORIGIN_DENIED':
      return {
        message: ta
          ? `${origin} முகவரி Google உரிமையாளர் உள்நுழைவிற்கு பின்புற சேவையகத்தில் அங்கீகரிக்கப்படவில்லை (ORIGIN_DENIED). அங்கீகரிக்கப்பட்ட முகவரிகளில் ஒன்றைத் திறக்கவும்.`
          : `Origin "${origin}" is not approved by the backend for Google Owner sign-in (ORIGIN_DENIED). The live backend only accepts https://pos.96degree.co.in and https://paanagam-pos-supabase-candidate.onrender.com (same-origin).`,
        showApprovedOrigins: true,
      };
    case 'SITE_DENIED':
      return {
        message: ta
          ? 'குறுக்கு-தள (cross-site) கோரிக்கை பின்புற சேவையகத்தால் தடுக்கப்பட்டது (SITE_DENIED). அங்கீகரிக்கப்பட்ட முகவரியை நேரடியாகத் திறக்கவும்.'
          : 'Cross-site request blocked by the backend security policy (SITE_DENIED). Google Owner sign-in requires a same-origin request from an approved POS host.',
        showApprovedOrigins: true,
      };
    case 'COOKIE_MISSING':
      return {
        message: ta
          ? 'அங்கீகாரக் குக்கீ கிடைக்கவில்லை (COOKIE_MISSING). இந்தத் தளத்திற்கு cookies அனுமதித்து மீண்டும் முயற்சிக்கவும்.'
          : 'Security challenge cookie was missing (COOKIE_MISSING). Allow cookies for this site and retry.',
        showApprovedOrigins: !isApprovedPosOrigin(),
      };
    case 'RATE_LIMIT':
      return {
        message: ta
          ? 'அதிக முயற்சிகள் (RATE_LIMIT). ஒரு நிமிடம் காத்திருந்து மீண்டும் முயற்சிக்கவும்.'
          : 'Too many sign-in attempts (RATE_LIMIT). Wait one minute before retrying.',
        showApprovedOrigins: false,
      };
    case 'NETWORK':
      return {
        message: ta
          ? 'பின்புற சேவையகத்தைத் தொடர்புகொள்ள முடியவில்லை அல்லது CORS தடுப்பு (NETWORK). இணைய இணைப்பையும் முகவரியையும் சரிபார்க்கவும்.'
          : `Could not reach /api/candidate/google-owner on ${describeApiTarget()} (NETWORK). This may be a network issue, Render cold start, or CORS block from "${origin}".`,
        showApprovedOrigins: !isApprovedPosOrigin(),
      };
    case 'GIS_LOAD':
      return {
        message: ta
          ? 'Google Identity Services ஸ்கிரிப்ட் ஏற்ற முடியவில்லை (GIS_LOAD). விளம்பரத் தடுப்பான் அல்லது இணைய இணைப்பைச் சரிபார்க்கவும்.'
          : 'Failed to load Google Sign-In script from accounts.google.com (GIS_LOAD). Check network/content blockers and retry.',
        showApprovedOrigins: false,
      };
    case 'GIS_TIMEOUT':
      return {
        message: ta
          ? 'Google உள்நுழைவு நேர வரம்பை மீறியது (GIS_TIMEOUT). மீண்டும் முயற்சிக்கவும்.'
          : 'Google Sign-In initialization timed out (GIS_TIMEOUT). The backend may be waking up—retry in a few seconds.',
        showApprovedOrigins: false,
      };
    case 'GIS_INIT':
      return {
        message: ta
          ? 'Google உள்நுழைவு பொத்தானைத் தொடங்க முடியவில்லை (GIS_INIT).'
          : 'Could not initialize the Google Sign-In button (GIS_INIT). Verify this origin is listed in Google OAuth authorized JavaScript origins.',
        showApprovedOrigins: !isApprovedPosOrigin(),
      };
    case 'EXCHANGE_DENIED':
      return {
        message: ta
          ? 'Google கணக்கு சரிபார்ப்பு நிராகரிக்கப்பட்டது (EXCHANGE_DENIED). அங்கீகரிக்கப்பட்ட உரிமையாளர் கணக்கைப் பயன்படுத்தவும்.'
          : 'Google sign-in exchange was rejected by the backend (EXCHANGE_DENIED). Confirm you selected an approved owner Google account.',
        showApprovedOrigins: false,
      };
    case 'CHALLENGE_EXPIRED':
    case 'CHALLENGE_INVALID':
      return {
        message: ta
          ? `உள்நுழைவு சவால் காலாவதியானது (${reason}). மீண்டும் முயற்சிக்கவும்.`
          : `Sign-in security challenge expired or was invalid (${reason}). Retry to start a fresh challenge.`,
        showApprovedOrigins: false,
      };
    case 'SESSION_INSTALL':
      return {
        message: ta
          ? 'Supabase அமர்வைச் சேமிக்க முடியவில்லை (SESSION_INSTALL). sessionStorage அனுமதிக்கப்பட்டுள்ளதா எனச் சரிபார்க்கவும்.'
          : 'Could not install the Supabase session in this browser (SESSION_INSTALL). Ensure sessionStorage is allowed and retry.',
        showApprovedOrigins: false,
      };
    case 'BROKER_UNAVAILABLE':
      return {
        message: ta
          ? 'உரிமையாளர் அங்கீகாரச் சேவை தற்காலிகமாகக் கிடைக்கவில்லை (BROKER_UNAVAILABLE).'
          : 'Backend Google owner authentication broker is temporarily unavailable (BROKER_UNAVAILABLE). Wait a moment and retry.',
        showApprovedOrigins: false,
      };
    case 'SESSION_CHECK':
      return {
        message: ta
          ? 'அமர்வு சரிபார்ப்பு தோல்வியடைந்தது (SESSION_CHECK). மீண்டும் முயற்சிக்கவும்.'
          : `Session verification against /api/candidate/session failed (SESSION_CHECK). Confirm ${describeApiTarget()} is reachable.`,
        showApprovedOrigins: false,
      };
    default:
      return {
        message: ta
          ? `Google உள்நுழைவு முடியவில்லை (${reason}). மீண்டும் முயற்சிக்கவும்.`
          : `Google sign-in could not finish (${reason}). Retry with an approved owner account.`,
        showApprovedOrigins: !isApprovedPosOrigin(),
      };
  }
}

export function describeSessionHttpError(status: number, ta: boolean): string {
  if (status === 401) {
    return ta
      ? 'உங்கள் அமர்வு காலாவதியானது (HTTP 401). மீண்டும் உள்நுழையவும்.'
      : 'Session expired or invalid token (HTTP 401). Please sign in again.';
  }
  if (status === 403) {
    return ta
      ? 'இந்த POS கணக்கிற்கு அணுகல் அனுமதி இல்லை அல்லது MFA சரிபார்ப்பு தேவை (HTTP 403).'
      : 'Access denied for this outlet or additional verification is required (HTTP 403).';
  }
  if (status >= 500) {
    return ta
      ? `பின்புற அங்கீகாரச் சேவையகப் பிழை (HTTP ${status}). சற்றுப் பிறகு மீண்டும் முயற்சிக்கவும்.`
      : `Backend authorization service returned HTTP ${status}. Retry in a few seconds.`;
  }
  return ta
    ? `அமர்வு சரிபார்ப்பு பிழை (HTTP ${status}).`
    : `Session check failed with HTTP ${status}.`;
}
