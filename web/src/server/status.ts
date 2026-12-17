export function buildLabel(value:string | undefined) {
  if (!value || !/^[a-zA-Z0-9._-]{1,80}$/.test(value)) throw Error('Invalid HILING_BUILD');
  return value;
}

export async function isReady(probe:()=>Promise<boolean>, limit=2000) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([probe(), new Promise<false>(resolve => {
      timer = setTimeout(() => resolve(false), limit);
    })]);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export function statusResponse(data:Record<string,string>, status=200) {
  return Response.json(data, {status, headers:{'Cache-Control':'no-store'}});
}
