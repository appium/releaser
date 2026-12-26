import {mkdtemp, rm, writeFile} from 'node:fs/promises';
import {createServer, type IncomingMessage, type Server} from 'node:http';
import type {AddressInfo} from 'node:net';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {json} from 'node:stream/consumers';
import {gunzipSync} from 'node:zlib';

interface Package {
  versions: string[];
  distTags: Record<string, string>;
}

/** How to answer the next publish of a package. */
export interface PublishFault {
  status: number;
  error: string;
  /** Record the version anyway, as if npm were still processing it. */
  accepted?: boolean;
}

/** An npm registry in memory, which npm is pointed at through its environment. */
export class FakeRegistry {
  private readonly packages = new Map<string, Package>();
  private readonly faults = new Map<string, PublishFault[]>();
  /** `name@version` in the order of publishing. */
  readonly published: string[] = [];
  /** `name@version` to the files of its tarball, and to the dist-tag it was published with. */
  readonly tarballs = new Map<string, string[]>();
  readonly tags = new Map<string, string>();
  private failingReads = 0;

  private constructor(
    private readonly server: Server,
    private readonly dir: string,
    private readonly environment: NodeJS.ProcessEnv,
  ) {}

  static async start(): Promise<FakeRegistry> {
    const dir = await mkdtemp(path.join(tmpdir(), 'releaser-registry-'));
    const server = createServer();
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const host = `127.0.0.1:${(server.address() as AddressInfo).port}`;
    await writeFile(path.join(dir, 'npmrc'), `//${host}/:_authToken=test\n`);
    const settings = {
      npm_config_registry: `http://${host}/`,
      npm_config_userconfig: path.join(dir, 'npmrc'),
      npm_config_globalconfig: path.join(dir, 'globalrc'),
      npm_config_cache: path.join(dir, 'cache'),
      npm_config_fetch_retries: '0',
      npm_config_provenance: 'false',
      npm_config_update_notifier: 'false',
      // With these, npm would ask GitHub for a publishing token.
      ACTIONS_ID_TOKEN_REQUEST_URL: undefined,
      ACTIONS_ID_TOKEN_REQUEST_TOKEN: undefined,
    };
    const previous = Object.fromEntries(Object.keys(settings).map((name) => [name, process.env[name]]));
    setEnvironment(settings);
    const registry = new FakeRegistry(server, dir, previous);
    server.on('request', (request, response) => {
      void registry.answer(request).then(([status, body]) => {
        response.writeHead(status, {'content-type': 'application/json'});
        response.end(JSON.stringify(body));
      });
    });
    return registry;
  }

  add(name: string, version: string, distTag = 'latest'): void {
    const known = this.packages.get(name) ?? {versions: [], distTags: {}};
    known.versions.push(version);
    known.distTags[distTag] = version;
    this.packages.set(name, known);
  }

  failPublish(name: string, ...faults: PublishFault[]): void {
    this.faults.set(name, faults);
  }

  failReads(count: number): void {
    this.failingReads = count;
  }

  getDistTags(name: string): Record<string, string> | undefined {
    return this.packages.get(name)?.distTags;
  }

  async stop(): Promise<void> {
    setEnvironment(this.environment);
    this.server.closeAllConnections();
    await new Promise((resolve) => this.server.close(resolve));
    await rm(this.dir, {recursive: true, force: true});
  }

  private async answer(request: IncomingMessage): Promise<[number, unknown]> {
    const name = decodeURIComponent(new URL(request.url ?? '/', 'http://registry').pathname.slice(1));
    if (request.method === 'GET') {
      if (this.failingReads > 0) {
        this.failingReads--;
        return [500, {error: 'unavailable'}];
      }
      const known = this.packages.get(name);
      return known ? [200, describePackage(name, known)] : [404, {error: 'Not found'}];
    }
    if (request.method !== 'PUT') {
      return [404, {error: 'Not found'}];
    }
    const manifest = (await json(request)) as {
      versions: object;
      'dist-tags': Record<string, string>;
      _attachments: Record<string, {data: string}>;
    };
    const [version] = Object.keys(manifest.versions);
    const [distTag] = Object.keys(manifest['dist-tags']);
    const fault = this.faults.get(name)?.shift();
    if (!fault || fault.accepted) {
      this.add(name, version, distTag);
    }
    if (fault) {
      return [fault.status, {error: fault.error}];
    }
    this.published.push(`${name}@${version}`);
    this.tags.set(`${name}@${version}`, distTag);
    this.tarballs.set(`${name}@${version}`, listFiles(Object.values(manifest._attachments)[0].data));
    return [201, {ok: true}];
  }
}

function describePackage(name: string, {versions, distTags}: Package): unknown {
  const entries = versions.map((version) => [version, {name, version, dist: {tarball: 'none', shasum: 'none'}}]);
  return {name, 'dist-tags': distTags, versions: Object.fromEntries(entries)};
}

/** The file names in a base64 encoded `.tgz`. */
function listFiles(data: string): string[] {
  const archive = gunzipSync(Buffer.from(data, 'base64'));
  const names: string[] = [];
  // Each entry is a 512 byte header, holding name and octal size, then the content in 512 byte blocks.
  for (let offset = 0; offset < archive.length && archive[offset];) {
    const read = (start: number, length: number) =>
      archive.toString('utf8', offset + start, offset + start + length).replace(/\0.*$/s, '');
    names.push(read(0, 100));
    offset += 512 + Math.ceil(Number.parseInt(read(124, 12), 8) / 512) * 512;
  }
  return names;
}

function setEnvironment(values: NodeJS.ProcessEnv): void {
  for (const [name, value] of Object.entries(values)) {
    if (value === undefined) {
      delete process.env[name];
    } else {
      process.env[name] = value;
    }
  }
}
