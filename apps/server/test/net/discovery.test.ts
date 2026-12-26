import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import { publishService } from '../../src/net/discovery.ts';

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
