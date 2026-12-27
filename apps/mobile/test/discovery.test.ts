import { describe, expect, it, vi } from 'vitest';
import {
  checkServerAt,
  describeRelinkProblem,
  reachableServers,
  resolveServerUrl,
  serviceUrls,
  sweepSubnet,
} from '../src/core/discovery.ts';
import { fakeFetch } from './helpers.ts';

const server = { serverId: 'srv', name: 'PC', url: 'http://192.168.1.10:4747', token: 't' };
const hello = (serverId: string, serverName = 'PC') => ({
  status: 200,
  body: { app: 'dontstopmenow', serverId, serverName },
});

describe('resolveServerUrl', () => {
  it('usa la URL guardada si responde', async () => {
    const discovery = { find: vi.fn(), list: vi.fn() };
    const fetch = fakeFetch({ 'GET http://192.168.1.10:4747/api/catalog': { status: 401 } });
    expect(await resolveServerUrl(server, { fetch, discovery })).toBe(server.url);
    expect(discovery.find).not.toHaveBeenCalled();
  });

  it('usa mDNS cuando cambió la IP', async () => {
    const discovery = { find: vi.fn(async () => ['http://192.168.1.77:4747']), list: vi.fn() };
    const fetch = fakeFetch({
      'GET http://192.168.1.10:4747/api/catalog': 'fail',
      'GET http://192.168.1.77:4747/api/catalog': { status: 401 },
    });
    expect(await resolveServerUrl(server, { fetch, discovery })).toBe('http://192.168.1.77:4747');
    expect(discovery.find).toHaveBeenCalledWith('srv', 5000);
  });

  it('prueba todas las IPs que anuncia la compu, no solo la primera (la de un adaptador virtual no responde)', async () => {
    const discovery = {
      find: vi.fn(async () => ['http://172.20.0.1:4747', 'http://192.168.1.77:4747']),
      list: vi.fn(),
    };
    const fetch = fakeFetch({
      'GET http://172.20.0.1:4747/api/catalog': 'hang',
      'GET http://192.168.1.77:4747/api/catalog': { status: 401 },
    });
    expect(await resolveServerUrl(server, { fetch, discovery })).toBe('http://192.168.1.77:4747');
  });

  it('si mDNS no la encuentra (hay routers que lo bloquean), la busca en la misma subred', async () => {
    const discovery = { find: vi.fn(async () => []), list: vi.fn() };
    const fetch = fakeFetch({ 'GET http://192.168.1.42:4747/api/hello': hello('srv') });
    expect(await resolveServerUrl(server, { fetch, discovery })).toBe('http://192.168.1.42:4747');
  });

  it('null si no lo encuentra', async () => {
    const discovery = { find: vi.fn(async () => []), list: vi.fn() };
    expect(await resolveServerUrl(server, { fetch: fakeFetch({}), discovery })).toBeNull();
  });
});

describe('serviceUrls', () => {
  it('todas las IPv4 del anuncio, sin repetir y sin IPv6', () => {
    expect(
      serviceUrls({
        ipv4: ['172.20.0.1', '192.168.1.77'],
        addresses: ['fe80::1', '192.168.1.77', '10.0.0.4'],
        port: 4747,
      }),
    ).toEqual(['http://172.20.0.1:4747', 'http://192.168.1.77:4747', 'http://10.0.0.4:4747']);
  });

  it('sin IPv4 no hay a dónde ir', () => {
    expect(serviceUrls({ ipv4: [], addresses: ['fe80::1'], port: 4747 })).toEqual([]);
  });
});

describe('sweepSubnet', () => {
  it('encuentra la compu por su serverId y no se confunde con otra compu de la casa', async () => {
    const fetch = fakeFetch({
      'GET http://192.168.1.20:4747/api/hello': hello('otra', 'Notebook'),
      'GET http://192.168.1.200:4747/api/hello': hello('srv'),
    });
    expect(await sweepSubnet(server.url, 'srv', fetch)).toBe('http://192.168.1.200:4747');
  });

  it('no pregunta en la IP vieja (ya se probó) y empieza por las cercanas', async () => {
    const fetch = fakeFetch({ 'GET http://192.168.1.12:4747/api/hello': hello('srv') });
    await sweepSubnet(server.url, 'srv', fetch, { concurrency: 1 });
    const hosts = fetch.calls.map((c) => c.url.split('/')[2]);
    expect(hosts).not.toContain('192.168.1.10:4747');
    expect(hosts.slice(0, 3)).toEqual(['192.168.1.11:4747', '192.168.1.9:4747', '192.168.1.12:4747']);
  });

  it('null si la dirección guardada no es una IPv4 privada', async () => {
    const fetch = fakeFetch({});
    expect(await sweepSubnet('http://mi-compu.local:4747', 'srv', fetch)).toBeNull();
    expect(await sweepSubnet('http://8.8.8.8:4747', 'srv', fetch)).toBeNull();
    expect(fetch.calls).toHaveLength(0);
  });

  it('se puede cortar (cuando mDNS ya la encontró)', async () => {
    const abort = new AbortController();
    abort.abort();
    const fetch = fakeFetch({ 'GET http://192.168.1.11:4747/api/hello': hello('srv') });
    expect(await sweepSubnet(server.url, 'srv', fetch, { signal: abort.signal })).toBeNull();
  });
});

describe('checkServerAt', () => {
  it('ok si en la dirección nueva está la misma compu (se queda con el vínculo)', async () => {
    const fetch = fakeFetch({ 'GET http://192.168.0.5:4747/api/hello': hello('srv') });
    expect(await checkServerAt('192.168.0.5', server, fetch)).toEqual({
      kind: 'ok',
      url: 'http://192.168.0.5:4747',
    });
  });

  it('avisa si ahí hay otra compu con DontStopMeNow', async () => {
    const fetch = fakeFetch({ 'GET http://192.168.0.5:4747/api/hello': hello('otra', 'Notebook') });
    expect(await checkServerAt('192.168.0.5:4747', server, fetch)).toEqual({
      kind: 'other',
      name: 'Notebook',
    });
  });

  it('sin respuesta, o algo que no es DontStopMeNow, es que no está', async () => {
    expect(await checkServerAt('192.168.0.5', server, fakeFetch({}))).toEqual({ kind: 'unreachable' });
    const foreign = fakeFetch({ 'GET http://192.168.0.5:4747/api/hello': { status: 404, body: {} } });
    expect(await checkServerAt('192.168.0.5', server, foreign)).toEqual({ kind: 'unreachable' });
  });

  it('una dirección que no se puede leer', async () => {
    expect(await checkServerAt('mi compu', server, fakeFetch({}))).toEqual({ kind: 'invalid' });
  });
});

describe('describeRelinkProblem', () => {
  it('cuenta qué pasó con la dirección escrita, nombrando las compus', () => {
    expect(describeRelinkProblem({ kind: 'other', name: 'Notebook' }, 'PC', '192.168.0.5')).toBe(
      'En 192.168.0.5 está Notebook, no PC. Fijate la dirección en la web de PC, en Dispositivos.',
    );
    expect(describeRelinkProblem({ kind: 'unreachable' }, 'PC', '192.168.0.5')).toBe(
      '192.168.0.5 no responde. ¿Está bien escrita y el celular está en el mismo WiFi que la compu?',
    );
    expect(describeRelinkProblem({ kind: 'invalid' }, 'PC', 'mi compu')).toBe(
      'Esa dirección no parece válida. Probá con algo como 192.168.1.8:4747.',
    );
  });
});

describe('reachableServers', () => {
  it('para cada compu de la lista usa la IP que responde, no la primera del anuncio', async () => {
    const fetch = fakeFetch({
      'GET http://172.20.0.1:4747/api/catalog': 'hang',
      'GET http://192.168.1.77:4747/api/catalog': { status: 401 },
    });
    const listed = [
      { serverId: 'srv', name: 'PC', urls: ['http://172.20.0.1:4747', 'http://192.168.1.77:4747'] },
    ];
    expect(await reachableServers(listed, fetch, 500)).toEqual([
      { serverId: 'srv', name: 'PC', url: 'http://192.168.1.77:4747' },
    ]);
  });

  it('si ninguna responde, igual la muestra con la primera (el error se ve al vincular)', async () => {
    const listed = [{ serverId: 'srv', name: 'PC', urls: ['http://192.168.1.10:4747'] }];
    expect(await reachableServers(listed, fakeFetch({}), 500)).toEqual([
      { serverId: 'srv', name: 'PC', url: 'http://192.168.1.10:4747' },
    ]);
  });
});
