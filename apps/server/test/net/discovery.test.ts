import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import { announceService, publishService } from '../../src/net/discovery.ts';

describe('publishService', () => {
  it('anuncia tipo, puerto e id', () => {
    const calls: object[] = [];
    let stopped = false;
    const svc = publishService({
      bonjour: {
        publish: (o) => {
          calls.push(o);
          return { stop: () => (stopped = true) };
        },
      },
      serverId: 'abc',
      serverName: 'PC',
      port: 4747,
    });
    expect(calls[0]).toEqual({
      name: 'DontStopMeNow (PC)',
      type: 'dontstopmenow',
      port: 4747,
      txt: { id: 'abc', v: '1' },
    });
    svc.stop();
    expect(stopped).toBe(true);
  });

  it('si el nombre parece ocupado en la red, lo anota y el programa sigue (antes se caía)', () => {
    const service = new EventEmitter();
    const onError = vi.fn();
    publishService({
      bonjour: { publish: () => service },
      serverId: 'abc',
      serverName: 'PC',
      port: 4747,
      onError,
    });
    expect(() =>
      service.emit('error', new Error('Service name is already in use on the network')),
    ).not.toThrow();
    expect(onError).toHaveBeenCalledWith(
      expect.objectContaining({ message: expect.stringContaining('in use') }),
    );
  });
});

describe('announceService', () => {
  function fakeBonjours() {
    const made: { published: object[]; destroyed: boolean }[] = [];
    const createBonjour = () => {
      const b = { published: [] as object[], destroyed: false };
      made.push(b);
      return {
        publish: (o: object) => {
          b.published.push(o);
          return {};
        },
        destroy: () => {
          b.destroyed = true;
        },
      };
    };
    return { made, createBonjour };
  }

  it('si la compu cambia de IP, se vuelve a anunciar (bonjour guarda las direcciones del arranque)', () => {
    vi.useFakeTimers();
    try {
      const { made, createBonjour } = fakeBonjours();
      let addresses = ['http://192.168.1.10:4747'];
      const svc = announceService({
        createBonjour,
        serverId: 'abc',
        serverName: 'PC',
        port: 4747,
        addresses: () => addresses,
        intervalMs: 10_000,
      });
      expect(made).toHaveLength(1);
      expect(made[0]!.published).toHaveLength(1);

      vi.advanceTimersByTime(10_000);
      expect(made).toHaveLength(1);

      addresses = ['http://192.168.0.23:4747'];
      vi.advanceTimersByTime(10_000);
      expect(made[0]!.destroyed).toBe(true);
      expect(made).toHaveLength(2);
      expect(made[1]!.published[0]).toMatchObject({ txt: { id: 'abc', v: '1' }, port: 4747 });

      svc.stop();
      expect(made[1]!.destroyed).toBe(true);
      addresses = ['http://10.0.0.5:4747'];
      vi.advanceTimersByTime(30_000);
      expect(made).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('el orden de las direcciones no cuenta como cambio', () => {
    vi.useFakeTimers();
    try {
      const { made, createBonjour } = fakeBonjours();
      let addresses = ['http://192.168.1.10:4747', 'http://172.20.0.1:4747'];
      const svc = announceService({
        createBonjour,
        serverId: 'abc',
        serverName: 'PC',
        port: 4747,
        addresses: () => addresses,
        intervalMs: 1000,
      });
      addresses = ['http://172.20.0.1:4747', 'http://192.168.1.10:4747'];
      vi.advanceTimersByTime(5000);
      expect(made).toHaveLength(1);
      svc.stop();
    } finally {
      vi.useRealTimers();
    }
  });
});
