-- CreateTable
CREATE TABLE IF NOT EXISTS "User" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "username" TEXT,
    "display_name" TEXT NOT NULL,
    "email" TEXT,
    "phone" TEXT,
    "password_hash" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'USER',
    "country_code" TEXT NOT NULL DEFAULT 'US',
    "preferred_language" TEXT NOT NULL DEFAULT 'en',
    "date_of_birth" DATETIME,
    "avatar_url" TEXT,
    "bio" TEXT,
    "is_online" BOOLEAN NOT NULL DEFAULT false,
    "last_seen" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "account_status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "CreatorProfile" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "user_id" TEXT NOT NULL,
    "creator_status" TEXT NOT NULL DEFAULT 'PENDING',
    "verification_status" TEXT NOT NULL DEFAULT 'UNVERIFIED',
    "monetization_enabled" BOOLEAN NOT NULL DEFAULT false,
    "id_document_url" TEXT,
    "id_verified_at" DATETIME,
    "approved_at" DATETIME,
    "rejection_reason" TEXT,
    "category" TEXT NOT NULL DEFAULT 'General',
    "followers_count" INTEGER NOT NULL DEFAULT 0,
    "total_calls_count" INTEGER NOT NULL DEFAULT 0,
    "rating" REAL NOT NULL DEFAULT 5.0,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "CreatorProfile_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "CreatorRate" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "creator_id" TEXT NOT NULL,
    "video_coins_per_minute" INTEGER NOT NULL DEFAULT 60,
    "message_coins" INTEGER NOT NULL DEFAULT 5,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "CreatorRate_creator_id_fkey" FOREIGN KEY ("creator_id") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "AppSetting" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "setting_key" TEXT NOT NULL,
    "setting_value" TEXT NOT NULL,
    "currency_or_scope" TEXT NOT NULL DEFAULT 'GLOBAL',
    "description" TEXT,
    "updated_by" TEXT,
    "updated_at" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "CoinWallet" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "user_id" TEXT NOT NULL,
    "available_coins" INTEGER NOT NULL DEFAULT 0,
    "reserved_coins" INTEGER NOT NULL DEFAULT 0,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "CoinWallet_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "CreatorWallet" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "creator_id" TEXT NOT NULL,
    "pending_amount" REAL NOT NULL DEFAULT 0.0,
    "available_amount" REAL NOT NULL DEFAULT 0.0,
    "reserved_amount" REAL NOT NULL DEFAULT 0.0,
    "withdrawn_amount" REAL NOT NULL DEFAULT 0.0,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "CreatorWallet_creator_id_fkey" FOREIGN KEY ("creator_id") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "WalletTransaction" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "idempotency_key" TEXT NOT NULL,
    "transaction_type" TEXT NOT NULL,
    "user_id" TEXT,
    "creator_id" TEXT,
    "coin_amount" INTEGER NOT NULL DEFAULT 0,
    "gross_amount" REAL NOT NULL DEFAULT 0.0,
    "commission_amount" REAL NOT NULL DEFAULT 0.0,
    "creator_amount" REAL NOT NULL DEFAULT 0.0,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "status" TEXT NOT NULL DEFAULT 'COMPLETED',
    "reference_type" TEXT NOT NULL,
    "reference_id" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "VideoSession" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "caller_id" TEXT NOT NULL,
    "creator_id" TEXT NOT NULL,
    "provider_session_id" TEXT NOT NULL,
    "call_type" TEXT NOT NULL DEFAULT 'FREE',
    "started_at" DATETIME,
    "ended_at" DATETIME,
    "verified_duration_seconds" INTEGER NOT NULL DEFAULT 0,
    "rate_snapshot" INTEGER NOT NULL DEFAULT 0,
    "commission_snapshot" REAL NOT NULL DEFAULT 0.20,
    "coin_charge" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'REQUESTED',
    "termination_reason" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "VideoSession_caller_id_fkey" FOREIGN KEY ("caller_id") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "VideoSession_creator_id_fkey" FOREIGN KEY ("creator_id") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "PrivateMessage" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "conversation_id" TEXT NOT NULL,
    "sender_id" TEXT NOT NULL,
    "receiver_id" TEXT NOT NULL,
    "message_type" TEXT NOT NULL DEFAULT 'TEXT',
    "content" TEXT NOT NULL,
    "delivery_status" TEXT NOT NULL DEFAULT 'SENT',
    "coin_charge" INTEGER NOT NULL DEFAULT 0,
    "rate_snapshot" INTEGER NOT NULL DEFAULT 0,
    "commission_snapshot" REAL NOT NULL DEFAULT 0.20,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PrivateMessage_sender_id_fkey" FOREIGN KEY ("sender_id") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PrivateMessage_receiver_id_fkey" FOREIGN KEY ("receiver_id") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "CoinPurchase" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "user_id" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "provider_transaction_id" TEXT NOT NULL,
    "idempotency_key" TEXT NOT NULL,
    "package_id" TEXT NOT NULL,
    "amount_paid" REAL NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "coins_credited" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'COMPLETED',
    "verified_at" DATETIME,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CoinPurchase_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "WithdrawalRequest" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "creator_id" TEXT NOT NULL,
    "amount" REAL NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "payout_method" TEXT NOT NULL,
    "payout_details" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "provider_reference" TEXT,
    "rejection_reason" TEXT,
    "requested_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewed_at" DATETIME,
    "reviewed_by" TEXT,
    "paid_at" DATETIME,
    CONSTRAINT "WithdrawalRequest_creator_id_fkey" FOREIGN KEY ("creator_id") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "Report" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "reporter_id" TEXT NOT NULL,
    "reported_user_id" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "evidence_reference" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "action_taken" TEXT,
    "reviewed_by" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Report_reporter_id_fkey" FOREIGN KEY ("reporter_id") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Report_reported_user_id_fkey" FOREIGN KEY ("reported_user_id") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "Block" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "blocker_id" TEXT NOT NULL,
    "blocked_id" TEXT NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Block_blocker_id_fkey" FOREIGN KEY ("blocker_id") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Block_blocked_id_fkey" FOREIGN KEY ("blocked_id") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "Notification" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "user_id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "payload" TEXT,
    "read_at" DATETIME,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Notification_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "AdminAuditLog" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "admin_id" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "target_type" TEXT NOT NULL,
    "target_id" TEXT NOT NULL,
    "old_value" TEXT,
    "new_value" TEXT,
    "reason" TEXT NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AdminAuditLog_admin_id_fkey" FOREIGN KEY ("admin_id") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "RefreshToken" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "user_id" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "expires_at" DATETIME NOT NULL,
    "revoked" BOOLEAN NOT NULL DEFAULT false,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "RefreshToken_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "CoinPackage" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "coins" INTEGER NOT NULL,
    "bonus_coins" INTEGER NOT NULL DEFAULT 0,
    "price" REAL NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "badge" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "DailyReward" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "user_id" TEXT NOT NULL,
    "reward_day" INTEGER NOT NULL,
    "coins_awarded" INTEGER NOT NULL,
    "claimed_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "DailyReward_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "FreeCallRecord" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "caller_id" TEXT NOT NULL,
    "creator_id" TEXT NOT NULL,
    "duration_seconds" INTEGER NOT NULL DEFAULT 0,
    "session_date" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "FreeCallRecord_caller_id_fkey" FOREIGN KEY ("caller_id") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "Follow" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "follower_id" TEXT NOT NULL,
    "following_id" TEXT NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Follow_follower_id_fkey" FOREIGN KEY ("follower_id") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Follow_following_id_fkey" FOREIGN KEY ("following_id") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "Reel" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "author_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "caption" TEXT,
    "video_url" TEXT NOT NULL,
    "thumbnail_url" TEXT,
    "music_name" TEXT NOT NULL DEFAULT 'Original Sound',
    "likes_count" INTEGER NOT NULL DEFAULT 0,
    "comments_count" INTEGER NOT NULL DEFAULT 0,
    "views_count" INTEGER NOT NULL DEFAULT 0,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Reel_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ReelLike" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "reel_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ReelLike_reel_id_fkey" FOREIGN KEY ("reel_id") REFERENCES "Reel" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ReelLike_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ReelComment" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "reel_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ReelComment_reel_id_fkey" FOREIGN KEY ("reel_id") REFERENCES "Reel" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ReelComment_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "GiftItem" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "emoji" TEXT NOT NULL,
    "coin_cost" INTEGER NOT NULL,
    "animation_type" TEXT NOT NULL DEFAULT 'SPARKLE',
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "LiveStream" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "host_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'Chat & Chill',
    "status" TEXT NOT NULL DEFAULT 'LIVE',
    "viewer_count" INTEGER NOT NULL DEFAULT 0,
    "total_gifts_coins" INTEGER NOT NULL DEFAULT 0,
    "started_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ended_at" DATETIME,
    CONSTRAINT "LiveStream_host_id_fkey" FOREIGN KEY ("host_id") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "LiveGift" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "stream_id" TEXT NOT NULL,
    "sender_id" TEXT NOT NULL,
    "host_id" TEXT NOT NULL,
    "gift_id" TEXT NOT NULL,
    "gift_name" TEXT NOT NULL,
    "gift_emoji" TEXT NOT NULL,
    "coin_amount" INTEGER NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "LiveGift_stream_id_fkey" FOREIGN KEY ("stream_id") REFERENCES "LiveStream" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "LiveGift_sender_id_fkey" FOREIGN KEY ("sender_id") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "LiveGift_host_id_fkey" FOREIGN KEY ("host_id") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "TaskClaim" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "user_id" TEXT NOT NULL,
    "task_key" TEXT NOT NULL,
    "coins_awarded" INTEGER NOT NULL,
    "claimed_date" TEXT NOT NULL,
    "claimed_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "TaskClaim_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "GameSession" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "user_id" TEXT NOT NULL,
    "game_type" TEXT NOT NULL,
    "bet_coins" INTEGER NOT NULL,
    "win_coins" INTEGER NOT NULL,
    "net_coins" INTEGER NOT NULL,
    "result_label" TEXT NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "GameSession_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "PayoutAccount" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "user_id" TEXT NOT NULL,
    "method" TEXT NOT NULL,
    "account_title" TEXT NOT NULL,
    "account_number" TEXT NOT NULL,
    "bank_name" TEXT,
    "branch_code" TEXT,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "PayoutAccount_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "User_username_key" ON "User"("username");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "User_phone_key" ON "User"("phone");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "User_country_code_idx" ON "User"("country_code");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "User_role_idx" ON "User"("role");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "User_account_status_idx" ON "User"("account_status");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "CreatorProfile_user_id_key" ON "CreatorProfile"("user_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "CreatorProfile_creator_status_idx" ON "CreatorProfile"("creator_status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "CreatorProfile_verification_status_idx" ON "CreatorProfile"("verification_status");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "CreatorRate_creator_id_key" ON "CreatorRate"("creator_id");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "AppSetting_setting_key_key" ON "AppSetting"("setting_key");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "AppSetting_setting_key_idx" ON "AppSetting"("setting_key");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "CoinWallet_user_id_key" ON "CoinWallet"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "CreatorWallet_creator_id_key" ON "CreatorWallet"("creator_id");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "WalletTransaction_idempotency_key_key" ON "WalletTransaction"("idempotency_key");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "WalletTransaction_user_id_idx" ON "WalletTransaction"("user_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "WalletTransaction_creator_id_idx" ON "WalletTransaction"("creator_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "WalletTransaction_transaction_type_idx" ON "WalletTransaction"("transaction_type");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "WalletTransaction_idempotency_key_idx" ON "WalletTransaction"("idempotency_key");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "VideoSession_provider_session_id_key" ON "VideoSession"("provider_session_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "VideoSession_caller_id_idx" ON "VideoSession"("caller_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "VideoSession_creator_id_idx" ON "VideoSession"("creator_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "VideoSession_status_idx" ON "VideoSession"("status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "PrivateMessage_conversation_id_idx" ON "PrivateMessage"("conversation_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "PrivateMessage_sender_id_idx" ON "PrivateMessage"("sender_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "PrivateMessage_receiver_id_idx" ON "PrivateMessage"("receiver_id");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "CoinPurchase_provider_transaction_id_key" ON "CoinPurchase"("provider_transaction_id");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "CoinPurchase_idempotency_key_key" ON "CoinPurchase"("idempotency_key");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "CoinPurchase_user_id_idx" ON "CoinPurchase"("user_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "CoinPurchase_provider_transaction_id_idx" ON "CoinPurchase"("provider_transaction_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "WithdrawalRequest_creator_id_idx" ON "WithdrawalRequest"("creator_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "WithdrawalRequest_status_idx" ON "WithdrawalRequest"("status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Report_reporter_id_idx" ON "Report"("reporter_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Report_reported_user_id_idx" ON "Report"("reported_user_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Report_status_idx" ON "Report"("status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Block_blocker_id_idx" ON "Block"("blocker_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Block_blocked_id_idx" ON "Block"("blocked_id");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "Block_blocker_id_blocked_id_key" ON "Block"("blocker_id", "blocked_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Notification_user_id_idx" ON "Notification"("user_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Notification_read_at_idx" ON "Notification"("read_at");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "AdminAuditLog_admin_id_idx" ON "AdminAuditLog"("admin_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "AdminAuditLog_target_type_idx" ON "AdminAuditLog"("target_type");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "AdminAuditLog_created_at_idx" ON "AdminAuditLog"("created_at");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "RefreshToken_token_hash_key" ON "RefreshToken"("token_hash");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "RefreshToken_user_id_idx" ON "RefreshToken"("user_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "RefreshToken_token_hash_idx" ON "RefreshToken"("token_hash");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "DailyReward_user_id_idx" ON "DailyReward"("user_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "DailyReward_claimed_at_idx" ON "DailyReward"("claimed_at");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "FreeCallRecord_caller_id_idx" ON "FreeCallRecord"("caller_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "FreeCallRecord_creator_id_idx" ON "FreeCallRecord"("creator_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "FreeCallRecord_session_date_idx" ON "FreeCallRecord"("session_date");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Follow_follower_id_idx" ON "Follow"("follower_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Follow_following_id_idx" ON "Follow"("following_id");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "Follow_follower_id_following_id_key" ON "Follow"("follower_id", "following_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Reel_author_id_idx" ON "Reel"("author_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Reel_created_at_idx" ON "Reel"("created_at");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ReelLike_reel_id_idx" ON "ReelLike"("reel_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ReelLike_user_id_idx" ON "ReelLike"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "ReelLike_reel_id_user_id_key" ON "ReelLike"("reel_id", "user_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ReelComment_reel_id_idx" ON "ReelComment"("reel_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ReelComment_created_at_idx" ON "ReelComment"("created_at");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "LiveStream_host_id_idx" ON "LiveStream"("host_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "LiveStream_status_idx" ON "LiveStream"("status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "LiveStream_started_at_idx" ON "LiveStream"("started_at");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "LiveGift_stream_id_idx" ON "LiveGift"("stream_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "LiveGift_host_id_idx" ON "LiveGift"("host_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "LiveGift_sender_id_idx" ON "LiveGift"("sender_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "TaskClaim_user_id_idx" ON "TaskClaim"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "TaskClaim_user_id_task_key_claimed_date_key" ON "TaskClaim"("user_id", "task_key", "claimed_date");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "GameSession_user_id_idx" ON "GameSession"("user_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "GameSession_created_at_idx" ON "GameSession"("created_at");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "PayoutAccount_user_id_idx" ON "PayoutAccount"("user_id");

