import { Injectable } from '@nestjs/common';
import { PlatformEventsService } from '../../platform-core/platform-events.service';

/** Legacy facade preserves original streams and event payloads. */
@Injectable()
export class RevalidaEventsService {
  constructor(private readonly events: PlatformEventsService) {}

  emitTransaction(data: unknown) {
    this.events.emit('REVALIDA', 'transaction', data);
  }
  emitWithdrawal(data: unknown) {
    this.events.emit('REVALIDA', 'withdrawal', data);
  }
}
