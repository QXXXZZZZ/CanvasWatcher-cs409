-- Community: course groups matched from synced Canvas courses, group messages, read markers and
-- direct messages between students.
ALTER TABLE "users" ADD COLUMN "community_hidden" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "community_messages" (
    "id" SERIAL NOT NULL,
    "group_key" TEXT NOT NULL,
    "user_id" UUID NOT NULL,
    "body" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "community_messages_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "community_reads" (
    "user_id" UUID NOT NULL,
    "group_key" TEXT NOT NULL,
    "last_read_id" INTEGER NOT NULL,

    CONSTRAINT "community_reads_pkey" PRIMARY KEY ("user_id","group_key")
);

CREATE TABLE "direct_messages" (
    "id" SERIAL NOT NULL,
    "sender_id" UUID NOT NULL,
    "recipient_id" UUID NOT NULL,
    "body" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "read_at" TIMESTAMPTZ(3),

    CONSTRAINT "direct_messages_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "community_messages_group_key_id_idx" ON "community_messages"("group_key", "id");
CREATE INDEX "direct_messages_sender_id_recipient_id_id_idx" ON "direct_messages"("sender_id", "recipient_id", "id");
CREATE INDEX "direct_messages_recipient_id_read_at_idx" ON "direct_messages"("recipient_id", "read_at");

ALTER TABLE "community_messages" ADD CONSTRAINT "community_messages_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "community_reads" ADD CONSTRAINT "community_reads_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "direct_messages" ADD CONSTRAINT "direct_messages_sender_id_fkey" FOREIGN KEY ("sender_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "direct_messages" ADD CONSTRAINT "direct_messages_recipient_id_fkey" FOREIGN KEY ("recipient_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
