export const firstDayKey = 'hiling-first-day-demo-v1';
export const coachLinkKey = 'hiling-first-day-coach-v1';
export const linkedClientId = 'first-day';

export const coaches = {
  victor: { name: 'Виктор', code: 'viktor-demo' },
  empty: { name: 'Марина', code: 'marina-demo' },
  guest: { name: 'Андрей', code: 'andrey-demo' },
};

export function invitedCoach(ref) {
  if (ref === 'demo-trainer') return 'victor';
  return Object.keys(coaches).find(id => coaches[id].code === ref);
}

export function readDemoRecord(key) {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch {
    return null;
  }
}

export function readCoachLink(profileId) {
  if (!profileId) return null;
  const link = readDemoRecord(coachLinkKey);
  return link?.profileId === profileId && Object.hasOwn(coaches, link.coach) ? link : null;
}

function mutateLink(apply) {
  const update = () => {
    try {
      const current = JSON.parse(localStorage.getItem(coachLinkKey));
      const next = apply(current);
      if (next === undefined) return false;
      if (next === null) localStorage.removeItem(coachLinkKey);
      else localStorage.setItem(coachLinkKey, JSON.stringify(next));
      return true;
    } catch {
      return false;
    }
  };
  return navigator.locks ? navigator.locks.request(coachLinkKey, update) : Promise.resolve(update());
}

export function createCoachLink(profileId, coach, walkTime) {
  if (!profileId || !Object.hasOwn(coaches, coach)) return Promise.resolve(false);
  return mutateLink(current => {
    if (current) return;
    return {
      id: linkedClientId, profileId, coach, name: 'Софья Л.', initials: 'СЛ', revoked: false,
      versions: [{ number: 1, items: { walkTime }, reason: 'Стартовый план', status: 'accepted' }],
      messages: [],
    };
  });
}

export function editCoachLink(profileId, apply) {
  return mutateLink(link => {
    if (link && link.profileId === profileId && !link.revoked && apply(link)) return link;
  });
}

export function clearCoachLink(profileId) {
  return mutateLink(link => {
    if (!link || link.profileId === profileId) return null;
  });
}

export function activeCoachPlan(link, day) {
  return link?.versions.findLast(version =>
    version.status === 'accepted' && (!day || !version.effectiveOn || version.effectiveOn <= day)
  );
}

export function addCoachMessage(link, sender, text) {
  if (!text || text.length > 800) return false;
  link.messages.push({ id: crypto.randomUUID(), sender, text, at: new Date().toISOString() });
  return true;
}
