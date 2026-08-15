/**
 * Points the forum's own text search configuration at FORUM_SEARCH_LANGUAGE.
 *
 * The search columns are `GENERATED ALWAYS`, so the dictionary cannot be a runtime setting
 * (ADR 0007). It is instead baked into one database object, `forum_search`, which this
 * script remaps to whichever configuration the installation asked for. The generated columns
 * bind to that object by OID, so remapping never touches their definition.
 *
 * Runs after every migration and is idempotent: when the mapping already matches, it does
 * nothing. When it does not, stored vectors are stale and both tables are rewritten — that
 * is the downtime the ADR warns about, and it is why the language belongs in the install
 * checklist rather than the admin panel.
 */
import { sql as rawSql } from "../lib/db";
import { env } from "../lib/env";

const OWN_CONFIG = "forum_search";

type Mapping = { alias: string; dicts: string[] };

/** Which dictionaries a configuration runs for each kind of token the parser emits. */
async function mappingOf(name: string): Promise<Mapping[]> {
  const rows = await rawSql<Mapping[]>`
    select
      token.alias                                   as alias,
      array_agg(dict.dictname order by map.mapseqno) as dicts
    from pg_ts_config config
    join pg_ts_config_map map on map.mapcfg = config.oid
    join pg_ts_dict dict on dict.oid = map.mapdict
    join pg_catalog.ts_token_type(config.cfgparser) token on token.tokid = map.maptokentype
    where config.cfgname = ${name}
    group by token.alias
    order by token.alias
  `;
  return rows.map((row) => ({ alias: row.alias, dicts: row.dicts }));
}

function signature(mapping: Mapping[]): string {
  return mapping.map((row) => `${row.alias}:${row.dicts.join("+")}`).join(",");
}

async function main(): Promise<void> {
  const language = env().FORUM_SEARCH_LANGUAGE.trim();

  if (language === OWN_CONFIG) {
    throw new Error(
      `FORUM_SEARCH_LANGUAGE must name a Postgres configuration to copy, not ${OWN_CONFIG} itself`
    );
  }

  const [own] = await rawSql`select 1 from pg_ts_config where cfgname = ${OWN_CONFIG}`;
  if (!own) {
    throw new Error(`${OWN_CONFIG} is missing — run migrations before setting the language`);
  }

  const [target] = await rawSql`select 1 from pg_ts_config where cfgname = ${language}`;
  if (!target) {
    const available = await rawSql<{ cfgname: string }[]>`
      select cfgname from pg_ts_config order by cfgname
    `;
    throw new Error(
      `Unknown text search configuration ${JSON.stringify(language)}. ` +
        `This Postgres offers: ${available.map((row) => row.cfgname).join(", ")}`
    );
  }

  const wanted = await mappingOf(language);
  const current = await mappingOf(OWN_CONFIG);

  if (signature(wanted) === signature(current)) {
    console.log(`Search language already ${language}; nothing to do.`);
    return;
  }

  // Identifiers below come from Postgres catalogues, never from user input, so they are safe
  // to inline — which they have to be, because DDL takes no parameters.
  await rawSql.begin(async (tx) => {
    for (const row of current) {
      await tx.unsafe(
        `alter text search configuration ${OWN_CONFIG} drop mapping if exists for ${row.alias}`
      );
    }
    for (const row of wanted) {
      await tx.unsafe(
        `alter text search configuration ${OWN_CONFIG} add mapping for ${row.alias} with ${row.dicts.join(", ")}`
      );
    }
  });

  console.log(`Search language set to ${language}. Rebuilding stored vectors…`);

  // Remapping does not recompute what is already stored. Touching every row makes Postgres
  // re-evaluate the generated expression.
  await rawSql`update topics set title = title`;
  await rawSql`update posts set body_markdown = body_markdown`;

  console.log("Search vectors rebuilt.");
}

main()
  .then(() => rawSql.end())
  .then(() => process.exit(0))
  .catch(async (error: unknown) => {
    console.error(error);
    await rawSql.end();
    process.exit(1);
  });
