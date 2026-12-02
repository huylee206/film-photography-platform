import { Router, Request, Response } from "express";
import { z } from "zod";
import { pool } from "../config/db";
import {
  authenticate,
  authorizeRoles,
  AuthenticatedRequest,
} from "../middlewares/auth.middleware";

const router = Router();

const createPostSchema = z.object({
  title: z.string().min(5).max(250),
  content: z.string().min(10),
  filmStockTag: z.string().max(100).optional(),
  isExpertArticle: z.boolean().optional().default(false),
});

const updatePostSchema = z.object({
  title: z.string().min(5).max(250).optional(),
  content: z.string().min(10).optional(),
  filmStockTag: z.string().max(100).optional(),
});

const createWorkshopSchema = z.object({
  spaceId: z.string().uuid(),
  title: z.string().min(5).max(200),
  description: z.string().optional(),
  ticketPrice: z.number().min(0).default(0),
  maxParticipants: z.number().int().min(1).max(100).default(10),
  scheduledAt: z.string().datetime(),
});

// ==================== COMMUNITY & EXPERT POSTS ====================

router.get("/community/posts", async (req: Request, res: Response) => {
  const { tag, expertOnly, limit = "20", offset = "0" } = req.query as Record<string, string>;
  const conditions: string[] = [];
  const values: unknown[] = [];

  if (tag) {
    values.push(tag);
    conditions.push(`film_stock_tag ILIKE $${values.length}`);
  }
  if (expertOnly === "true") {
    conditions.push(`is_expert_article = TRUE`);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
  values.push(Math.min(Number(limit) || 20, 100));
  values.push(Math.max(Number(offset) || 0, 0));

  try {
    const query = `
      SELECT id, author_id AS "authorId", title, content,
             film_stock_tag AS "filmStockTag",
             is_expert_article AS "isExpertArticle",
             created_at AS "createdAt"
      FROM community.posts
      ${whereClause}
      ORDER BY created_at DESC
      LIMIT $${values.length - 1} OFFSET $${values.length}
    `;
    const result = await pool.query(query, values);
    res.json({ data: result.rows, count: result.rowCount });
  } catch (err) {
    res.status(500).json({ message: "Failed to fetch posts", error: (err as Error).message });
  }
});

router.post(
  "/community/posts",
  authenticate,
  async (req: AuthenticatedRequest, res: Response) => {
    const parsed = createPostSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ message: "Validation failed", errors: parsed.error.flatten() });
      return;
    }

    const { title, content, filmStockTag, isExpertArticle } = parsed.data;
    const user = req.user!;

    // Only EXPERT or ADMIN can publish verified Expert Articles
    if (isExpertArticle && user.role !== "EXPERT" && user.role !== "ADMIN") {
      res.status(403).json({
        message: "Only users with EXPERT or ADMIN role can publish expert articles",
      });
      return;
    }

    try {
      const result = await pool.query(
        `INSERT INTO community.posts (author_id, title, content, film_stock_tag, is_expert_article)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, author_id AS "authorId", title, content,
                   film_stock_tag AS "filmStockTag",
                   is_expert_article AS "isExpertArticle",
                   created_at AS "createdAt"`,
        [user.sub, title, content, filmStockTag || null, isExpertArticle]
      );
      res.status(201).json({ data: result.rows[0] });
    } catch (err) {
      res.status(500).json({ message: "Failed to create post", error: (err as Error).message });
    }
  }
);

router.put(
  "/community/posts/:id",
  authenticate,
  async (req: AuthenticatedRequest, res: Response) => {
    const postId = String(req.params.id);
    const parsed = updatePostSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ message: "Validation failed", errors: parsed.error.flatten() });
      return;
    }

    try {
      const existing = await pool.query(
        `SELECT author_id FROM community.posts WHERE id = $1`,
        [postId]
      );
      if (existing.rowCount === 0) {
        res.status(404).json({ message: "Post not found" });
        return;
      }
      if (existing.rows[0].author_id !== req.user!.sub && req.user!.role !== "ADMIN") {
        res.status(403).json({ message: "You can only edit your own posts" });
        return;
      }

      const { title, content, filmStockTag } = parsed.data;
      const updated = await pool.query(
        `UPDATE community.posts
         SET title = COALESCE($1, title),
             content = COALESCE($2, content),
             film_stock_tag = COALESCE($3, film_stock_tag)
         WHERE id = $4
         RETURNING id, author_id AS "authorId", title, content,
                   film_stock_tag AS "filmStockTag",
                   is_expert_article AS "isExpertArticle",
                   created_at AS "createdAt"`,
        [title ?? null, content ?? null, filmStockTag ?? null, postId]
      );
      res.json({ data: updated.rows[0] });
    } catch (err) {
      res.status(500).json({ message: "Failed to update post", error: (err as Error).message });
    }
  }
);

router.delete(
  "/community/posts/:id",
  authenticate,
  async (req: AuthenticatedRequest, res: Response) => {
    const postId = String(req.params.id);
    try {
      const existing = await pool.query(
        `SELECT author_id FROM community.posts WHERE id = $1`,
        [postId]
      );
      if (existing.rowCount === 0) {
        res.status(404).json({ message: "Post not found" });
        return;
      }
      if (existing.rows[0].author_id !== req.user!.sub && req.user!.role !== "ADMIN") {
        res.status(403).json({ message: "You can only delete your own posts" });
        return;
      }
      await pool.query(`DELETE FROM community.posts WHERE id = $1`, [postId]);
      res.status(204).send();
    } catch (err) {
      res.status(500).json({ message: "Failed to delete post", error: (err as Error).message });
    }
  }
);

// ==================== WORKSHOPS (EXPERT HOSTED) ====================

router.get("/workshops", async (_req: Request, res: Response) => {
  try {
    const result = await pool.query(`
      SELECT w.id, w.expert_id AS "expertId", w.space_id AS "spaceId",
             w.title, w.description, w.ticket_price AS "ticketPrice",
             w.max_participants AS "maxParticipants",
             w.scheduled_at AS "scheduledAt", w.created_at AS "createdAt",
             COALESCE(COUNT(r.id), 0)::int AS "registeredCount"
      FROM community.workshops w
      LEFT JOIN community.workshop_registrations r ON r.workshop_id = w.id
      GROUP BY w.id
      ORDER BY w.scheduled_at ASC
    `);
    res.json({ data: result.rows });
  } catch (err) {
    res.status(500).json({ message: "Failed to fetch workshops", error: (err as Error).message });
  }
});

router.post(
  "/workshops",
  authenticate,
  authorizeRoles("EXPERT", "ADMIN"),
  async (req: AuthenticatedRequest, res: Response) => {
    const parsed = createWorkshopSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ message: "Validation failed", errors: parsed.error.flatten() });
      return;
    }

    const { spaceId, title, description, ticketPrice, maxParticipants, scheduledAt } = parsed.data;
    try {
      const result = await pool.query(
        `INSERT INTO community.workshops (expert_id, space_id, title, description, ticket_price, max_participants, scheduled_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING id, expert_id AS "expertId", space_id AS "spaceId",
                   title, description, ticket_price AS "ticketPrice",
                   max_participants AS "maxParticipants",
                   scheduled_at AS "scheduledAt", created_at AS "createdAt"`,
        [req.user!.sub, spaceId, title, description || null, ticketPrice, maxParticipants, scheduledAt]
      );
      res.status(201).json({ data: result.rows[0] });
    } catch (err) {
      res.status(500).json({ message: "Failed to create workshop", error: (err as Error).message });
    }
  }
);

router.post(
  "/workshops/:id/register",
  authenticate,
  async (req: AuthenticatedRequest, res: Response) => {
    const workshopId = String(req.params.id);
    const customerId = req.user!.sub;

    try {
      const wsRes = await pool.query(
        `SELECT id, max_participants FROM community.workshops WHERE id = $1`,
        [workshopId]
      );
      if (wsRes.rowCount === 0) {
        res.status(404).json({ message: "Workshop not found" });
        return;
      }

      const countRes = await pool.query(
        `SELECT COUNT(*)::int AS total FROM community.workshop_registrations WHERE workshop_id = $1`,
        [workshopId]
      );
      if (countRes.rows[0].total >= wsRes.rows[0].max_participants) {
        res.status(409).json({ message: "Workshop has reached maximum participants" });
        return;
      }

      const reg = await pool.query(
        `INSERT INTO community.workshop_registrations (workshop_id, customer_id)
         VALUES ($1, $2)
         ON CONFLICT (workshop_id, customer_id) DO NOTHING
         RETURNING id, workshop_id AS "workshopId", customer_id AS "customerId", registered_at AS "registeredAt"`,
        [workshopId, customerId]
      );
      if (reg.rowCount === 0) {
        res.status(409).json({ message: "You have already registered for this workshop" });
        return;
      }
      res.status(201).json({ data: reg.rows[0] });
    } catch (err) {
      res.status(500).json({ message: "Workshop registration failed", error: (err as Error).message });
    }
  }
);

export default router;