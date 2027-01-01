import {
  Body,
  Controller,
  Headers,
  HttpCode,
  Logger,
  Post,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import type { Request } from 'express';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { WhatsAppMessenger } from './whatsapp.messenger';
import { WhatsAppWebhookService } from './whatsapp-webhook.service';

type WahaWebhookBody = {
  event?: string;
  session?: string;
  payload?: {
    id?: string | { _serialized?: string };
    from?: string;
    fromMe?: boolean;
    body?: string;
    text?: string;
    session?: string;
  };
};

function digestEquals(signature: string, computed: string): boolean {
  const a = Buffer.from(signature.toLowerCase());
  const b = Buffer.from(computed.toLowerCase());
  return a.length === b.length && timingSafeEqual(a, b);
}

/** WAHA delivery webhook: verifies HMAC and records replies / opt-outs idempotently. */
@Controller('webhook/waha')
@ApiTags('Webhook')
export class WahaWebhookController {
  private readonly logger = new Logger(WahaWebhookController.name);

  constructor(
    private readonly inbound: WhatsAppWebhookService,
    private readonly messenger: WhatsAppMessenger,
  ) {}

  /** Groups, channels and status have no buyer. A failed lookup throws, so WAHA retries the event. */
  private async phoneOf(from: string, session: string): Promise<string | null> {
    if (/@(c\.us|s\.whatsapp\.net)$/.test(from)) return from.split('@')[0];
    if (!from.endsWith('@lid')) return null;
    const phone = await this.messenger.phoneOfLid(from, session);
    if (!phone) this.logger.warn('Resposta de WhatsApp sem telefone conhecido');
    return phone;
  }

  @Post()
  @HttpCode(200)
  @SkipThrottle()
  @ApiOperation({ summary: 'Recebe eventos do WAHA (respostas e opt-out)' })
  @ApiResponse({ status: 200, schema: { example: { status: 'ok' } } })
  @ApiResponse({ status: 401 })
  async handle(
    @Headers('x-webhook-hmac') hmac: string | undefined,
    @Headers('x-webhook-signature') signature: string | undefined,
    @Req() request: Request & { rawBody?: Buffer },
    @Body() body: WahaWebhookBody,
  ) {
    const secret = process.env.WAHA_WEBHOOK_SECRET;
    if (!secret) throw new UnauthorizedException('Webhook not configured');
    const raw = request.rawBody;
    if (!raw) throw new UnauthorizedException('Missing body');
    const sha512 = createHmac('sha512', secret).update(raw).digest('hex');
    const sha256 = createHmac('sha256', secret).update(raw).digest('hex');
    const valid =
      (hmac && digestEquals(hmac, sha512)) ||
      (signature && digestEquals(signature, sha256)) ||
      (signature && digestEquals(signature, sha512));
    if (!valid) throw new UnauthorizedException('Invalid webhook signature');

    const event = body.event ?? '';
    if (event && !event.startsWith('message')) return { status: 'ok' };
    const payload = body.payload;
    if (!payload || payload.fromMe) return { status: 'ok' };
    const from = payload.from ?? '';
    const id =
      typeof payload.id === 'string'
        ? payload.id
        : (payload.id?._serialized ?? '');
    const text = payload.body ?? payload.text ?? '';
    if (!from || !text) return { status: 'ok' };
    const session = payload.session ?? body.session ?? 'default';
    const phone = await this.phoneOf(from, session);
    if (!phone) return { status: 'ok' };
    await this.inbound.handleInbound({
      externalId: id,
      phone,
      text,
      session,
    });
    return { status: 'ok' };
  }
}
