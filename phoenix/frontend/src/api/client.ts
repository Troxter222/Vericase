const base = '/api/v1';
export const url = (path: string) => base + path;

export async function request<T>(path: string, method = 'GET', payload?: unknown): Promise<T> {
  const response = await fetch(url(path), {
    method,
    headers: payload === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: payload === undefined ? undefined : JSON.stringify(payload),
  });
  if (!response.ok) {
    const data = await response.json().catch(() => ({})) as { detail?: string | { loc: string[]; msg: string }[] };
    const detail = Array.isArray(data.detail) ? data.detail.map(issue => issue.loc.join('.') + ' · ' + issue.msg).join('\n') : data.detail;
    throw new Error(detail || response.statusText);
  }
  return response.json() as Promise<T>;
}

export function download(data: unknown, file: string) {
  const object = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  const link = Object.assign(document.createElement('a'), { href: object, download: file });
  link.click();
  URL.revokeObjectURL(object);
}
