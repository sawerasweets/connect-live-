import { Server as SocketIOServer, Socket } from 'socket.io';
import { verifyAccessToken } from '../utils/jwt';
import { UserService } from '../services/user.service';
import { CallService } from '../services/call.service';
import { MessageService } from '../services/message.service';
import { LiveService } from '../services/live.service';
import prisma from '../lib/prisma';
import { config } from '../config';

interface AuthenticatedSocket extends Socket {
  userId?: string;
  role?: string;
}

let ioInstance: SocketIOServer | null = null;
export function getIoInstance(): SocketIOServer | null {
  return ioInstance;
}

export function registerSocketHandlers(io: SocketIOServer) {
  ioInstance = io;
  // Mapping of active user sockets: userId -> Set<socketId>
  const userSocketMap = new Map<string, Set<string>>();
  // Mapping of active call timers for free calls: sessionId -> NodeJS.Timeout
  const freeCallTimers = new Map<string, NodeJS.Timeout>();
  // Mapping of live stream viewers: streamId -> Set<socketId>
  const liveViewersMap = new Map<string, Set<string>>();

  // Socket Authentication Middleware
  io.use(async (socket: AuthenticatedSocket, next) => {
    try {
      const token = socket.handshake.auth?.token || socket.handshake.headers?.authorization?.replace('Bearer ', '');
      if (!token) {
        return next(new Error('Authentication token required for WebSocket connection.'));
      }
      const decoded = verifyAccessToken(token);
      socket.userId = decoded.userId;
      socket.role = decoded.role;
      next();
    } catch {
      next(new Error('Invalid or expired WebSocket token.'));
    }
  });

  io.on('connection', async (socket: AuthenticatedSocket) => {
    const userId = socket.userId!;

    // Register socket ID in user mapping
    if (!userSocketMap.has(userId)) {
      userSocketMap.set(userId, new Set());
    }
    userSocketMap.get(userId)!.add(socket.id);

    // Update user online status
    await UserService.setOnlineStatus(userId, true);
    io.emit('user:presence', { userId, is_online: true });

    // Join user's personal notification room
    socket.join(`user_${userId}`);

    // ==========================================
    // 1. WEBRTC & CALL SIGNALING
    // ==========================================

    // Caller requests call
    socket.on('call:request', async (data: { creatorId: string; callType: 'FREE' | 'PAID' }, callback) => {
      try {
        const result = await CallService.initiateCall(userId, data.creatorId, data.callType);
        
        // Notify recipient with incoming call event
        io.to(`user_${data.creatorId}`).emit('call:incoming', {
          sessionId: result.session.id,
          callerId: userId,
          callType: data.callType,
          rateSnapshot: result.session.rate_snapshot,
          maxDurationSeconds: data.callType === 'FREE' ? config.platform.defaultFreeCallSeconds : null,
        });

        if (typeof callback === 'function') callback({ success: true, data: result });
      } catch (err: any) {
        if (typeof callback === 'function') callback({ success: false, error: err.message });
      }
    });

    // Callee accepts call
    socket.on('call:accept', async (data: { sessionId: string }, callback) => {
      try {
        const session = await CallService.acceptCall(data.sessionId, userId);
        
        // Notify caller that call was accepted
        io.to(`user_${session.caller_id}`).emit('call:accepted', {
          sessionId: session.id,
          creatorId: userId,
        });

        // ENFORCE SERVER-SIDE 15-SECOND FREE CALL LIMIT
        if (session.call_type === 'FREE') {
          const limitSeconds = config.platform.defaultFreeCallSeconds;
          const timer = setTimeout(async () => {
            try {
              const terminatedSession = await CallService.endCall(session.id, 'FREE_LIMIT_REACHED');
              
              // Emit server-side termination event to both parties
              io.to(`user_${session.caller_id}`).emit('call:terminated', {
                sessionId: session.id,
                reason: 'FREE_LIMIT_REACHED',
                message: `Free call reached the maximum limit of ${limitSeconds} seconds.`,
                durationSeconds: terminatedSession.verified_duration_seconds,
              });
              io.to(`user_${session.creator_id}`).emit('call:terminated', {
                sessionId: session.id,
                reason: 'FREE_LIMIT_REACHED',
                message: `Free call reached the maximum limit of ${limitSeconds} seconds.`,
                durationSeconds: terminatedSession.verified_duration_seconds,
              });
            } catch (error) {
              console.error('Error auto-terminating free call:', error);
            } finally {
              freeCallTimers.delete(session.id);
            }
          }, limitSeconds * 1000);

          freeCallTimers.set(session.id, timer);
        }

        if (typeof callback === 'function') callback({ success: true, data: session });
      } catch (err: any) {
        if (typeof callback === 'function') callback({ success: false, error: err.message });
      }
    });

    // Callee or Caller rejects call
    socket.on('call:reject', async (data: { sessionId: string; reason?: string }, callback) => {
      try {
        const session = await CallService.rejectCall(data.sessionId, userId, data.reason);
        const recipientId = session.caller_id === userId ? session.creator_id : session.caller_id;

        io.to(`user_${recipientId}`).emit('call:rejected', {
          sessionId: session.id,
          reason: data.reason || 'Call rejected',
        });

        if (typeof callback === 'function') callback({ success: true, data: session });
      } catch (err: any) {
        if (typeof callback === 'function') callback({ success: false, error: err.message });
      }
    });

    // Callee or Caller ends active call
    socket.on('call:end', async (data: { sessionId: string; reason?: string }, callback) => {
      try {
        // Clear any pending free-call timer
        if (freeCallTimers.has(data.sessionId)) {
          clearTimeout(freeCallTimers.get(data.sessionId)!);
          freeCallTimers.delete(data.sessionId);
        }

        const session = await CallService.endCall(data.sessionId, data.reason || 'USER_HANGUP');
        const recipientId = session.caller_id === userId ? session.creator_id : session.caller_id;

        io.to(`user_${recipientId}`).emit('call:ended', {
          sessionId: session.id,
          durationSeconds: session.verified_duration_seconds,
          coinCharge: session.coin_charge,
          reason: session.termination_reason,
        });

        if (typeof callback === 'function') callback({ success: true, data: session });
      } catch (err: any) {
        if (typeof callback === 'function') callback({ success: false, error: err.message });
      }
    });

    // WebRTC Peer Signaling (Relaying SDP Offer)
    socket.on('webrtc:offer', (data: { targetUserId: string; sdp: any; sessionId: string }) => {
      io.to(`user_${data.targetUserId}`).emit('webrtc:offer', {
        callerId: userId,
        sdp: data.sdp,
        sessionId: data.sessionId,
      });
    });

    // WebRTC Peer Signaling (Relaying SDP Answer)
    socket.on('webrtc:answer', (data: { targetUserId: string; sdp: any; sessionId: string }) => {
      io.to(`user_${data.targetUserId}`).emit('webrtc:answer', {
        creatorId: userId,
        sdp: data.sdp,
        sessionId: data.sessionId,
      });
    });

    // WebRTC Peer Signaling (Relaying ICE Candidate)
    socket.on('webrtc:ice-candidate', (data: { targetUserId: string; candidate: any; sessionId: string }) => {
      io.to(`user_${data.targetUserId}`).emit('webrtc:ice-candidate', {
        senderId: userId,
        candidate: data.candidate,
        sessionId: data.sessionId,
      });
    });

    // ==========================================
    // 2. REAL-TIME MESSAGING
    // ==========================================
    socket.on('message:send', async (data: { receiverId: string; content: string; messageType?: string }, callback) => {
      try {
        const message = await MessageService.sendMessage(
          userId,
          data.receiverId,
          data.content,
          data.messageType || 'TEXT'
        );

        // Emit to recipient
        io.to(`user_${data.receiverId}`).emit('message:receive', message);

        if (typeof callback === 'function') callback({ success: true, data: message });
      } catch (err: any) {
        if (typeof callback === 'function') callback({ success: false, error: err.message });
      }
    });

    socket.on('typing:start', (data: { receiverId: string }) => {
      io.to(`user_${data.receiverId}`).emit('typing:status', { userId, isTyping: true });
    });

    socket.on('typing:stop', (data: { receiverId: string }) => {
      io.to(`user_${data.receiverId}`).emit('typing:status', { userId, isTyping: false });
    });

    // ==========================================
    // 2B. LIVE STREAMING ROOMS & LIVE CHAT
    // ==========================================
    socket.on('live:join', async (data: { streamId: string }, callback) => {
      try {
        const roomName = `live_${data.streamId}`;
        socket.join(roomName);
        if (!liveViewersMap.has(data.streamId)) {
          liveViewersMap.set(data.streamId, new Set());
        }
        liveViewersMap.get(data.streamId)!.add(socket.id);
        const viewerCount = liveViewersMap.get(data.streamId)!.size;

        await LiveService.updateViewerCount(data.streamId, viewerCount);
        const joiner = await prisma.user.findUnique({
          where: { id: userId },
          select: { id: true, display_name: true },
        });

        io.to(roomName).emit('live:viewer-count', { streamId: data.streamId, viewer_count: viewerCount });
        io.to(roomName).emit('live:chat', {
          streamId: data.streamId,
          user_id: userId,
          display_name: joiner?.display_name || 'Guest',
          message: 'joined the live stream',
          is_system: true,
          timestamp: new Date().toISOString(),
        });

        if (typeof callback === 'function') callback({ success: true, viewer_count: viewerCount });
      } catch (err: any) {
        if (typeof callback === 'function') callback({ success: false, error: err.message });
      }
    });

    socket.on('live:leave', async (data: { streamId: string }) => {
      const roomName = `live_${data.streamId}`;
      socket.leave(roomName);
      const viewers = liveViewersMap.get(data.streamId);
      if (viewers) {
        viewers.delete(socket.id);
        const viewerCount = viewers.size;
        if (viewerCount === 0) liveViewersMap.delete(data.streamId);
        await LiveService.updateViewerCount(data.streamId, viewerCount);
        io.to(roomName).emit('live:viewer-count', { streamId: data.streamId, viewer_count: viewerCount });
      }
    });

    socket.on('live:chat', async (data: { streamId: string; message: string }) => {
      if (!data.message || !data.message.trim()) return;
      const sender = await prisma.user.findUnique({
        where: { id: userId },
        select: { id: true, display_name: true, avatar_url: true, role: true },
      });
      io.to(`live_${data.streamId}`).emit('live:chat', {
        streamId: data.streamId,
        user_id: userId,
        display_name: sender?.display_name || 'User',
        avatar_url: sender?.avatar_url,
        role: sender?.role || 'USER',
        message: data.message.trim(),
        is_system: false,
        timestamp: new Date().toISOString(),
      });
    });

    // ==========================================
    // 3. DISCONNECT & CLEANUP
    // ==========================================
    socket.on('disconnect', async () => {
      // Remove from any joined live stream rooms
      for (const [streamId, viewers] of liveViewersMap.entries()) {
        if (viewers.delete(socket.id)) {
          const count = viewers.size;
          if (count === 0) liveViewersMap.delete(streamId);
          await LiveService.updateViewerCount(streamId, count);
          io.to(`live_${streamId}`).emit('live:viewer-count', { streamId, viewer_count: count });
        }
      }

      const userSockets = userSocketMap.get(userId);
      if (userSockets) {
        userSockets.delete(socket.id);
        if (userSockets.size === 0) {
          userSocketMap.delete(userId);
          await UserService.setOnlineStatus(userId, false);
          io.emit('user:presence', { userId, is_online: false });
        }
      }
    });
  });
}
