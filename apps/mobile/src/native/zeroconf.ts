import { MDNS_SERVICE_TYPE } from '@dsmn/shared';
import Zeroconf, { type Service } from 'react-native-zeroconf';
import { serviceUrls } from '../core/discovery.ts';
import type { Discovery } from '../core/types.ts';

type Found = { serverId: string; name: string; urls: string[] };

/**
 * Escucha anuncios mDNS (_dontstopmenow._tcp) hasta `timeoutMs` o hasta que `onFound` devuelva true.
 * Los errores de un servicio puntual se ignoran: la búsqueda termina por tiempo.
 */
function browse(timeoutMs: number, onFound: (found: Found) => boolean): Promise<void> {
  return new Promise((resolve) => {
    const zeroconf = new Zeroconf();
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      zeroconf.stop();
      zeroconf.removeDeviceListeners();
      resolve();
    };
    const timer = setTimeout(finish, timeoutMs);
    zeroconf.addListener('resolved', (service: Service) => {
      // Todas las IPv4: la primera puede ser la de un adaptador virtual de la compu, que no responde.
      const urls = serviceUrls(service);
      const serverId = service.txt?.id;
      if (urls.length === 0 || !serverId) return;
      if (onFound({ serverId, name: service.name, urls })) finish();
    });
    zeroconf.scan({ type: MDNS_SERVICE_TYPE, protocol: 'tcp', domain: 'local.' });
  });
}

export function createDiscovery(): Discovery {
  return {
    async find(serverId, timeoutMs) {
      let urls: string[] = [];
      await browse(timeoutMs, (found) => {
        if (found.serverId !== serverId) return false;
        urls = found.urls;
        return true;
      });
      return urls;
    },
    async list(timeoutMs) {
      const servers = new Map<string, { serverId: string; name: string; url: string }>();
      await browse(timeoutMs, (found) => {
        servers.set(found.serverId, { serverId: found.serverId, name: found.name, url: found.urls[0]! });
        return false;
      });
      return [...servers.values()];
    },
  };
}
