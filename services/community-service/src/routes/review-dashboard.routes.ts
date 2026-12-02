import { Router, Request, Response } from "express";
import { z } from "zod";
import { pool } from "../config/db";
import {
  authenticate,
  authorizeRoles,
  AuthenticatedRequest,
} from "../middlewares/auth.middleware";

const router = Router();

const createReviewSchema = z.object({
  bookingId: z.string().uuid(),
  spaceId: z.string().uuid(),
  rating: z.number().int().min(1).max(5),
  comment: z.string().max(1000).optional(),
});

// ==================== REVIEWS API ====================

router.get("/reviews", async (req: Request, res: Response) => {
  const { spaceId } = req.query as { spaceId?: string };
  try {
    const result = spaceId
      ? await pool.query(
          `SELECT id, booking_id AS "bookingId", customer_id AS "customerId",
                  space_id AS "spaceId", rating, comment, created_at AS "createdAt"
           FROM community.reviews
           WHERE space_id = $1
           ORDER BY created_at DESC`,
          [spaceId]
        )
      : await pool.query(
          `SELECT id, booking_id AS "bookingId", customer_id AS "customerId",
                  space_id AS "spaceId", rating, comment, created_at AS "createdAt"
           FROM community.reviews
           ORDER BY created_at DESC
           LIMIT 50`
        );

    res.json({ data: result.rows });
  } catch (err) {
    res.status(500).json({ message: "Failed to load reviews", error: (err as Error).message });
  }
});

router.post(
  "/reviews",
  authenticate,
  authorizeRoles("CUSTOMER", "ADMIN"),
  async (req: AuthenticatedRequest, res: Response) => {
    const parsed = createReviewSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ message: "Validation failed", errors: parsed.error.flatten() });
      return;
    }

    const { bookingId, spaceId, rating, comment } = parsed.data;
    try {
      const result = await pool.query(
        `INSERT INTO community.reviews (booking_id, customer_id, space_id, rating, comment)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, booking_id AS "bookingId", customer_id AS "customerId",
                   space_id AS "spaceId", rating, comment, created_at AS "createdAt"`,
        [bookingId, req.user!.sub, spaceId, rating, comment || null]
      );
      res.status(201).json({ data: result.rows[0] });
    } catch (err) {
      const pgErr = err as { code?: string; message?: string };
      if (pgErr.code === "23505") {
        res.status(409).json({ message: "This booking has already been reviewed" });
        return;
      }
      res.status(500).json({ message: "Failed to create review", error: pgErr.message });
    }
  }
);

// ==================== NOTIFICATIONS API ====================

router.get(
  "/notifications",
  authenticate,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const result = await pool.query(
        `SELECT id, title, message, event_type AS "eventType",
                reference_id AS "referenceId", is_read AS "isRead",
                created_at AS "createdAt"
         FROM community.notifications
         WHERE user_id = $1
         ORDER BY created_at DESC
         LIMIT 30`,
        [req.user!.sub]
      );
      res.json({ data: result.rows });
    } catch (err) {
      res.status(500).json({ message: "Failed to load notifications", error: (err as Error).message });
    }
  }
);

// ==================== REVENUE & ANALYTICS DASHBOARD ====================

router.get(
  "/dashboard/summary",
  authenticate,
  authorizeRoles("PROVIDER", "ADMIN"),
  async (req: AuthenticatedRequest, res: Response) => {
    const isAdmin = req.user!.role === "ADMIN";
    try {
      const revQuery = isAdmin
        ? `SELECT COALESCE(SUM(amount), 0)::numeric AS total_revenue, COUNT(*)::int AS total_bookings FROM community.revenue_ledger`
        : `SELECT COALESCE(SUM(amount), 0)::numeric AS total_revenue, COUNT(*)::int AS total_bookings FROM community.revenue_ledger WHERE provider_id = $1`;

      const revRes = isAdmin
        ? await pool.query(revQuery)
        : await pool.query(revQuery, [req.user!.sub]);

      const reviewStats = await pool.query(
        `SELECT COALESCE(ROUND(AVG(rating), 2), 0)::float AS avg_rating, COUNT(*)::int AS total_reviews FROM community.reviews`
      );
      const postStats = await pool.query(
        `SELECT COUNT(*)::int AS total_posts FROM community.posts`
      );

      res.json({
        role: req.user!.role,
        metrics: {
          monthlyRevenueVnd: Number(revRes.rows[0].total_revenue),
          totalConfirmedBookings: revRes.rows[0].total_bookings,
          averageRating: reviewStats.rows[0].avg_rating,
          totalReviews: reviewStats.rows[0].total_reviews,
          totalCommunityPosts: postStats.rows[0].total_posts,
        },
      });
    } catch (err) {
      res.status(500).json({ message: "Failed to aggregate dashboard", error: (err as Error).message });
    }
  }
);

router.get(
  "/dashboard/revenue-chart",
  authenticate,
  authorizeRoles("PROVIDER", "ADMIN"),
  async (req: AuthenticatedRequest, res: Response) => {
    const isAdmin = req.user!.role === "ADMIN";
    try {
      const query = isAdmin
        ? `SELECT TO_CHAR(DATE_TRUNC('month', recorded_at), 'YYYY-MM') AS month,
                  COALESCE(SUM(amount), 0)::numeric AS revenue,
                  COUNT(*)::int AS bookings
           FROM community.revenue_ledger
           GROUP BY 1
           ORDER BY 1 ASC
           LIMIT 12`
        : `SELECT TO_CHAR(DATE_TRUNC('month', recorded_at), 'YYYY-MM') AS month,
                  COALESCE(SUM(amount), 0)::numeric AS revenue,
                  COUNT(*)::int AS bookings
           FROM community.revenue_ledger
           WHERE provider_id = $1
           GROUP BY 1
           ORDER BY 1 ASC
           LIMIT 12`;

      const result = isAdmin
        ? await pool.query(query)
        : await pool.query(query, [req.user!.sub]);

      res.json({
        data: result.rows.map((r) => ({
          month: r.month,
          revenue: Number(r.revenue),
          bookings: r.bookings,
        })),
      });
    } catch (err) {
      res.status(500).json({ message: "Failed to fetch revenue chart", error: (err as Error).message });
    }
  }
);

export default router;