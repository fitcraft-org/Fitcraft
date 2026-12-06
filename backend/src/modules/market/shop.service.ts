import { Injectable } from '@nestjs/common';
import type { OrderInput, PurchaseQuote, PurchaseReceipt, ShopCategory, ShopProduct, ShopProductDetail } from '@fitcraft/shared';
import { and, asc, eq, sql } from 'drizzle-orm';
import { conflict, notFound } from '../../common/errors';
import { mediaUrl } from '../../common/views';
import { type Database, InjectDb } from '../../db/db.module';
import { courseLessons, courses, shopOrders, shopProducts } from '../../db/schema';
import { VaultService } from '../vault/vault.service';
import { inrQuote, linksToCourse, preferredCraft, productItem } from './rules';

type ProductRow = typeof shopProducts.$inferSelect;
type OrderRow = typeof shopOrders.$inferSelect;

/**
 * The Fitness Shop (demo): products with a photo, a line and three details,
 * linked to a course that uses them. Orders are only recorded (`placed_demo`):
 * nothing is charged or shipped.
 */
@Injectable()
export class ShopService {
  constructor(
    @InjectDb() private readonly db: Database,
    private readonly vault: VaultService,
  ) {}

  private toProduct(p: ProductRow): ShopProduct {
    return { id: p.id, slug: p.slug, name: p.name, category: p.category as ShopCategory, priceInr: p.priceInr, imageUrl: mediaUrl(p.imageKey), blurb: p.blurb, sample: p.isDemo };
  }

  /** GET /market/products?category=: in display order. */
  async products(category?: ShopCategory): Promise<ShopProduct[]> {
    const rows = await this.db
      .select()
      .from(shopProducts)
      .where(category ? eq(shopProducts.category, category) : undefined)
      .orderBy(asc(shopProducts.position), asc(shopProducts.name));
    return rows.map((p) => this.toProduct(p));
  }

  private async row(slug: string): Promise<ProductRow> {
    const [p] = await this.db.select().from(shopProducts).where(eq(shopProducts.slug, slug));
    if (!p) throw notFound('Product');
    return p;
  }

  /** GET /market/products/:slug: with its gallery, details and the course that uses it. */
  async product(slug: string): Promise<ShopProductDetail> {
    const p = await this.row(slug);
    return {
      ...this.toProduct(p),
      gallery: p.gallery.map((k) => mediaUrl(k)).filter((u): u is string => !!u),
      details: p.details,
      usedIn: await this.usedIn(p),
    };
  }

  /**
   * A published course that needs the product's equipment: the course's own
   * equipment when it lists any, else its lessons' (the course page's rule).
   * The craft that fits the category first (yoga for yoga, else gym), then by position.
   */
  private async usedIn(p: ProductRow): Promise<ShopProductDetail['usedIn']> {
    const tag = p.equipment;
    if (!linksToCourse(tag)) return null;
    const needs = sql`(
      (cardinality(${courses.equipment}) > 0 and ${tag} = any(${courses.equipment}))
      or (cardinality(${courses.equipment}) = 0 and exists (select 1 from ${courseLessons} l where l.course_id = ${courses.id} and ${tag} = any(l.equipment)))
    )`;
    const [c] = await this.db
      .select({ craft: courses.craft, slug: courses.slug, title: courses.title })
      .from(courses)
      .where(and(eq(courses.state, 'published'), needs))
      .orderBy(sql`case when ${courses.craft} = ${preferredCraft(p.category as ShopCategory)} then 0 else 1 end`, asc(courses.position), asc(courses.title))
      .limit(1);
    return c ?? null;
  }

  /** GET /market/products/:slug/quote?qty=: the INR price for the quantity; no fee, nothing charged. */
  async quote(slug: string, qty: number): Promise<PurchaseQuote> {
    const p = await this.row(slug);
    return inrQuote('product', productItem(p.name, qty), p.priceInr * qty);
  }

  /** POST /market/products/:slug/order: records a demo order once per key (the same key for another product is 409). */
  async order(userId: string, slug: string, input: OrderInput): Promise<{ receipt: PurchaseReceipt; created: boolean }> {
    const p = await this.row(slug);
    const mine = and(eq(shopOrders.userId, userId), eq(shopOrders.idempotencyKey, input.idempotencyKey));
    const [inserted] = await this.db
      .insert(shopOrders)
      .values({ userId, productId: p.id, qty: input.qty, totalInr: p.priceInr * input.qty, idempotencyKey: input.idempotencyKey, status: 'placed_demo' })
      .onConflictDoNothing({ target: [shopOrders.userId, shopOrders.idempotencyKey] })
      .returning();
    let order: OrderRow | undefined = inserted;
    if (!order) {
      [order] = await this.db.select().from(shopOrders).where(mine);
      if (!order) throw notFound('Order');
      if (order.productId !== p.id) throw conflict('idempotency_key_reused', 'This key was already used for a different order');
    }
    const b = await this.vault.balances(this.db, userId);
    return {
      receipt: {
        kind: 'product',
        item: productItem(p.name, order.qty),
        total: order.totalInr,
        currency: 'INR',
        txHash: null,
        sneaker: null,
        balances: { FTC: b.FTC, PROFIT: b.PROFIT },
        at: order.createdAt.toISOString(),
      },
      created: !!inserted,
    };
  }
}
