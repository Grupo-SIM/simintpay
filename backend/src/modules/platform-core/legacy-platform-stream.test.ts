import { expect, test } from 'bun:test';
import { firstValueFrom, NEVER, take, filter } from 'rxjs';
import { TestScheduler } from 'rxjs/testing';
import { legacyPlatformStream } from './legacy-platform-stream';
import { PlatformEventsService } from './platform-events.service';
import { RenovadaRealtimeController } from '../renovada/controllers/renovada-realtime.controller';
import { RenovadaEventsService } from '../renovada/events/renovada-events.service';

test('RENOVADA transaction alias preserves heartbeat, headers, names, ids and bus isolation', async () => {
  const bus = new PlatformEventsService();
  const controller = new RenovadaRealtimeController(
    new RenovadaEventsService(bus),
  );
  const headers: Record<string, unknown> = {};
  const response = {
    setHeader: (key: string, value: unknown) => {
      headers[key] = value;
    },
  } as any;
  const stream = controller.sseTransactions(response);
  expect(await firstValueFrom(stream)).toEqual({
    type: 'heartbeat',
    data: { type: 'heartbeat' },
  });
  expect(headers).toEqual({
    'X-Accel-Buffering': 'no',
    'Cache-Control': 'no-cache, no-store',
    Connection: 'keep-alive',
  });
  const received = firstValueFrom(
    stream.pipe(filter((event) => event.type !== 'heartbeat')),
  );
  bus.emit('FOREIGN', 'transaction', { id: 'foreign' });
  const data = { id: 'row', amount: 12.34 };
  bus.emit('RENOVADA', 'transaction', data);
  expect(await received).toEqual({ type: 'new-transaction', id: 'row', data });
});
test('heartbeat repeats exactly every twenty seconds on shared scheduler', () => {
  const scheduler = new TestScheduler((actual, expected) =>
    expect(actual).toEqual(expected),
  );
  scheduler.run(({ expectObservable }) => {
    const stream = legacyPlatformStream(
      NEVER,
      'transaction',
      { setHeader: () => {} } as any,
      false,
      scheduler,
    );
    expectObservable(stream.pipe(take(3))).toBe('a 19999ms a 19999ms (a|)', {
      a: { type: 'heartbeat', data: { type: 'heartbeat' } },
    });
  });
});
