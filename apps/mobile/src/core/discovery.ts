import { ServerHelloSchema, type ServerHello } from '@dsmn/shared';
import { normalizeAddress, pickReachableUrl } from './pairing.ts';
import type { Discovery, FetchLike, PairedServer } from './types.ts';

/** Cuánto se espera la respuesta de una dirección al barrer la subred (las que no existen no contestan nunca). */
const SWEEP_TIMEOUT_MS = 1500;
/** Pedidos a la vez al barrer: Android atiende unos 64 en paralelo, el resto espera en cola. */
const SWEEP_CONCURRENCY = 48;

/** Lo que importa de un servicio resuelto por mDNS (react-native-zeroconf). */
export interface ResolvedService {
  ipv4?: string[];
  addresses: string[];
  port: number;
}

const isIPv4 = (ip: string) => /^\d{1,3}(\.\d{1,3}){3}$/.test(ip);

/**
 * Todas las URLs IPv4 por las que se anuncia la compu. Una compu con adaptadores virtuales (WSL, Hyper-V, VPN)
 * anuncia varias y la primera no siempre es la del WiFi: hay que probarlas todas.
 */
export function serviceUrls(service: ResolvedService): string[] {
  const ips = [...(service.ipv4 ?? []), ...service.addresses].filter(isIPv4);
  return [...new Set(ips)].map((ip) => `http://${ip}:${service.port}`);
}

/** Pregunta qué servidor atiende en `url` (sin token). null si no responde o no es DontStopMeNow. */
async function fetchHello(
  url: string,
  fetch: FetchLike,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<ServerHello | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onAbort = () => controller.abort();
  signal?.addEventListener('abort', onAbort);
  try {
    const res = await fetch(`${url}/api/hello`, { signal: controller.signal });
    if (res.status !== 200) return null;
    const parsed = ServerHelloSchema.safeParse(await res.json());
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

function isPrivateIPv4(ip: string): boolean {
  const [a, b] = ip.split('.').map(Number) as [number, number];
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

/**
 * Busca la compu en la misma subred /24 de la dirección guardada, preguntando /api/hello en cada IP y quedándose
 * con la que tiene el mismo serverId. Sirve cuando el router bloquea mDNS: con DHCP la IP nueva casi siempre queda
 * en la misma subred. Empieza por las IPs vecinas de la vieja. null si no aparece o si se corta con `signal`.
 */
export async function sweepSubnet(
  lastUrl: string,
  serverId: string,
  fetch: FetchLike,
  opts: { timeoutMs?: number; concurrency?: number; signal?: AbortSignal } = {},
): Promise<string | null> {
  let host: string;
  let port: string;
  try {
    const url = new URL(lastUrl);
    host = url.hostname;
    port = url.port;
  } catch {
    return null;
  }
  if (!isIPv4(host) || !isPrivateIPv4(host)) return null;
  const parts = host.split('.').map(Number);
  const last = parts[3]!;
  const prefix = parts.slice(0, 3).join('.');
  const candidates: string[] = [];
  for (let d = 1; d < 255; d++) {
    for (const n of [last + d, last - d]) {
      if (n >= 1 && n <= 254) candidates.push(`http://${prefix}.${n}${port ? `:${port}` : ''}`);
    }
  }

  const stop = new AbortController();
  const onAbort = () => stop.abort();
  opts.signal?.addEventListener('abort', onAbort);
  if (opts.signal?.aborted) stop.abort();
  let found: string | null = null;
  let next = 0;
  async function worker() {
    while (!stop.signal.aborted && next < candidates.length) {
      const url = candidates[next++]!;
      const hello = await fetchHello(url, fetch, opts.timeoutMs ?? SWEEP_TIMEOUT_MS, stop.signal);
      if (hello?.serverId === serverId && !stop.signal.aborted) {
        found = url;
        stop.abort();
      }
    }
  }
  try {
    await Promise.all(Array.from({ length: opts.concurrency ?? SWEEP_CONCURRENCY }, worker));
  } finally {
    opts.signal?.removeEventListener('abort', onAbort);
  }
  return found;
}

/** La primera promesa que da algo distinto de null; null si todas terminan sin nada. */
function firstFound(jobs: Promise<string | null>[]): Promise<string | null> {
  return new Promise((resolve) => {
    let pending = jobs.length;
    for (const job of jobs) {
      job
        .catch(() => null)
        .then((url) => {
          pending--;
          if (url) resolve(url);
          else if (pending === 0) resolve(null);
        });
    }
  });
}

/**
 * URL actual del servidor: la guardada si responde; si no (la compu cambió de IP), la busca a la vez por mDNS (con el
 * mismo serverId) y barriendo la subred de la dirección vieja, y se queda con la primera que aparece. null si no se
 * encuentra.
 */
export async function resolveServerUrl(
  server: PairedServer,
  deps: { fetch: FetchLike; discovery: Discovery },
): Promise<string | null> {
  if (await pickReachableUrl([server.url], deps.fetch, 3000)) return server.url;
  const sweep = new AbortController();
  const viaMdns = deps.discovery
    .find(server.serverId, 5000)
    .then((urls) => pickReachableUrl(urls, deps.fetch, 3000));
  const viaSweep = sweepSubnet(server.url, server.serverId, deps.fetch, { signal: sweep.signal });
  const url = await firstFound([viaMdns, viaSweep]);
  sweep.abort();
  return url;
}

/**
 * Para la lista «En tu WiFi» de Vincular: de cada compu, la URL que responde (la primera del anuncio puede ser la de un
 * adaptador virtual, y «Usar» completaba una dirección muerta). Si ninguna responde, queda la primera.
 */
export function reachableServers(
  servers: { serverId: string; name: string; urls: string[] }[],
  fetch: FetchLike,
  timeoutMs = 3000,
): Promise<{ serverId: string; name: string; url: string }[]> {
  return Promise.all(
    servers.map(async ({ serverId, name, urls }) => ({
      serverId,
      name,
      url: (await pickReachableUrl(urls, fetch, timeoutMs)) ?? urls[0]!,
    })),
  );
}

/** Qué hay en una dirección escrita a mano para el servidor ya vinculado. */
export type ServerCheck =
  | { kind: 'ok'; url: string }
  | { kind: 'other'; name: string }
  | { kind: 'unreachable' }
  | { kind: 'invalid' };

/**
 * Comprueba que en `address` esté la misma compu (mismo serverId). Así se puede seguir con el mismo vínculo (el
 * token sigue valiendo) sin volver a escanear el QR.
 */
export async function checkServerAt(
  address: string,
  server: Pick<PairedServer, 'serverId'>,
  fetch: FetchLike,
): Promise<ServerCheck> {
  let url: string;
  try {
    url = normalizeAddress(address);
  } catch {
    return { kind: 'invalid' };
  }
  const hello = await fetchHello(url, fetch, 5000);
  if (!hello) return { kind: 'unreachable' };
  if (hello.serverId !== server.serverId) return { kind: 'other', name: hello.serverName };
  return { kind: 'ok', url };
}

/** Por qué no sirvió la dirección escrita a mano, para mostrar debajo del campo. */
export function describeRelinkProblem(
  check: Exclude<ServerCheck, { kind: 'ok' }>,
  serverName: string,
  address: string,
): string {
  const where = address.trim().replace(/^https?:\/\//i, '');
  switch (check.kind) {
    case 'other':
      return `En ${where} está ${check.name}, no ${serverName}. Fijate la dirección en la web de ${serverName}, en Dispositivos.`;
    case 'unreachable':
      return `${where} no responde. ¿Está bien escrita y el celular está en el mismo WiFi que la compu?`;
    case 'invalid':
      return 'Esa dirección no parece válida. Probá con algo como 192.168.1.8:4747.';
  }
}
