import { promises as dns } from 'node:dns';
import { BlockList, isIP } from 'node:net';
import { publicArticleUrl } from '../../../shared/article-publishing.js';
import { systemMessageText } from '../../../shared/i18n/messages.js';
import type { OutboundNetwork } from '../outbound-network.js';
import { abortable, publicAddress, publicResolver } from '../public-sources.js';
import type { FetcherFor } from './targets.js';

const globalV6 = new BlockList();
globalV6.addSubnet('2000::', 3, 'ipv6');
const reservedV6 = new BlockList();
reservedV6.addSubnet('2001::', 23, 'ipv6');
reservedV6.addSubnet('2001:db8::', 32, 'ipv6');
reservedV6.addSubnet('2002::', 16, 'ipv6');
reservedV6.addSubnet('3fff::', 20, 'ipv6');

function isPublic(address: string) {
  if (isIP(address) !== 6)
    return publicAddress(address) && !address.startsWith('192.88.99.');
  return (
    !address.includes('%') &&
    globalV6.check(address, 'ipv6') &&
    !reservedV6.check(address, 'ipv6')
  );
}

async function records(query: Promise<string[]>) {
  try {
    return await query;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENODATA') return [];
    throw error;
  }
}

async function addresses(host: string) {
  const resolver = publicResolver();
  if (!resolver)
    return (await dns.lookup(host, { all: true })).map(
      ({ address }) => address,
    );
  return (
    await Promise.all([
      records(resolver.resolve4(host)),
      records(resolver.resolve6(host)),
    ])
  ).flat();
}

function rejected() {
  return Object.assign(
    new Error(
      systemMessageText('publicSources.publicInternetAddressesAllowed'),
    ),
    { status: 400 },
  );
}

async function pin(url: URL, signal: AbortSignal) {
  if (!publicArticleUrl(url)) throw rejected();
  const hostname = url.hostname;
  const answers = await abortable(addresses(hostname), signal).catch(() => {
    throw rejected();
  });
  signal.throwIfAborted();
  if (!answers.length || !answers.every(isPublic)) throw rejected();
  return { hostname, address: answers[0] };
}

export function articleNetwork(network: OutboundNetwork) {
  async function validateSite(id: string, url: URL) {
    if (network.simulation?.enabled || (await network.inDemoProject(id)))
      return;
    await pin(url, AbortSignal.timeout(15000));
  }
  const fetcherFor: FetcherFor = (id, connection) => (url, init) =>
    network.fetch(
      connection,
      url,
      init,
      String(id),
      connection === 'site' ? pin : undefined,
    );
  return { fetcherFor, validateSite };
}
