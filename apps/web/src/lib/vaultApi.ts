import { api } from './api';

// Secret Manager. Always talks to the real server (there is no mock for secrets).
export type VaultLevel = 'VIEW' | 'EDIT' | 'MANAGE';
export type SecretType = 'LOGIN' | 'API_KEY' | 'NOTE' | 'FILE';

export interface VaultFolder { id: string; name: string; description: string | null; scope?: string; projectId?: string | null; secretCount: number; myLevel: VaultLevel | null; myAccessExpiresAt: string | null }
export interface VaultSecret { id: string; name: string; type: SecretType; description: string | null; currentVersion: number; expiresAt: string | null; updatedAt: string; fileSize: number | null; createdAt: string; createdBy: string | null; changedBy: string | null; changedAt: string }
export interface VaultGrant { id: string; userId: string; level: VaultLevel; expiresAt: string | null; expired: boolean; user: { fullName: string; email: string; role: string } | null }
export interface VaultVersion { version: number; reason: string | null; createdAt: string; by: string | null }
export interface AccessRequest { id: string; folderId: string; folder: string; reason: string; hours: number; status: 'PENDING' | 'APPROVED' | 'DENIED' | 'CANCELLED'; createdAt: string; decidedBy: string | null; decidedAt: string | null; decisionNote: string | null; grantedUntil: string | null }
export interface WaitingRequest { id: string; folderId: string; folder: string; reason: string; hours: number; createdAt: string; requester: string }
export interface BackupReport { versions: number; backupFiles: number; unbacked: { secretId: string; version: number }[]; missingInDb: { secretId: string; version: number }[]; badBackupFiles: string[]; fileProblems: { secretId: string; version: number; problem: string }[] }
export interface Revealed { username?: string; url?: string; value: string; version: number }

const qs = (o: Record<string, string | undefined>) => Object.entries(o).filter(([, v]) => v).map(([k, v]) => `${k}=${encodeURIComponent(v!)}`).join('&');
const d = <T,>(p: Promise<{ data: { data: T } }>) => p.then((r) => r.data.data);

export const vaultApi = {
  privateVault: () => d<{ id: string; name: string }>(api.get('/v1/vault/private')),
  projectFolder: (projectId: string) => d<{ id: string; name: string }>(api.get(`/v1/vault/project/${projectId}`)),
  projects: (q: string) => d<{ id: string; name: string; folderId: string | null }[]>(api.get('/v1/vault/projects', { params: { q } })),
  sharedWithMe: () => d<{ secretId: string; name: string; type: SecretType; owner: string; expiresAt: string }[]>(api.get('/v1/vault/shared-with-me')),
  share: (id: string, b: { userId: string; hours: number }) => api.post(`/v1/vault/secrets/${id}/share`, b),
  unshare: (id: string, userId: string) => api.delete(`/v1/vault/secrets/${id}/share/${userId}`),
  copied: (id: string) => api.post(`/v1/vault/secrets/${id}/copied`),
  emergency: () => d<{ id: string; owner: string; email: string; ownerStatus: string; secretCount: number }[]>(api.get('/v1/vault/emergency')),
  status: () => d<{ enabled: boolean; canCreateFolder: boolean; stepUp: 'code' | 'password' | 'none' }>(api.get('/v1/vault/status')),
  folders: () => d<VaultFolder[]>(api.get('/v1/vault/folders')),
  createFolder: (b: { name: string; description?: string }) => api.post('/v1/vault/folders', b),
  deleteFolder: (id: string) => api.delete(`/v1/vault/folders/${id}`),
  secrets: (folderId: string) => d<{ folder: { id: string; name: string; description: string | null; scope?: string; mine?: boolean; emergency?: boolean }; myLevel: VaultLevel | null; secrets: VaultSecret[] }>(api.get(`/v1/vault/folders/${folderId}/secrets`)),
  createSecret: (folderId: string, b: Record<string, unknown>) => api.post(`/v1/vault/folders/${folderId}/secrets`, b),
  updateSecret: (id: string, b: Record<string, unknown>) => api.patch(`/v1/vault/secrets/${id}`, b),
  deleteSecret: (id: string, reason: string) => api.delete(`/v1/vault/secrets/${id}?${qs({ reason })}`),
  // files travel as the raw request body; the secret's details go in the query string
  uploadFile: (folderId: string, file: File, o: { name?: string; description?: string; expiresAt?: string }) =>
    api.put(`/v1/vault/folders/${folderId}/secrets/file?${qs({ filename: file.name, ...o })}`, file, { headers: { 'Content-Type': 'application/octet-stream' }, timeout: 300_000 }),
  replaceFile: (id: string, file: File, reason: string) =>
    api.put(`/v1/vault/secrets/${id}/file?${qs({ filename: file.name, reason })}`, file, { headers: { 'Content-Type': 'application/octet-stream' }, timeout: 300_000 }),
  requests: () => d<{ mine: AccessRequest[]; toDecide: WaitingRequest[] }>(api.get('/v1/vault/requests')),
  requestAccess: (folderId: string, b: { reason: string; hours: number }) => api.post(`/v1/vault/folders/${folderId}/requests`, b),
  decide: (id: string, b: { approve: boolean; hours?: number; note?: string }) => api.post(`/v1/vault/requests/${id}/decide`, b),
  cancelRequest: (id: string) => api.post(`/v1/vault/requests/${id}/cancel`),
  backups: () => d<BackupReport>(api.get('/v1/vault/backups')),
  repairBackups: () => d<{ written: number }>(api.post('/v1/vault/backups/repair')),
  restoreBackups: () => d<{ restored: number; skipped: { secretId: string; version: number; why: string }[] }>(api.post('/v1/vault/backups/restore')),
  versions: (id: string) => d<VaultVersion[]>(api.get(`/v1/vault/secrets/${id}/versions`)),
  reveal: (id: string, b: { password?: string; code?: string }) => d<Revealed>(api.post(`/v1/vault/secrets/${id}/reveal`, b)),
  grants: (folderId: string) => d<VaultGrant[]>(api.get(`/v1/vault/folders/${folderId}/grants`)),
  grant: (folderId: string, b: { userId: string; level: VaultLevel; expiresAt?: string | null }) => api.put(`/v1/vault/folders/${folderId}/grants`, b),
  revoke: (folderId: string, userId: string) => api.delete(`/v1/vault/folders/${folderId}/grants/${userId}`),
};
