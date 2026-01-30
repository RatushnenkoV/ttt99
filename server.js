const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 3000;

// In-memory game storage
const games = new Map();

// Cleanup interval (check every minute)
const CLEANUP_INTERVAL = 60 * 1000;
const INACTIVITY_TIMEOUT = 10 * 60 * 1000; // 10 minutes

// Generate random game code (6 characters)
function generateGameCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}


// Create empty board (9 small boards, each 3x3)
function createEmptyBoard() {
  const board = [];
  for (let i = 0; i < 9; i++) {
    board.push(Array(9).fill(null));
  }
  return board;
}

// Check if three cells make a winning line
function checkWinner(cells) {
  const lines = [
    [0, 1, 2], [3, 4, 5], [6, 7, 8], // rows
    [0, 3, 6], [1, 4, 7], [2, 5, 8], // columns
    [0, 4, 8], [2, 4, 6]             // diagonals
  ];

  for (const [a, b, c] of lines) {
    if (cells[a] && cells[a] === cells[b] && cells[a] === cells[c]) {
      return cells[a];
    }
  }
  return null;
}

// Check if a small board is full
function isBoardFull(cells) {
  return cells.every(cell => cell !== null);
}

// Create new game
function createGame(isPrivate) {
  let code;
  do {
    code = generateGameCode();
  } while (games.has(code));

  const game = {
    code,
    isPrivate,
    players: { X: null, O: null },
    playerNames: { X: 'Player X', O: 'Player O' },
    board: createEmptyBoard(),
    bigBoard: Array(9).fill(null),
    currentPlayer: 'X',
    activeBoard: null, // null means any board is valid
    lastActivity: Date.now(),
    status: 'waiting', // waiting, playing, finished
    winner: null
  };

  games.set(code, game);
  return game;
}

// Get public game info (without secret key)
function getPublicGameInfo(game) {
  return {
    code: game.code,
    isPrivate: game.isPrivate,
    status: game.status,
    playerCount: (game.players.X ? 1 : 0) + (game.players.O ? 1 : 0)
  };
}

// Get full game state for players
function getGameState(game) {
  return {
    code: game.code,
    board: game.board,
    bigBoard: game.bigBoard,
    currentPlayer: game.currentPlayer,
    activeBoard: game.activeBoard,
    status: game.status,
    winner: game.winner,
    playerNames: game.playerNames,
    lastMove: game.lastMove || null
  };
}

// Clean up old games
function cleanupOldGames() {
  const now = Date.now();
  for (const [code, game] of games) {
    if (now - game.lastActivity > INACTIVITY_TIMEOUT) {
      // Notify players if any
      if (game.players.X) {
        io.to(game.players.X).emit('game-expired');
      }
      if (game.players.O) {
        io.to(game.players.O).emit('game-expired');
      }
      games.delete(code);
      console.log(`Game ${code} deleted due to inactivity`);
    }
  }
  broadcastGamesList();
}

// Broadcast games list to all connected clients
function broadcastGamesList() {
  const publicGames = [];
  for (const game of games.values()) {
    if (!game.isPrivate && game.status === 'waiting') {
      publicGames.push(getPublicGameInfo(game));
    }
  }
  io.emit('games-list', publicGames);
}

// Start cleanup interval
setInterval(cleanupOldGames, CLEANUP_INTERVAL);

// Serve static files
app.use(express.static(path.join(__dirname, 'public')));

// Socket.io connection handling
io.on('connection', (socket) => {
  console.log('User connected:', socket.id);

  // Send current games list
  const publicGames = [];
  for (const game of games.values()) {
    if (!game.isPrivate && game.status === 'waiting') {
      publicGames.push(getPublicGameInfo(game));
    }
  }
  socket.emit('games-list', publicGames);

  // Create game
  socket.on('create-game', (data) => {
    const { isPrivate, playerName } = data;
    const game = createGame(isPrivate);

    game.players.X = socket.id;
    game.playerNames.X = playerName || 'Player X';
    game.lastActivity = Date.now();

    socket.join(game.code);

    socket.emit('game-created', {
      code: game.code,
      isPrivate: game.isPrivate,
      player: 'X'
    });

    broadcastGamesList();
    console.log(`Game ${game.code} created by ${socket.id}`);
  });

  // Join game
  socket.on('join-game', (data) => {
    const { code, playerName } = data;
    const game = games.get(code.toUpperCase());

    if (!game) {
      socket.emit('join-error', { message: 'Game not found' });
      return;
    }

    if (game.status !== 'waiting') {
      socket.emit('join-error', { message: 'Game already started or finished' });
      return;
    }

    if (game.players.O) {
      socket.emit('join-error', { message: 'Game is full' });
      return;
    }

    game.players.O = socket.id;
    game.playerNames.O = playerName || 'Player O';
    game.status = 'playing';
    game.lastActivity = Date.now();

    socket.join(game.code);

    socket.emit('game-joined', {
      code: game.code,
      player: 'O'
    });

    // Notify both players that game started
    io.to(game.code).emit('game-start', getGameState(game));

    broadcastGamesList();
    console.log(`Player ${socket.id} joined game ${game.code}`);
  });

  // Rejoin game (for reconnecting players)
  socket.on('rejoin-game', (data) => {
    const { code, player } = data;
    const game = games.get(code);

    if (!game) {
      socket.emit('rejoin-error', { message: 'Game not found' });
      return;
    }

    // Update socket id for this player
    game.players[player] = socket.id;
    game.lastActivity = Date.now();

    socket.join(game.code);

    // Send current game state
    socket.emit('game-state', getGameState(game));

    console.log(`Player ${player} rejoined game ${game.code}`);
  });

  // Search game by code
  socket.on('search-game', (code) => {
    const game = games.get(code.toUpperCase());

    if (!game) {
      socket.emit('search-result', { found: false });
      return;
    }

    socket.emit('search-result', {
      found: true,
      game: getPublicGameInfo(game)
    });
  });

  // Make move
  socket.on('make-move', (data) => {
    const { code, boardIndex, cellIndex } = data;
    const game = games.get(code);

    if (!game) {
      socket.emit('move-error', { message: 'Game not found' });
      return;
    }

    if (game.status !== 'playing') {
      socket.emit('move-error', { message: 'Game is not in progress' });
      return;
    }

    // Check if it's this player's turn
    const player = game.players.X === socket.id ? 'X' :
                   game.players.O === socket.id ? 'O' : null;

    if (!player) {
      socket.emit('move-error', { message: 'You are not in this game' });
      return;
    }

    if (game.currentPlayer !== player) {
      socket.emit('move-error', { message: 'Not your turn' });
      return;
    }

    // Check if move is valid
    if (game.activeBoard !== null && game.activeBoard !== boardIndex) {
      socket.emit('move-error', { message: 'Invalid board' });
      return;
    }

    // Check if the target small board is already won
    if (game.bigBoard[boardIndex] !== null) {
      socket.emit('move-error', { message: 'This board is already won' });
      return;
    }

    // Check if cell is empty
    if (game.board[boardIndex][cellIndex] !== null) {
      socket.emit('move-error', { message: 'Cell is not empty' });
      return;
    }

    // Make the move
    game.board[boardIndex][cellIndex] = player;
    game.lastActivity = Date.now();
    game.lastMove = { boardIndex, cellIndex };

    // Check if this small board is won
    const smallWinner = checkWinner(game.board[boardIndex]);
    if (smallWinner) {
      game.bigBoard[boardIndex] = smallWinner;
    } else if (isBoardFull(game.board[boardIndex])) {
      game.bigBoard[boardIndex] = 'D'; // Draw
    }

    // Check if the game is won
    const gameWinner = checkWinner(game.bigBoard.map(b => b === 'D' ? null : b));
    if (gameWinner) {
      game.status = 'finished';
      game.winner = gameWinner;
    } else {
      // Check for global draw (all small boards resolved)
      const allResolved = game.bigBoard.every(b => b !== null);
      if (allResolved) {
        game.status = 'finished';
        game.winner = 'D';
      }
    }

    // Determine next active board
    if (game.status === 'playing') {
      // Next board is determined by the cell index of the last move
      const nextBoard = cellIndex;

      // If that board is already won or full, player can choose any valid board
      if (game.bigBoard[nextBoard] !== null) {
        game.activeBoard = null;
      } else {
        game.activeBoard = nextBoard;
      }

      // Switch player
      game.currentPlayer = player === 'X' ? 'O' : 'X';
    }

    // Send updated state to both players
    io.to(game.code).emit('game-update', getGameState(game));

    if (game.status === 'finished') {
      io.to(game.code).emit('game-over', {
        winner: game.winner,
        winnerName: game.winner === 'D' ? null : game.playerNames[game.winner]
      });
    }
  });

  // Handle disconnect
  socket.on('disconnect', () => {
    console.log('User disconnected:', socket.id);

    // Find games this player is in
    for (const [code, game] of games) {
      if (game.players.X === socket.id || game.players.O === socket.id) {
        const disconnectedPlayer = game.players.X === socket.id ? 'X' : 'O';
        const otherPlayer = disconnectedPlayer === 'X' ? game.players.O : game.players.X;

        // Set a timeout to allow reconnection (5 seconds)
        if (!game.disconnectTimeouts) {
          game.disconnectTimeouts = {};
        }

        // Clear any existing timeout for this player
        if (game.disconnectTimeouts[disconnectedPlayer]) {
          clearTimeout(game.disconnectTimeouts[disconnectedPlayer]);
        }

        game.disconnectTimeouts[disconnectedPlayer] = setTimeout(() => {
          // Check if player reconnected (socket id changed)
          const currentSocketId = game.players[disconnectedPlayer];
          if (currentSocketId === socket.id) {
            // Player didn't reconnect
            if (game.status === 'playing' && otherPlayer) {
              io.to(otherPlayer).emit('opponent-left');
              game.status = 'finished';
              game.winner = disconnectedPlayer === 'X' ? 'O' : 'X';
            } else if (game.status === 'waiting') {
              games.delete(code);
            }
            broadcastGamesList();
          }
        }, 5000);

        // For waiting games, delete immediately
        if (game.status === 'waiting') {
          clearTimeout(game.disconnectTimeouts[disconnectedPlayer]);
          games.delete(code);
          broadcastGamesList();
        }
      }
    }
  });
});

server.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
