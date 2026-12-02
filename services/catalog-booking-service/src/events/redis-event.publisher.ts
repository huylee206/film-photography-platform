import Redis from "ioredis";

export interface IEventPublisher {
  publish(channel: string, payload: Record<string, unknown>): Promise<boolean>;
}

export class RedisEventPublisher implements IEventPublisher {
  private readonly client: Redis;

  constructor(redisUrl?: string) {
    const url = redisUrl || process.env.REDIS_URL || "redis://redis:6379";
    this.client = new Redis(url, {
      maxRetriesPerRequest: 1,
      lazyConnect: true,
    });

    this.client.on("error", (err) => {
      console.warn("[catalog-booking-service] Redis EventBus warning:", err.message);
    });
  }

  async publish(channel: string, payload: Record<string, unknown>): Promise<boolean> {
    try {
      if (this.client.status === "wait") {
        await this.client.connect();
      }
      const eventEnvelope = {
        event: channel,
        source: "catalog-booking-service",
        publishedAt: new Date().toISOString(),
        data: payload,
      };
      await this.client.publish(channel, JSON.stringify(eventEnvelope));
      return true;
    } catch (err) {
      console.error(`[catalog-booking-service] Failed to publish "${channel}":`, err);
      return false;
    }
  }
}