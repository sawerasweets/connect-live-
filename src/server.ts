import http from 'http';
import { Server as SocketIOServer } from 'socket.io';
import app from './app';
import { config } from './config';
import { registerSocketHandlers } from './sockets/callSocket';
import prisma from './lib/prisma';
import { ensureInitialDatabaseSeeded } from './lib/bootstrap';

const server = http.createServer(app);

const io = new SocketIOServer(server, {
  cors: {
    origin: config.corsOrigin === '*' ? true : config.corsOrigin.split(','),
    methods: ['GET', 'POST'],
    credentials: true,
  },
  pingTimeout: 60000,
  pingInterval: 25000,
});

// Register real-time call & chat socket handlers
registerSocketHandlers(io);

const PORT = config.port;

async function bootstrapAndListen() {
  await ensureInitialDatabaseSeeded();

  server.listen(PORT, () => {
    console.log(`===================================================`);
    console.log(`🚀 ConnectLive API Server running on port ${PORT}`);
    console.log(`🌍 Environment: ${config.nodeEnv}`);
    console.log(`🔒 Free-call server limit: ${config.platform.defaultFreeCallSeconds} seconds`);
    console.log(`💎 Default Platform Commission: ${config.platform.defaultCommissionPercent}%`);
    console.log(`===================================================`);
  });
}

bootstrapAndListen();

// Graceful shutdown handling
process.on('SIGTERM', async () => {
  console.log('SIGTERM received. Closing HTTP server and Prisma client...');
  server.close(async () => {
    await prisma.$disconnect();
    console.log('Server and database connections successfully closed.');
    process.exit(0);
  });
});

process.on('SIGINT', async () => {
  console.log('SIGINT received. Closing HTTP server and Prisma client...');
  server.close(async () => {
    await prisma.$disconnect();
    console.log('Server and database connections successfully closed.');
    process.exit(0);
  });
});

export { server, io };
