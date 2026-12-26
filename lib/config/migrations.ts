type RawConfig = Record<string, unknown>;
type Migration = (config: RawConfig) => RawConfig;

/** `MIGRATIONS[n]` turns a config of revision `n + 1` into revision `n + 2`; never change a released one. */
const MIGRATIONS: Migration[] = [];

export const CURRENT_SCHEMA_REV = 1 + MIGRATIONS.length;

/** The config in the current format, and the revision it was written in. */
export function migrateConfig(raw: RawConfig, migrations = MIGRATIONS): {config: RawConfig; from: number} {
  const current = 1 + migrations.length;
  const from = readSchemaRev(raw, current);
  const {
    $schema,
    schemaRev: _old,
    ...rest
  } = migrations.slice(from - 1).reduce((config, migrate) => migrate(config), raw);
  const header = $schema === undefined ? {} : {$schema};
  return {from, config: {...header, schemaRev: current, ...rest}};
}

/** Required, as a file without it could be of any revision. */
function readSchemaRev({schemaRev}: RawConfig, current: number): number {
  if (schemaRev === undefined) {
    throw new Error(`schemaRev is missing; add "schemaRev": ${current}`);
  }
  if (typeof schemaRev !== 'number' || !Number.isInteger(schemaRev) || schemaRev < 1) {
    throw new Error(`schemaRev must be a whole number from 1, not ${JSON.stringify(schemaRev)}`);
  }
  if (schemaRev > current) {
    throw new Error(
      `schemaRev ${schemaRev} is newer than ${current}, the latest this version reads; update @appium/releaser`,
    );
  }
  return schemaRev;
}
