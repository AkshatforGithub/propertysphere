import type { Db } from "./db";

/** Email/SMS sandbox: messages go to an outbox table instead of being sent. */
export async function notify(db: Db, userId: string, subject: string, body: string, channel: "email" | "sms" = "email") {
  await db.query("INSERT INTO notifications (user_id, channel, subject, body) VALUES ($1, $2, $3, $4)", [userId, channel, subject, body]);
}
