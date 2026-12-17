import { buildLabel, statusResponse } from '@/server/status';
export const dynamic = 'force-dynamic';
export function GET() {
  return statusResponse({status:'ok', build:buildLabel(process.env.HILING_BUILD)});
}
