import { storage } from "./storage";

export type NotificationType =
  | "fraud_flag"
  | "woo_error"
  | "order_approval"
  | "article_review"
  | "goal_reached"
  | "pipeline_stop";

export async function createAdminNotification(
  type: NotificationType,
  title: string,
  message: string,
  link?: string,
): Promise<void> {
  try {
    await storage.createAdminNotification({
      type,
      title,
      message,
      link: link ?? null,
      isRead: false,
    });
  } catch (err) {
    console.error("[Notifications] Failed to create notification:", err);
  }
}
