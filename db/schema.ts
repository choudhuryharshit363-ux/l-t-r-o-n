import { boolean, index, pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";

// Notes, to-dos and reminders captured by voice. Scoped to an anonymous device id
// generated in the browser (no accounts yet).
export const notes = pgTable(
  "notes",
  {
    id: serial().primaryKey(),
    deviceId: text("device_id").notNull(),
    kind: text().notNull().default("note"), // "note" | "todo" | "reminder"
    content: text().notNull(),
    dueAt: text("due_at"), // free-form, as spoken ("tomorrow at 9am")
    done: boolean().notNull().default(false),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [index("notes_device_idx").on(t.deviceId)],
);

export type Note = typeof notes.$inferSelect;
