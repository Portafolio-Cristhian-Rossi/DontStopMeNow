import { MDNS_SERVICE_TYPE } from '@dsmn/shared';

interface BonjourLike {
  publish(opts: { name: string; type: string; port: number; txt: Record<string, string> }): {
    stop?: CallableFunction;
    on?: (event: 'error', listener: (err: Error) => void) => unknown;
  };
}

/** Anuncia el servidor en la red local por mDNS (_dontstopmenow._tcp). */
export function publishService(opts: {
  bonjour: BonjourLike;
  serverId: string;
  serverName: string;
  port: number;
  /** Un problema al anunciarse (por ejemplo, el nombre parece ocupado): sin él, se caía todo el programa. */
  onError?: (err: Error) => void;
}): { stop(): void } {
  const service = opts.bonjour.publish({
    name: `DontStopMeNow (${opts.serverName})`,
    type: MDNS_SERVICE_TYPE,
    port: opts.port,
    txt: { id: opts.serverId, v: '1' },
  });
  service.on?.('error', (err) => opts.onError?.(err));
  return { stop: () => service.stop?.() };
}

/**
 * Anuncia el servidor y lo vuelve a anunciar cuando cambian sus direcciones (DHCP, otro WiFi). bonjour arma los
 * registros con las IPs del momento en que se publica: sin esto, después de un cambio seguía anunciando la IP vieja y
 * el celular no reencontraba la compu. Se arma un bonjour nuevo (socket nuevo, registros nuevos) en cada cambio.
 */
export function announceService(opts: {
  createBonjour: () => BonjourLike & { destroy(): void };
  serverId: string;
  serverName: string;
  port: number;
  /** Direcciones actuales de la compu en la red (por ejemplo, getLanUrls). */
  addresses: () => string[];
  /** Cada cuánto se revisa si cambiaron. */
  intervalMs?: number;
  onError?: (err: Error) => void;
  /** Se avisa cada vez que se vuelve a anunciar por un cambio de red. */
  onRepublish?: (addresses: string[]) => void;
}): { stop(): void } {
  const signature = () => [...opts.addresses()].sort().join(' ');
  let current = signature();
  let bonjour = opts.createBonjour();
  let service = publishService({ ...opts, bonjour });

  const timer = setInterval(() => {
    const next = signature();
    if (next === current) return;
    current = next;
    service.stop();
    bonjour.destroy();
    bonjour = opts.createBonjour();
    service = publishService({ ...opts, bonjour });
    opts.onRepublish?.(next ? next.split(' ') : []);
  }, opts.intervalMs ?? 10_000);
  // No mantiene vivo el proceso por sí solo.
  timer.unref?.();

  return {
    stop() {
      clearInterval(timer);
      service.stop();
      bonjour.destroy();
    },
  };
}
