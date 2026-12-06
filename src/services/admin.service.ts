import prisma from '../lib/prisma';

export interface UpdateSettingDTO {
  adminId: string;
  settingKey: string;
  settingValue: string;
  reason: string;
  currencyOrScope?: string;
}

export class AdminService {
  /**
   * Retrieves dashboard statistics
   */
  static async getDashboardStats() {
    const [
      totalUsers,
      totalCreators,
      pendingCreators,
      pendingWithdrawals,
      pendingReports,
      completedCalls,
      totalMessages,
      salesSum,
      commissionSum,
      recentWithdrawals,
      recentTransactions,
    ] = await Promise.all([
      prisma.user.count({ where: { role: 'USER' } }),
      prisma.user.count({ where: { role: 'CREATOR' } }),
      prisma.creatorProfile.count({ where: { creator_status: 'PENDING' } }),
      prisma.withdrawalRequest.count({ where: { status: 'PENDING' } }),
      prisma.report.count({ where: { status: 'PENDING' } }),
      prisma.videoSession.count({ where: { status: 'COMPLETED' } }),
      prisma.privateMessage.count(),
      prisma.coinPurchase.aggregate({
        where: { status: 'COMPLETED' },
        _sum: { amount_paid: true, coins_credited: true },
      }),
      prisma.walletTransaction.aggregate({
        where: { transaction_type: { in: ['CALL_SETTLEMENT', 'MESSAGE_PAYMENT'] } },
        _sum: { commission_amount: true, gross_amount: true },
      }),
      prisma.withdrawalRequest.findMany({
        take: 10,
        orderBy: { requested_at: 'desc' },
        include: {
          creator: { select: { id: true, display_name: true, email: true } },
        },
      }),
      prisma.walletTransaction.findMany({
        take: 10,
        orderBy: { created_at: 'desc' },
      }),
    ]);

    return {
      overview: {
        total_users: totalUsers,
        total_creators: totalCreators,
        pending_creator_approvals: pendingCreators,
        pending_withdrawals: pendingWithdrawals,
        pending_reports: pendingReports,
        total_completed_calls: completedCalls,
        total_messages: totalMessages,
        total_sales_revenue: salesSum._sum.amount_paid || 0,
        total_coins_sold: salesSum._sum.coins_credited || 0,
        total_platform_commission: commissionSum._sum.commission_amount || 0,
        gross_interaction_volume: commissionSum._sum.gross_amount || 0,
      },
      recent_withdrawals: recentWithdrawals,
      recent_transactions: recentTransactions,
    };
  }

  /**
   * Updates an app setting with immutable audit log recording
   */
  static async updateSetting(dto: UpdateSettingDTO) {
    if (!dto.reason || dto.reason.trim().length === 0) {
      throw new Error('A valid reason is required for administrative setting changes.');
    }

    const existingSetting = await prisma.appSetting.findUnique({
      where: { setting_key: dto.settingKey },
    });

    const oldValue = existingSetting ? existingSetting.setting_value : null;

    return prisma.$transaction(async (tx) => {
      const updated = await tx.appSetting.upsert({
        where: { setting_key: dto.settingKey },
        update: {
          setting_value: dto.settingValue,
          currency_or_scope: dto.currencyOrScope || 'GLOBAL',
          updated_by: dto.adminId,
        },
        create: {
          setting_key: dto.settingKey,
          setting_value: dto.settingValue,
          currency_or_scope: dto.currencyOrScope || 'GLOBAL',
          updated_by: dto.adminId,
        },
      });

      // Immutable audit log
      await tx.adminAuditLog.create({
        data: {
          admin_id: dto.adminId,
          action: 'SETTING_UPDATE',
          target_type: 'APP_SETTING',
          target_id: dto.settingKey,
          old_value: oldValue,
          new_value: dto.settingValue,
          reason: dto.reason.trim(),
        },
      });

      return updated;
    });
  }

  /**
   * Lists all system settings
   */
  static async getSettings() {
    return prisma.appSetting.findMany({
      orderBy: { setting_key: 'asc' },
    });
  }

  /**
   * Creator verification approval/rejection
   */
  static async reviewCreator(adminId: string, creatorUserId: string, approved: boolean, reason?: string) {
    const profile = await prisma.creatorProfile.findUnique({
      where: { user_id: creatorUserId },
      include: { user: true },
    });

    if (!profile) {
      throw new Error('Creator profile not found.');
    }

    const status = approved ? 'APPROVED' : 'REJECTED';
    const verificationStatus = approved ? 'VERIFIED' : 'REJECTED';

    return prisma.$transaction(async (tx) => {
      const updated = await tx.creatorProfile.update({
        where: { user_id: creatorUserId },
        data: {
          creator_status: status,
          verification_status: verificationStatus,
          monetization_enabled: approved,
          approved_at: approved ? new Date() : null,
          id_verified_at: approved ? new Date() : null,
          rejection_reason: approved ? null : (reason || 'Did not meet requirements.'),
        },
      });

      // Update user role to CREATOR if approved
      if (approved) {
        await tx.user.update({
          where: { id: creatorUserId },
          data: { role: 'CREATOR' },
        });
      }

      // Record audit log
      await tx.adminAuditLog.create({
        data: {
          admin_id: adminId,
          action: approved ? 'CREATOR_APPROVAL' : 'CREATOR_REJECTION',
          target_type: 'USER',
          target_id: creatorUserId,
          old_value: profile.creator_status,
          new_value: status,
          reason: reason || (approved ? 'Meets all verification criteria' : 'Rejected criteria'),
        },
      });

      return updated;
    });
  }

  /**
   * Moderator action on user (Suspend, Ban, Unban)
   */
  static async updateUserAccountStatus(adminId: string, targetUserId: string, newStatus: string, reason: string) {
    const user = await prisma.user.findUnique({
      where: { id: targetUserId },
    });

    if (!user) {
      throw new Error('User not found.');
    }

    return prisma.$transaction(async (tx) => {
      const updated = await tx.user.update({
        where: { id: targetUserId },
        data: { account_status: newStatus },
      });

      await tx.adminAuditLog.create({
        data: {
          admin_id: adminId,
          action: `USER_STATUS_${newStatus}`,
          target_type: 'USER',
          target_id: targetUserId,
          old_value: user.account_status,
          new_value: newStatus,
          reason,
        },
      });

      return updated;
    });
  }

  /**
   * Retrieves pending reports for moderation queue
   */
  static async getPendingReports() {
    return prisma.report.findMany({
      where: { status: 'PENDING' },
      include: {
        reporter: { select: { id: true, display_name: true, email: true } },
        reported_user: { select: { id: true, display_name: true, email: true, account_status: true } },
      },
      orderBy: { created_at: 'desc' },
    });
  }

  /**
   * Resolves a moderation report
   */
  static async resolveReport(adminId: string, reportId: string, actionTaken: string) {
    return prisma.report.update({
      where: { id: reportId },
      data: {
        status: 'RESOLVED',
        action_taken: actionTaken,
        reviewed_by: adminId,
      },
    });
  }

  /**
   * Audit logs viewer
   */
  static async getAuditLogs(limit = 50, offset = 0) {
    const [logs, total] = await Promise.all([
      prisma.adminAuditLog.findMany({
        take: limit,
        skip: offset,
        orderBy: { created_at: 'desc' },
        include: {
          admin: { select: { id: true, display_name: true, email: true } },
        },
      }),
      prisma.adminAuditLog.count(),
    ]);

    return { logs, total, limit, offset };
  }

  /**
   * Retrieves all withdrawal requests across the system
   */
  static async getAllWithdrawals(status?: string, limit = 50, offset = 0) {
    const where: any = {};
    if (status && status !== 'ALL') {
      where.status = status;
    }
    const [withdrawals, total] = await Promise.all([
      prisma.withdrawalRequest.findMany({
        where,
        take: limit,
        skip: offset,
        orderBy: { requested_at: 'desc' },
        include: {
          creator: { select: { id: true, display_name: true, email: true } },
        },
      }),
      prisma.withdrawalRequest.count({ where }),
    ]);

    return { withdrawals, total, limit, offset };
  }

  /**
   * Retrieves all registered users and creators for admin management
   */
  static async getAllUsers(role?: string, search?: string, limit = 50, offset = 0) {
    const where: any = {};
    if (role && role !== 'ALL') {
      where.role = role;
    }
    if (search && search.trim().length > 0) {
      where.OR = [
        { display_name: { contains: search } },
        { email: { contains: search } },
        { id: { contains: search } },
      ];
    }
    const [users, total] = await Promise.all([
      prisma.user.findMany({
        where,
        take: limit,
        skip: offset,
        orderBy: { created_at: 'desc' },
        include: {
          creator_profile: true,
          creator_rate: true,
          coin_wallet: true,
          creator_wallet: true,
        },
      }),
      prisma.user.count({ where }),
    ]);

    return { users, total, limit, offset };
  }

  /**
   * Retrieves system-wide wallet transaction history
   */
  static async getAllTransactions(limit = 50, offset = 0) {
    const [transactions, total] = await Promise.all([
      prisma.walletTransaction.findMany({
        take: limit,
        skip: offset,
        orderBy: { created_at: 'desc' },
      }),
      prisma.walletTransaction.count(),
    ]);

    return { transactions, total, limit, offset };
  }
}
