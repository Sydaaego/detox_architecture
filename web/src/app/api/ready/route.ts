import { isReady, statusResponse } from '@/server/status';
import { schemaReady } from '@/server/db';
export const dynamic = 'force-dynamic';
export async function GET() {
  return await isReady(schemaReady)
    ? statusResponse({status:'ready'})
    : statusResponse({status:'unavailable'},503);
}
