export interface AppInfo {
  readonly version: string;
  readonly modules: readonly string[];
}

export async function fetchInfo(): Promise<AppInfo> {
  const response = await fetch('/api/system/info', { headers: { accept: 'application/json' } });
  if (!response.ok) throw new Error(`Request failed with status ${String(response.status)}`);
  return (await response.json()) as AppInfo;
}
