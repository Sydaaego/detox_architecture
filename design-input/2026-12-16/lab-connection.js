import { firstDayKey } from './first-day/coach-bridge.js';

const baseKey = 'hiling.labs.preview.v1';
const firstDayOrigins = new Set([
  'first-day-today', 'first-day-week', 'first-day-coach', 'first-day-assistant',
  'first-day-sleep', 'first-day-profile', 'first-day-reminders', 'first-day-cycle',
]);

export function isLinkedLabVisit(search) {
  return firstDayOrigins.has(new URLSearchParams(search).get('from'));
}

export function verifiedClient(access) {
  return Boolean(access?.verified && access.consent && Number.isInteger(access.age) &&
    access.age >= 14 && (access.age >= 18 || access.parent === 'approved'));
}

export function linkedLabAccount(storage) {
  try {
    const client = JSON.parse(storage.getItem(firstDayKey));
    const profileId = client?.profile?.id;
    return verifiedClient(client?.access) && client.profile.confirmed &&
      client.plan?.status === 'accepted' && /^[a-z\d-]{36}$/i.test(profileId) ? profileId : null;
  } catch {
    return null;
  }
}

export function labsKey(profileId) {
  return profileId ? `${baseKey}:${profileId}` : baseKey;
}

export function readLabPlan(profileId, storage = localStorage) {
  if (!profileId) return null;
  try {
    const labs = JSON.parse(storage.getItem(labsKey(profileId)));
    const active = labs?.uploads?.find(upload => upload.id === labs.activePlan &&
      upload.status === 'done' && upload.planStatus === 'applied' && typeof upload.appliedInstruction === 'string');
    if (!active || !Number.isFinite(active.completedAt)) return null;
    return { reportId: active.id, completedAt: active.completedAt, instruction: active.appliedInstruction };
  } catch {
    return null;
  }
}
