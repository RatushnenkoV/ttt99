const socket = io();

// Get game info from session storage
const gameCode = sessionStorage.getItem('gameCode');
const myPlayer = sessionStorage.getItem('player');

if (!gameCode || !myPlayer) {
  window.location.href = '/';
}

// DOM Elements
const gameBoard = document.getElementById('gameBoard');
const turnIndicator = document.getElementById('turnIndicator');
const playerXName = document.getElementById('playerXName');
const playerOName = document.getElementById('playerOName');
const gameStatusBar = document.getElementById('gameStatusBar');
const gameStatusText = document.getElementById('gameStatusText');
const backToLobby = document.getElementById('backToLobby');
const waitingOverlay = document.getElementById('waitingOverlay');
const waitingCode = document.getElementById('waitingCode');
const cancelWaiting = document.getElementById('cancelWaiting');

// Game state
let currentGameState = null;
let isMyTurn = false;

// Initialize empty board
function initializeBoard() {
  gameBoard.innerHTML = '';

  for (let bigIndex = 0; bigIndex < 9; bigIndex++) {
    const bigCell = document.createElement('div');
    bigCell.className = 'big-cell';
    bigCell.dataset.bigIndex = bigIndex;

    for (let smallIndex = 0; smallIndex < 9; smallIndex++) {
      const smallCell = document.createElement('div');
      smallCell.className = 'small-cell';
      smallCell.dataset.bigIndex = bigIndex;
      smallCell.dataset.smallIndex = smallIndex;

      smallCell.addEventListener('click', () => handleCellClick(bigIndex, smallIndex));

      bigCell.appendChild(smallCell);
    }

    gameBoard.appendChild(bigCell);
  }
}

// Handle cell click
function handleCellClick(boardIndex, cellIndex) {
  if (!currentGameState || currentGameState.status !== 'playing') {
    return;
  }

  if (!isMyTurn) {
    return;
  }

  // Check if move is valid on client side
  if (currentGameState.bigBoard[boardIndex] !== null) {
    return;
  }

  if (currentGameState.activeBoard !== null && currentGameState.activeBoard !== boardIndex) {
    return;
  }

  if (currentGameState.board[boardIndex][cellIndex] !== null) {
    return;
  }

  // Send move to server
  socket.emit('make-move', {
    code: gameCode,
    boardIndex,
    cellIndex
  });
}

// Update board display
function updateBoard(state) {
  currentGameState = state;
  isMyTurn = state.currentPlayer === myPlayer;

  // Update player names
  playerXName.textContent = state.playerNames.X || 'Player X';
  playerOName.textContent = state.playerNames.O || 'Player O';

  // Update turn indicator
  if (state.status === 'waiting') {
    turnIndicator.textContent = 'Waiting for opponent...';
    turnIndicator.className = 'turn-indicator';
  } else if (state.status === 'playing') {
    if (isMyTurn) {
      turnIndicator.textContent = 'Your turn';
      turnIndicator.className = 'turn-indicator your-turn';
    } else {
      turnIndicator.textContent = 'Opponent\'s turn';
      turnIndicator.className = 'turn-indicator opponent-turn';
    }
  }

  // Update each big cell
  const bigCells = gameBoard.querySelectorAll('.big-cell');
  bigCells.forEach((bigCell, bigIndex) => {
    // Check if this big cell is won
    const bigCellWinner = state.bigBoard[bigIndex];
    const wasAlreadyWon = bigCell.classList.contains('won-x') ||
                          bigCell.classList.contains('won-o') ||
                          bigCell.classList.contains('draw');

    // Remove active class always
    bigCell.classList.remove('active');

    // Handle won cells
    if (bigCellWinner && !wasAlreadyWon) {
      // Check if this is a fresh win (last move was on this board)
      const isFreshWin = state.lastMove && state.lastMove.boardIndex === bigIndex;

      if (isFreshWin) {
        // Calculate fill position from last move
        const cellIndex = state.lastMove.cellIndex;
        const row = Math.floor(cellIndex / 3);
        const col = cellIndex % 3;
        const fillX = (col + 0.5) / 3 * 100;
        const fillY = (row + 0.5) / 3 * 100;
        bigCell.style.setProperty('--fill-x', `${fillX}%`);
        bigCell.style.setProperty('--fill-y', `${fillY}%`);
      } else {
        // For pre-existing wins (on page load), skip animation
        bigCell.classList.add('no-animation');
      }

      if (bigCellWinner === 'X') {
        bigCell.classList.add('won-x');
      } else if (bigCellWinner === 'O') {
        bigCell.classList.add('won-o');
      } else if (bigCellWinner === 'D') {
        bigCell.classList.add('draw');
      }

      // Add overlay
      const overlay = document.createElement('div');
      overlay.className = 'big-cell-overlay ' + (bigCellWinner === 'D' ? 'draw' : bigCellWinner.toLowerCase());
      overlay.textContent = bigCellWinner === 'D' ? '=' : bigCellWinner;
      bigCell.appendChild(overlay);
    }

    // Highlight active board
    if (state.status === 'playing' && bigCellWinner === null) {
      if (state.activeBoard === null || state.activeBoard === bigIndex) {
        if (isMyTurn) {
          bigCell.classList.add('active');
        }
      }
    }

    // Update small cells
    const smallCells = bigCell.querySelectorAll('.small-cell');
    smallCells.forEach((smallCell, smallIndex) => {
      // Remove previous classes
      smallCell.classList.remove('x', 'o', 'filled', 'disabled');

      const cellValue = state.board[bigIndex][smallIndex];

      if (cellValue === 'X') {
        smallCell.textContent = 'X';
        smallCell.classList.add('x', 'filled');
      } else if (cellValue === 'O') {
        smallCell.textContent = 'O';
        smallCell.classList.add('o', 'filled');
      } else {
        smallCell.textContent = '';
      }

      // Disable cells that can't be clicked
      if (bigCellWinner !== null || !isMyTurn || state.status !== 'playing') {
        smallCell.classList.add('disabled');
      } else if (state.activeBoard !== null && state.activeBoard !== bigIndex) {
        smallCell.classList.add('disabled');
      }
    });
  });
}

// Show game over
function showGameOver(winner, winnerName) {
  gameStatusBar.classList.remove('hidden', 'winner-x', 'winner-o', 'draw');

  if (winner === 'D') {
    gameStatusText.textContent = 'It\'s a draw!';
    gameStatusBar.classList.add('draw');
  } else if (winner === myPlayer) {
    gameStatusText.textContent = 'You won!';
    gameStatusBar.classList.add('winner-' + winner.toLowerCase());
  } else {
    gameStatusText.textContent = `${winnerName} won!`;
    gameStatusBar.classList.add('winner-' + winner.toLowerCase());
  }

  turnIndicator.textContent = 'Game Over';
  turnIndicator.className = 'turn-indicator';

  backToLobby.classList.remove('hidden');
}

// Back to lobby
backToLobby.addEventListener('click', () => {
  sessionStorage.removeItem('gameCode');
  sessionStorage.removeItem('player');
  window.location.href = '/';
});

// Cancel waiting
cancelWaiting.addEventListener('click', () => {
  sessionStorage.removeItem('gameCode');
  sessionStorage.removeItem('player');
  window.location.href = '/';
});

// Socket events
socket.on('connect', () => {
  // Rejoin game room
  socket.emit('rejoin-game', {
    code: gameCode,
    player: myPlayer
  });
});

socket.on('game-state', (state) => {
  initializeBoard();
  updateBoard(state);

  // Show waiting overlay if game hasn't started yet
  if (state.status === 'waiting') {
    waitingOverlay.classList.remove('hidden');
    turnIndicator.textContent = 'Waiting...';
    turnIndicator.className = 'turn-indicator';
  } else {
    waitingOverlay.classList.add('hidden');
  }
});

socket.on('game-start', (state) => {
  waitingOverlay.classList.add('hidden');
  initializeBoard();
  updateBoard(state);
});

socket.on('game-update', (state) => {
  updateBoard(state);
});

socket.on('game-over', (data) => {
  showGameOver(data.winner, data.winnerName);
});

socket.on('opponent-left', () => {
  gameStatusBar.classList.remove('hidden');
  gameStatusText.textContent = 'Opponent left the game. You win!';
  turnIndicator.textContent = 'Game Over';
  turnIndicator.className = 'turn-indicator';
  backToLobby.classList.remove('hidden');
});

socket.on('game-expired', () => {
  alert('The game has expired due to inactivity.');
  window.location.href = '/';
});

socket.on('join-error', (data) => {
  // If we can't rejoin, go back to lobby
  if (data.message === 'Game not found' || data.message === 'Game already started or finished') {
    sessionStorage.removeItem('gameCode');
    sessionStorage.removeItem('player');
    window.location.href = '/';
  }
});

socket.on('rejoin-error', (data) => {
  // If game not found, go back to lobby
  sessionStorage.removeItem('gameCode');
  sessionStorage.removeItem('player');
  window.location.href = '/';
});

// Initialize
initializeBoard();
waitingCode.textContent = gameCode;

// If we're X (creator), show waiting overlay
if (myPlayer === 'X') {
  waitingOverlay.classList.remove('hidden');
}
