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

export async function schemaReady(db:Pick<Prisma.TransactionClient,'$queryRaw'> = database()) {
  const [row] = await db.$queryRaw<{ok:boolean}[]>`
    SELECT current_setting('server_version_num')::int BETWEEN 180000 AND 189999
      AND current_setting('transaction_read_only') = 'off'
      AND NOT pg_is_in_recovery()
      AND has_table_privilege(to_regclass('public."Outbox"'), 'SELECT')
      AND has_table_privilege(to_regclass('public."Outbox"'), 'INSERT')
      AND has_table_privilege(to_regclass('public."Outbox"'), 'UPDATE')
      -- Validate the write contract without producing a test event.
      AND (SELECT count(*) = 6 AND bool_and(
        CASE attname
          WHEN 'id' THEN atttypid = 'uuid'::regtype AND attnotnull
          WHEN 'topic' THEN format_type(atttypid, atttypmod) = 'character varying(60)' AND attnotnull
          WHEN 'entityId' THEN atttypid = 'uuid'::regtype AND attnotnull
          WHEN 'revision' THEN atttypid = 'int4'::regtype AND attnotnull
          WHEN 'createdAt' THEN atttypid = 'timestamptz'::regtype AND atttypmod = 3
            AND attnotnull AND atthasdef
          WHEN 'dispatchedAt' THEN atttypid = 'timestamptz'::regtype AND atttypmod = 3 AND NOT attnotnull
          ELSE false
        END AND attgenerated = '' AND attidentity = '')
        FROM pg_catalog.pg_attribute
        WHERE attrelid = to_regclass('public."Outbox"') AND attnum > 0 AND NOT attisdropped)
      AND (SELECT bool_or(i.indisprimary AND cols.names = ARRAY['id'])
              AND bool_or(cols.names = ARRAY['topic','entityId','revision'])
        FROM pg_catalog.pg_index i
        CROSS JOIN LATERAL (
          SELECT array_agg(a.attname::text ORDER BY k.pos) AS names
          FROM unnest(i.indkey) WITH ORDINALITY AS k(num,pos)
          JOIN pg_catalog.pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = k.num
          WHERE k.pos <= i.indnkeyatts
        ) cols
        WHERE i.indrelid = to_regclass('public."Outbox"') AND i.indisunique
          AND i.indisvalid AND i.indisready AND i.indimmediate
          AND i.indpred IS NULL AND i.indexprs IS NULL)
      AND NOT EXISTS (SELECT FROM public."_prisma_migrations"
        WHERE finished_at IS NULL AND rolled_back_at IS NULL)
      AND (SELECT array_agg(migration_name::text ORDER BY migration_name) FROM public."_prisma_migrations"
        WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL)
          = ARRAY['202612170001_foundation','202612180001_domains','202612180002_access']
      AND has_schema_privilege('identity','USAGE')
      AND has_table_privilege('identity.sessions','INSERT')
      AND has_column_privilege('identity.beta_invites','claimed_at','UPDATE')
      AND has_table_privilege('identity.documents','SELECT')
      AND has_table_privilege('identity.otp','UPDATE')
      AND has_table_privilege('health.profile_facts','INSERT')
      AND (SELECT count(*)=44 FROM pg_class c JOIN pg_namespace n ON c.relnamespace=n.oid
        WHERE n.nspname IN ('identity','health','activity','catalog','audit','billing','comms')
        AND c.relkind='r' AND c.relname NOT IN ('favorites','check_receipts','otp','quota','beta_invites','documents','_PackageBiomarkers')) AS ok`;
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
