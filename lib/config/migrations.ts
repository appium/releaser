type RawConfig = Record<string, unknown>;

/** `MIGRATIONS[n]` turns a config of revision `n` into revision `n + 1`; never change a released one. */
const MIGRATIONS: ((config: RawConfig) => RawConfig)[] = [
  // 1.0.0 had no `schemaRev`, and nothing else differs.
  (config) => config,
];

export const CURRENT_SCHEMA_REV = MIGRATIONS.length;

/** The config in the current format, and the revision it was written in. */
export function migrateConfig(raw: RawConfig): {config: RawConfig; from: number} {
  const from = readSchemaRev(raw);
  const {$schema, schemaRev: _old, ...rest} = MIGRATIONS.slice(from).reduce((config, migrate) => migrate(config), raw);
  const header = $schema === undefined ? {} : {$schema};
  return {from, config: {...header, schemaRev: CURRENT_SCHEMA_REV, ...rest}};
}

/** A config without `schemaRev` predates it. */
function readSchemaRev({schemaRev = 0}: RawConfig): number {
  if (typeof schemaRev !== 'number' || !Number.isInteger(schemaRev) || schemaRev < 0) {
    throw new Error(`schemaRev must be a whole number, not ${JSON.stringify(schemaRev)}`);
  }
  if (schemaRev > CURRENT_SCHEMA_REV) {
    throw new Error(
      `schemaRev ${schemaRev} is newer than ${CURRENT_SCHEMA_REV}, the latest this version reads; update @appium/releaser`,
    );
  }
  return schemaRev;
}
