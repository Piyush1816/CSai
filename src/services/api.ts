let inMemoryAuthToken: string | null = null;

export function setApiAuthToken(token: string | null) {
  inMemoryAuthToken = token;
}

export function getApiAuthToken(): string | null {
  return inMemoryAuthToken;
}

export interface ApiFetchOptions extends RequestInit {
  timeoutMs?: number;
}

function isHtmlPayload(contentType: string, rawBody: string): boolean {
  if (contentType.toLowerCase().includes('text/html')) return true;
  const trimmed = rawBody.trimStart().toLowerCase();
  return trimmed.startsWith('<!doctype') || trimmed.startsWith('<html');
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function apiFetch<T>(path: string, options: ApiFetchOptions = {}): Promise<T> {
  const { timeoutMs = 45000, ...fetchOptions } = options;
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;

  const headers = new Headers(fetchOptions.headers || {});
  headers.set('Accept', 'application/json');
  if (!headers.has('Content-Type') && fetchOptions.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (inMemoryAuthToken) {
    headers.set('Authorization', `Bearer ${inMemoryAuthToken}`);
  }

  const maxHtmlRetries = 2;

  for (let attempt = 0; attempt <= maxHtmlRetries; attempt++) {
    const controller = new AbortController();
    const externalSignal = fetchOptions.signal;
    const onExternalAbort = () => controller.abort();
    if (externalSignal) {
      if (externalSignal.aborted) {
        controller.abort();
      } else {
        externalSignal.addEventListener('abort', onExternalAbort, { once: true });
      }
    }

    const timer = setTimeout(() => {
      controller.abort();
    }, timeoutMs);

    try {
      const response = await fetch(normalizedPath, {
        ...fetchOptions,
        headers,
        cache: 'no-store',
        signal: controller.signal,
      });

      const contentType = response.headers.get('content-type') || '';
      const rawText = await response.text();

      if (isHtmlPayload(contentType, rawText)) {
        // If Nginx served warmup.html during a brief server reload or gateway blip, retry before failing
        if (attempt < maxHtmlRetries) {
          await sleep(1200 * (attempt + 1));
          continue;
        }
        throw new Error(
          `The server returned an HTML response instead of JSON on ${normalizedPath} (HTTP ${response.status}). The backend service may be warming up or temporarily unreachable—please try again.`
        );
      }

      let parsedData: unknown = null;
      if (rawText.trim().length > 0) {
        try {
          parsedData = JSON.parse(rawText);
        } catch {
          throw new Error(
            `Invalid JSON response received from ${normalizedPath} (HTTP ${response.status}).`
          );
        }
      }

      if (!response.ok) {
        const errObj = parsedData as { error?: string; message?: string } | null;
        const message =
          errObj?.error || errObj?.message || `Request to ${normalizedPath} failed (${response.status})`;
        throw new Error(message);
      }

      return parsedData as T;
    } catch (error: unknown) {
      if (error instanceof Error && error.name === 'AbortError') {
        throw new Error(
          `Request timed out after ${Math.round(timeoutMs / 1000)} seconds. Please try again.`
        );
      }
      throw error;
    } finally {
      clearTimeout(timer);
      if (externalSignal) {
        externalSignal.removeEventListener('abort', onExternalAbort);
      }
    }
  }

  throw new Error(`Unable to complete request to ${normalizedPath}.`);
}

export async function downloadCsvReport(): Promise<void> {
  const headers = new Headers();
  if (inMemoryAuthToken) {
    headers.set('Authorization', `Bearer ${inMemoryAuthToken}`);
  }
  const response = await fetch('/api/reports/export.csv', { headers, cache: 'no-store' });
  if (!response.ok) {
    throw new Error('Unable to export monthly CSV report.');
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `cloudshield-report-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
