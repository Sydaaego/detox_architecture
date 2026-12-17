import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, Prisma } from '../../generated/prisma/client';

let client: PrismaClient | undefined;
export function database() {
  if (client) return client;
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw Error('Missing DATABASE_URL');
  const adapter = new PrismaPg({ connectionString, max:5,
    connectionTimeoutMillis:1000, statement_timeout:1500, query_timeout:1750 });
  client = new PrismaClient({adapter});
  return client;
}

export async function schemaReady() {
  const [row] = await database().$queryRaw<{ok:boolean}[]>`
    SELECT current_setting('server_version_num')::int BETWEEN 180000 AND 189999
      AND to_regclass('public."Outbox"') IS NOT NULL
      AND NOT EXISTS (SELECT FROM "_prisma_migrations"
        WHERE finished_at IS NULL AND rolled_back_at IS NULL)
      AND (SELECT max(migration_name) FROM "_prisma_migrations"
        WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL)
          = '202612170001_foundation' AS ok`;
  return row?.ok === true;
}

// The callback must contain only transactional database operations.
export async function serializable<T>(fn:(tx:Prisma.TransactionClient)=>Promise<T>) {
  for (let attempt=0;;attempt++) {
    try {
      return await database().$transaction(fn, {isolationLevel:'Serializable'});
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) ||
          error.code !== 'P2034' || attempt >= 2) throw error;
      await new Promise(resolve => setTimeout(resolve, 20 * (attempt+1)));
    }
  }
}
