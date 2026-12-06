import prisma from '../lib/prisma';
import { v4 as uuidv4 } from 'uuid';
import { toCents, fromCents } from '../utils/financial';
import { config } from '../config';

export class MessageService {
  /**
   * Generates a deterministic conversation ID for two users
   */
  static getConversationId(user1Id: string, user2Id: string): string {
    return [user1Id, user2Id].sort().join('_');
  }

  /**
   * Sends a private message with creator pay-per-message policy
   */
  static async sendMessage(senderId: string, receiverId: string, content: string, messageType = 'TEXT') {
    if (senderId === receiverId) {
      throw new Error('Cannot message yourself.');
    }

    if (!content || content.trim().length === 0) {
      throw new Error('Message content cannot be empty.');
    }

    // Check block status
    const block = await prisma.block.findFirst({
      where: {
        OR: [
          { blocker_id: senderId, blocked_id: receiverId },
          { blocker_id: receiverId, blocked_id: senderId },
        ],
      },
    });

    if (block) {
      throw new Error('Cannot send message. Communication is blocked between these accounts.');
    }

    const conversationId = this.getConversationId(senderId, receiverId);

    // Check if receiver is a creator with paid messaging configured
    const receiver = await prisma.user.findUnique({
      where: { id: receiverId },
      include: { creator_profile: true, creator_rate: true },
    });

    const isPaidReceiver =
      receiver?.role === 'CREATOR' &&
      receiver.creator_profile?.monetization_enabled &&
      receiver.creator_profile?.creator_status === 'APPROVED' &&
      (receiver.creator_rate?.message_coins || 0) > 0;

    const coinCharge = isPaidReceiver ? (receiver.creator_rate?.message_coins || 0) : 0;

    // Fetch commission setting
    const commissionSetting = await prisma.appSetting.findUnique({
      where: { setting_key: 'PLATFORM_COMMISSION_PERCENT' },
    });
    const commissionPercent = commissionSetting
      ? parseFloat(commissionSetting.setting_value)
      : config.platform.defaultCommissionPercent;

    const commissionSnapshot = commissionPercent / 100;
    const rateSnapshot = coinCharge;

    // If paid message, execute atomic deduction and creator credit
    return prisma.$transaction(async (tx) => {
      if (coinCharge > 0) {
        const senderWallet = await tx.coinWallet.findUnique({
          where: { user_id: senderId },
        });

        if (!senderWallet || senderWallet.available_coins < coinCharge) {
          throw new Error(
            `Insufficient coin balance. This creator charges ${coinCharge} coins per message. Current balance: ${senderWallet?.available_coins || 0}`
          );
        }

        // Deduct from sender
        await tx.coinWallet.update({
          where: { user_id: senderId },
          data: { available_coins: { decrement: coinCharge } },
        });

        // Exact financial split
        const grossAmount = fromCents(toCents(coinCharge * 1.0)); // 1 coin = 1 PKR major unit default
        const commissionAmount = fromCents(Math.round(toCents(grossAmount) * commissionSnapshot));
        const creatorAmount = fromCents(toCents(grossAmount) - toCents(commissionAmount));

        // Credit receiver creator wallet
        await tx.creatorWallet.upsert({
          where: { creator_id: receiverId },
          update: { available_amount: { increment: creatorAmount } },
          create: {
            creator_id: receiverId,
            available_amount: creatorAmount,
            pending_amount: 0.0,
            reserved_amount: 0.0,
            withdrawn_amount: 0.0,
            currency: config.platform.defaultCurrency,
          },
        });

        // Record sender deduction
        const messageRefId = `msg_${uuidv4()}`;
        await tx.walletTransaction.create({
          data: {
            idempotency_key: `msg_pay_${messageRefId}`,
            transaction_type: 'MESSAGE_PAYMENT',
            user_id: senderId,
            creator_id: receiverId,
            coin_amount: -coinCharge,
            gross_amount: grossAmount,
            commission_amount: commissionAmount,
            creator_amount: creatorAmount,
            currency: config.platform.defaultCurrency,
            status: 'COMPLETED',
            reference_type: 'MESSAGE',
            reference_id: messageRefId,
          },
        });

        // Record creator earning
        await tx.walletTransaction.create({
          data: {
            idempotency_key: `msg_earn_${messageRefId}`,
            transaction_type: 'CREATOR_EARNING',
            user_id: senderId,
            creator_id: receiverId,
            coin_amount: coinCharge,
            gross_amount: grossAmount,
            commission_amount: commissionAmount,
            creator_amount: creatorAmount,
            currency: config.platform.defaultCurrency,
            status: 'COMPLETED',
            reference_type: 'MESSAGE',
            reference_id: messageRefId,
          },
        });
      }

      // Create message record
      const message = await tx.privateMessage.create({
        data: {
          conversation_id: conversationId,
          sender_id: senderId,
          receiver_id: receiverId,
          message_type: messageType,
          content: content.trim(),
          delivery_status: 'SENT',
          coin_charge: coinCharge,
          rate_snapshot: rateSnapshot,
          commission_snapshot: commissionSnapshot,
        },
        include: {
          sender: { select: { id: true, display_name: true, avatar_url: true } },
        },
      });

      return message;
    });
  }

  /**
   * Retrieves messages for a conversation
   */
  static async getMessages(userId: string, otherUserId: string, limit = 50, offset = 0) {
    const conversationId = this.getConversationId(userId, otherUserId);

    const messages = await prisma.privateMessage.findMany({
      where: { conversation_id: conversationId },
      orderBy: { created_at: 'desc' },
      take: limit,
      skip: offset,
      include: {
        sender: { select: { id: true, display_name: true, avatar_url: true } },
      },
    });

    // Mark unread messages sent to current user as DELIVERED or READ
    await prisma.privateMessage.updateMany({
      where: {
        conversation_id: conversationId,
        receiver_id: userId,
        delivery_status: { in: ['SENT', 'DELIVERED'] },
      },
      data: { delivery_status: 'READ' },
    });

    return messages.reverse();
  }

  /**
   * Retrieves recent conversation threads for a user
   */
  static async getConversations(userId: string) {
    // Find all messages involving user
    const recentMessages = await prisma.privateMessage.findMany({
      where: {
        OR: [{ sender_id: userId }, { receiver_id: userId }],
      },
      orderBy: { created_at: 'desc' },
      take: 200,
      include: {
        sender: { select: { id: true, display_name: true, avatar_url: true, is_online: true } },
        receiver: { select: { id: true, display_name: true, avatar_url: true, is_online: true } },
      },
    });

    // Group by conversation_id to get latest message per thread
    const seenConversations = new Set<string>();
    const conversations = [];

    for (const msg of recentMessages) {
      if (!seenConversations.has(msg.conversation_id)) {
        seenConversations.add(msg.conversation_id);
        const otherUser = msg.sender_id === userId ? msg.receiver : msg.sender;
        conversations.push({
          conversation_id: msg.conversation_id,
          other_user: otherUser,
          last_message: {
            id: msg.id,
            content: msg.content,
            created_at: msg.created_at,
            delivery_status: msg.delivery_status,
            sender_id: msg.sender_id,
            coin_charge: msg.coin_charge,
          },
        });
      }
    }

    return conversations;
  }
}
