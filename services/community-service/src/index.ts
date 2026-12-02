import express, { Request, Response } from "express";
import helmet from "helmet";
import dotenv from "dotenv";
import { pool } from "./config/db";
import communityRoutes from "./routes/community.routes";
import reviewDashboardRoutes from "./routes/review-dashboard.routes";
import { startRedisSubscriber } from "./events/redis.subscriber";

dotenv.config();

const app = express();
const PORT = Number(process.env.PORT || 4003);

app.use(helmet());
app.use(express.json());

async function ensureCommunityTables(): Promise<void> {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS community.workshop_registrations (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        workshop_id UUID NOT NULL REFERENCES community.workshops(id) ON DELETE CASCADE,
        customer_id UUID NOT NULL,
        registered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (workshop_id, customer_id)
      );

      CREATE TABLE IF NOT EXISTS community.notifications (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        user_id UUID NOT NULL,
        title VARCHAR(200) NOT NULL,
        message TEXT NOT NULL,
        event_type VARCHAR(60) NOT NULL,
        reference_id UUID,
        is_read BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS community.revenue_ledger (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        booking_id UUID UNIQUE NOT NULL,
        provider_id UUID NOT NULL,
        space_id UUID NOT NULL,
        amount NUMERIC(12, 2) NOT NULL CHECK (amount >= 0),
        recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);
  } catch {
    // Database might not be ready during isolated unit checks
  }
}

app.get("/health", async (_req: Request, res: Response) => {
  let dbStatus = "disconnected";
  try {
    await pool.query("SELECT 1");
    dbStatus = "connected";
  } catch {
    dbStatus = "unreachable";
  }
  res.json({
    service: "community-service",
    domain: "Film Community, Expert Articles, Workshops, Reviews & Analytics",
    port: PORT,
    schema: "community",
    database: dbStatus,
    timestamp: new Date().toISOString(),
  });
});

app.use("/api/v1", communityRoutes);
app.use("/api/v1", reviewDashboardRoutes);

ensureCommunityTables()
  .then(() => startRedisSubscriber())
  .finally(() => {
    app.listen(PORT, () => {
      console.log(`[community-service] SOA Microservice listening on port ${PORT}`);
    });
  });
app.get("/api/v1/community/posts", (_req: Request, res: Response) => {
  res.json({ service: "community-service", data: [] });
});

app.get("/api/v1/workshops", (_req: Request, res: Response) => {
  res.json({ service: "community-service", data: [] });
});

app.get("/api/v1/reviews", (_req: Request, res: Response) => {
  res.json({ service: "community-service", data: [] });
});

app.get("/api/v1/dashboard/summary", (_req: Request, res: Response) => {
  res.json({
    service: "community-service",
    metrics: { activeSpaces: 3, totalBookings: 0, monthlyRevenueVnd: 0 },
  });
});

app.listen(PORT, () => {
  console.log(`[community-service] SOA Microservice listening on port ${PORT}`);
});
