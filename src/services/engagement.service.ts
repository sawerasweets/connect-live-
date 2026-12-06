import prisma from '../lib/prisma';
import { v4 as uuidv4 } from 'uuid';

export interface TaskDefinition {
  key: string;
  title: string;
  description: string;
  coins: number;
  frequency: 'ONCE' | 'DAILY';
  icon: string;
}

export const TASK_CATALOG: TaskDefinition[] = [
  {
    key: 'COMPLETE_PROFILE',
    title: 'Complete Your Profile',
    description: 'Add a short bio (5+ characters) and set your country.',
    coins: 30,
    frequency: 'ONCE',
    icon: 'person',
  },
  {
    key: 'FOLLOW_CREATOR',
    title: 'Follow a Creator',
    description: 'Follow at least 1 creator or friend on ConnectLive.',
    coins: 25,
    frequency: 'ONCE',
    icon: 'favorite',
  },
  {
    key: 'UPLOAD_REEL',
    title: 'Post Your First Reel',
    description: 'Share a short video Reel with the community.',
    coins: 50,
    frequency: 'ONCE',
    icon: 'video',
  },
  {
    key: 'SEND_GIFT',
    title: 'Daily Cheer: Send a Gift',
    description: 'Send any virtual gift in a Live stream today.',
    coins: 40,
    frequency: 'DAILY',
    icon: 'gift',
  },
  {
    key: 'PLAY_GAME',
    title: 'Daily Player: Play a Mini-Game',
    description: 'Try Spin Wheel, Treasure Chest, or Lucky Dice today.',
    coins: 20,
    frequency: 'DAILY',
    icon: 'game',
  },
];

function getTodayDateString(): string {
  return new Date().toISOString().split('T')[0];
}

export class EngagementService {
  static async getTasksStatus(userId: string) {
    const today = getTodayDateString();
    const startOfToday = new Date(`${today}T00:00:00.000Z`);

    const [user, followCount, reelCount, giftsTodayCount, gamesTodayCount, claims] = await Promise.all([
      prisma.user.findUnique({
        where: { id: userId },
        select: { bio: true, country_code: true },
      }),
      prisma.follow.count({ where: { follower_id: userId } }),
      prisma.reel.count({ where: { author_id: userId } }),
      prisma.liveGift.count({ where: { sender_id: userId, created_at: { gte: startOfToday } } }),
      prisma.gameSession.count({ where: { user_id: userId, created_at: { gte: startOfToday } } }),
      prisma.taskClaim.findMany({ where: { user_id: userId } }),
    ]);

    const completionMap: Record<string, boolean> = {
      COMPLETE_PROFILE: !!(user?.bio && user.bio.trim().length >= 5 && user?.country_code),
      FOLLOW_CREATOR: followCount >= 1,
      UPLOAD_REEL: reelCount >= 1,
      SEND_GIFT: giftsTodayCount >= 1,
      PLAY_GAME: gamesTodayCount >= 1,
    };

    return TASK_CATALOG.map((task) => {
      const targetPeriod = task.frequency === 'ONCE' ? 'ONCE' : today;
      const isClaimed = claims.some((c) => c.task_key === task.key && c.claimed_date === targetPeriod);
      const isCompleted = completionMap[task.key] || false;

      return {
        ...task,
        is_completed: isCompleted,
        is_claimed: isClaimed,
        can_claim: isCompleted && !isClaimed,
      };
    });
  }

  static async claimTaskReward(userId: string, taskKey: string) {
    const task = TASK_CATALOG.find((t) => t.key === taskKey);
    if (!task) {
      throw new Error('Unknown task identifier.');
    }

    const statuses = await this.getTasksStatus(userId);
    const status = statuses.find((s) => s.key === taskKey);

    if (!status?.is_completed) {
      throw new Error('Task requirements are not yet completed.');
    }
    if (status.is_claimed) {
      throw new Error('Reward for this task has already been claimed.');
    }

    const claimedDate = task.frequency === 'ONCE' ? 'ONCE' : getTodayDateString();

    return prisma.$transaction(async (tx) => {
      const claim = await tx.taskClaim.create({
        data: {
          user_id: userId,
          task_key: task.key,
          coins_awarded: task.coins,
          claimed_date: claimedDate,
        },
      });

      const wallet = await tx.coinWallet.upsert({
        where: { user_id: userId },
        update: { available_coins: { increment: task.coins } },
        create: { user_id: userId, available_coins: task.coins, reserved_coins: 0 },
      });

      await tx.walletTransaction.create({
        data: {
          idempotency_key: `task_${userId}_${task.key}_${claimedDate}_${uuidv4()}`,
          transaction_type: 'TASK_REWARD',
          user_id: userId,
          coin_amount: task.coins,
          status: 'COMPLETED',
          reference_type: 'TASK',
          reference_id: claim.id,
        },
      });

      return {
        task_key: task.key,
        coins_awarded: task.coins,
        available_coins: wallet.available_coins,
      };
    });
  }

  static async playGame(params: {
    userId: string;
    gameType: 'SPIN_WHEEL' | 'TREASURE_CHEST' | 'DICE_ROLL';
    betCoins?: number;
    choice?: string;
  }) {
    const { userId, gameType, choice } = params;
    let betCoins = 20;
    let winCoins = 0;
    let resultLabel = '';
    let rollValue: number | string | null = null;

    if (gameType === 'SPIN_WHEEL') {
      betCoins = 20;
      const segments = [
        { label: '0 Coins (Better Luck)', coins: 0, weight: 25 },
        { label: '10 Coins', coins: 10, weight: 28 },
        { label: '25 Coins', coins: 25, weight: 22 },
        { label: '50 Coins', coins: 50, weight: 15 },
        { label: '100 Coins!', coins: 100, weight: 8 },
        { label: 'JACKPOT 200!', coins: 200, weight: 2 },
      ];
      const totalWeight = segments.reduce((acc, s) => acc + s.weight, 0);
      let roll = Math.random() * totalWeight;
      let picked = segments[0];
      for (const seg of segments) {
        if (roll < seg.weight) {
          picked = seg;
          break;
        }
        roll -= seg.weight;
      }
      winCoins = picked.coins;
      resultLabel = picked.label;
      rollValue = segments.indexOf(picked);
    } else if (gameType === 'TREASURE_CHEST') {
      betCoins = 30;
      const prizes = [
        { label: 'Empty Box (0)', coins: 0, weight: 30 },
        { label: 'Silver Coins (+15)', coins: 15, weight: 28 },
        { label: 'Gold Bag (+45)', coins: 45, weight: 25 },
        { label: 'Ruby Chest (+90)', coins: 90, weight: 12 },
        { label: 'Diamond Vault (+180)', coins: 180, weight: 5 },
      ];
      const totalWeight = prizes.reduce((acc, p) => acc + p.weight, 0);
      let roll = Math.random() * totalWeight;
      let picked = prizes[0];
      for (const p of prizes) {
        if (roll < p.weight) {
          picked = p;
          break;
        }
        roll -= p.weight;
      }
      winCoins = picked.coins;
      resultLabel = picked.label;
      rollValue = choice || '0';
    } else if (gameType === 'DICE_ROLL') {
      const allowedBets = [10, 25, 50, 100];
      betCoins = params.betCoins && allowedBets.includes(params.betCoins) ? params.betCoins : 25;
      const pick = (choice || 'HIGH').toUpperCase() === 'LOW' ? 'LOW' : 'HIGH';
      const dice = Math.floor(Math.random() * 6) + 1;
      const isWin = (pick === 'HIGH' && dice >= 4) || (pick === 'LOW' && dice <= 3);
      winCoins = isWin ? Math.round(betCoins * 1.8) : 0;
      resultLabel = `Rolled ${dice} (${dice >= 4 ? 'HIGH' : 'LOW'}) — ${isWin ? `Won ${winCoins}` : 'Lost'}`;
      rollValue = dice;
    } else {
      throw new Error('Unsupported mini-game type.');
    }

    const netCoins = winCoins - betCoins;

    return prisma.$transaction(async (tx) => {
      const wallet = await tx.coinWallet.findUnique({ where: { user_id: userId } });
      if (!wallet || wallet.available_coins < betCoins) {
        throw new Error(`Insufficient coins to play. Need ${betCoins} coins, available: ${wallet?.available_coins || 0}`);
      }

      const updatedWallet = await tx.coinWallet.update({
        where: { user_id: userId },
        data: { available_coins: { increment: netCoins } },
      });

      const session = await tx.gameSession.create({
        data: {
          user_id: userId,
          game_type: gameType,
          bet_coins: betCoins,
          win_coins: winCoins,
          net_coins: netCoins,
          result_label: resultLabel,
        },
      });

      await tx.walletTransaction.create({
        data: {
          idempotency_key: `game_${session.id}_${uuidv4()}`,
          transaction_type: netCoins >= 0 ? 'GAME_WIN' : 'GAME_PLAY',
          user_id: userId,
          coin_amount: netCoins,
          status: 'COMPLETED',
          reference_type: 'GAME',
          reference_id: session.id,
        },
      });

      return {
        session,
        roll_value: rollValue,
        bet_coins: betCoins,
        win_coins: winCoins,
        net_coins: netCoins,
        available_coins: updatedWallet.available_coins,
      };
    });
  }

  static async getGameHistory(userId: string) {
    return prisma.gameSession.findMany({
      where: { user_id: userId },
      orderBy: { created_at: 'desc' },
      take: 20,
    });
  }
}
