import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ThrottlerGuard, ThrottlerRequest } from '@nestjs/throttler';

/** Authenticated server-to-server platform traffic (`/platforms/*`) gets its own, larger budget. */
export const PLATFORM_THROTTLE_LIMIT = 600;

const isPlatformRoute = (req: Record<string, any>): boolean =>
  typeof req.originalUrl === 'string' &&
  req.originalUrl.startsWith('/platforms/');

@Injectable()
export class PlatformThrottlerGuard extends ThrottlerGuard {
  /**
   * Platform callers are tracked by IP plus a hash of their credentials, so several
   * platforms sharing one egress IP (or one proxy hop) do not drain a single bucket.
   */
  protected override async getTracker(
    req: Record<string, any>,
  ): Promise<string> {
    const ip = (await super.getTracker(req)) as string;
    if (!isPlatformRoute(req)) return ip;
    const credential = `${req.headers?.authorization ?? ''}|${req.headers?.['x-access-token'] ?? ''}`;
    if (credential === '|') return ip;
    return `${ip}:${createHash('sha256').update(credential).digest('hex').slice(0, 16)}`;
  }

  protected override async handleRequest(
    props: ThrottlerRequest,
  ): Promise<boolean> {
    const { req } = this.getRequestResponse(props.context);
    if (
      isPlatformRoute(req) &&
      typeof props.limit === 'number' &&
      props.limit < PLATFORM_THROTTLE_LIMIT
    ) {
      return super.handleRequest({ ...props, limit: PLATFORM_THROTTLE_LIMIT });
    }
    return super.handleRequest(props);
  }
}
