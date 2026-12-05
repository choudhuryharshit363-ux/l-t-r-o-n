CREATE TABLE "notes" (
	"id" serial PRIMARY KEY,
	"device_id" text NOT NULL,
	"kind" text DEFAULT 'note' NOT NULL,
	"content" text NOT NULL,
	"due_at" text,
	"done" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "notes_device_idx" ON "notes" ("device_id");