import {readFile} from 'node:fs/promises';

import {Validator, type OutputUnit, type Schema} from '@cfworker/json-schema';

const SCHEMA_URL = new URL('../../../schema/releaser.config.schema.json', import.meta.url);
const SCHEMA = JSON.parse(await readFile(SCHEMA_URL, 'utf8')) as Schema;
const VALIDATOR = new Validator(SCHEMA, '2020-12', false);
// These only say that something further down failed, which has an error of its own.
const WRAPPERS = new Set(['additionalProperties', 'items', 'properties']);

/** Throws if `config` does not match the schema of the current revision. */
export function assertMatchesSchema(config: unknown): void {
  const problems = VALIDATOR.validate(config)
    .errors.filter(({keyword}) => !WRAPPERS.has(keyword))
    .map(describeError);
  if (problems.length) {
    throw new Error(problems.join('; '));
  }
}

function describeError({instanceLocation, keyword, keywordLocation, error}: OutputUnit): string {
  const path = instanceLocation.slice(2) || 'config';
  // Only `additionalProperties: false` yields a `false` schema here.
  if (keyword === 'false') {
    return `${path}: unknown key`;
  }
  // A failed pattern says nothing by itself, unlike the description next to it.
  const reason = keyword === 'pattern' ? findDescription(keywordLocation) : undefined;
  return `${path}: ${reason ?? error}`;
}

/** The `description` of the schema node holding the keyword at `location`. */
function findDescription(location: string): string | undefined {
  const node = location
    .split('/')
    .slice(1, -1)
    .reduce<unknown>((parent, key) => (parent as Record<string, unknown>)[key], SCHEMA);
  return (node as {description?: string}).description;
}
