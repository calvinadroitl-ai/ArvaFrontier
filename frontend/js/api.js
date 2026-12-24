// Sesi autentikasi disimpan murni di memori JavaScript (tidak pernah di localStorage)
let authToken = '';
let onUnauthorizedHandler = null;

export function getAuthToken() {
  return authToken;
}

export function setAuthToken(token) {
  authToken = String(token || '').trim();
}

export function clearAuthToken() {
  authToken = '';
}

export function setOnUnauthorized(fn) {
  onUnauthorizedHandler = typeof fn === 'function' ? fn : null;
}

export async function apiRequest(path, options = {}) {
  const headers = new Headers(options.headers || {});
  if (authToken) {
    headers.set('Authorization', `Bearer ${authToken}`);
  }

  if (!(options.body instanceof FormData) && options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(path, {
    ...options,
    headers,
  });

  if (!res.ok) {
    let msg = `Permintaan gagal (${res.status})`;
    let payload = null;
    try {
      payload = await res.json();
      if (payload && payload.detail) msg = String(payload.detail);
    } catch (_e) {
      // keep fallback message
    }
    if (res.status === 401 && authToken && !path.startsWith('/api/auth/')) {
      clearAuthToken();
      if (onUnauthorizedHandler) onUnauthorizedHandler(msg);
    }
    const error = new Error(msg);
    error.status = res.status;
    error.payload = payload;
    throw error;
  }

  const ct = res.headers.get('content-type') || '';
  if (ct.includes('application/json')) {
    return await res.json();
  }
  return res;
}

export async function uploadPhotoFile(file) {
  const form = new FormData();
  form.append('file', file);
  const data = await apiRequest('/api/upload', {
    method: 'POST',
    body: form,
  });
  return data.url;
}

export async function uploadRegistrationVerificationPhoto(file) {
  const form = new FormData();
  form.append('file', file);
  const data = await apiRequest('/api/auth/upload-verification', {
    method: 'POST',
    body: form,
  });
  return {
    url: data.url,
    previewUrl: data.previewUrl || data.url,
  };
}
