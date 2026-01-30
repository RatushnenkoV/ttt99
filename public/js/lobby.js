const socket = io();

// DOM Elements
const playerNameInput = document.getElementById('playerName');
const isPrivateCheckbox = document.getElementById('isPrivate');
const createGameBtn = document.getElementById('createGameBtn');
const gameCreatedInfo = document.getElementById('gameCreatedInfo');
const gameCodeDisplay = document.getElementById('gameCodeDisplay');
const copyCodeBtn = document.getElementById('copyCodeBtn');
const searchCode = document.getElementById('searchCode');
const searchBtn = document.getElementById('searchBtn');
const searchResult = document.getElementById('searchResult');
const gamesList = document.getElementById('gamesList');
const joinModal = document.getElementById('joinModal');
const joinPlayerName = document.getElementById('joinPlayerName');
const confirmJoinBtn = document.getElementById('confirmJoinBtn');
const cancelJoinBtn = document.getElementById('cancelJoinBtn');
const joinError = document.getElementById('joinError');

let currentJoinCode = null;

// Create game
createGameBtn.addEventListener('click', () => {
  const playerName = playerNameInput.value.trim() || 'Player';
  const isPrivate = isPrivateCheckbox.checked;

  socket.emit('create-game', { isPrivate, playerName });
  createGameBtn.disabled = true;
});

// Copy code to clipboard
copyCodeBtn.addEventListener('click', () => {
  navigator.clipboard.writeText(gameCodeDisplay.textContent);
  copyCodeBtn.textContent = 'Copied!';
  setTimeout(() => {
    copyCodeBtn.textContent = 'Copy';
  }, 2000);
});

// Search game
searchBtn.addEventListener('click', () => {
  const code = searchCode.value.trim().toUpperCase();
  if (code.length >= 4) {
    socket.emit('search-game', code);
  }
});

searchCode.addEventListener('keyup', (e) => {
  if (e.key === 'Enter') {
    searchBtn.click();
  }
});

// Join modal handlers
function openJoinModal(code) {
  currentJoinCode = code;
  joinPlayerName.value = playerNameInput.value;
  joinError.classList.add('hidden');
  joinModal.classList.remove('hidden');
}

cancelJoinBtn.addEventListener('click', () => {
  joinModal.classList.add('hidden');
  currentJoinCode = null;
});

confirmJoinBtn.addEventListener('click', () => {
  const playerName = joinPlayerName.value.trim() || 'Player';

  socket.emit('join-game', {
    code: currentJoinCode,
    playerName
  });
});

// Close modal on backdrop click
joinModal.addEventListener('click', (e) => {
  if (e.target === joinModal) {
    joinModal.classList.add('hidden');
  }
});

// Socket events
socket.on('game-created', (data) => {
  gameCodeDisplay.textContent = data.code;
  gameCreatedInfo.classList.remove('hidden');

  // Store game info in session storage
  sessionStorage.setItem('gameCode', data.code);
  sessionStorage.setItem('player', data.player);
});

socket.on('games-list', (games) => {
  if (games.length === 0) {
    gamesList.innerHTML = '<p class="no-games">No open games available. Create one!</p>';
    return;
  }

  gamesList.innerHTML = games.map(game => `
    <div class="game-item" data-code="${game.code}">
      <div>
        <span class="game-code">${game.code}</span>
        <span class="game-status">${game.playerCount}/2 players</span>
      </div>
      <button class="btn btn-primary btn-small join-btn">Join</button>
    </div>
  `).join('');

  // Add click handlers to join buttons
  document.querySelectorAll('.join-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      const item = e.target.closest('.game-item');
      const code = item.dataset.code;
      openJoinModal(code);
    });
  });
});

socket.on('search-result', (data) => {
  if (!data.found) {
    searchResult.innerHTML = '<p style="color: #c44;">Game not found</p>';
    searchResult.classList.remove('hidden');
    return;
  }

  const game = data.game;
  searchResult.innerHTML = `
    <div class="game-item" data-code="${game.code}">
      <div>
        <span class="game-code">${game.code}</span>
        <span class="game-status">${game.playerCount}/2 players ${game.isPrivate ? '(Private)' : ''}</span>
      </div>
      <button class="btn btn-primary btn-small search-join-btn">Join</button>
    </div>
  `;
  searchResult.classList.remove('hidden');

  document.querySelector('.search-join-btn').addEventListener('click', () => {
    openJoinModal(game.code);
  });
});

socket.on('join-error', (data) => {
  joinError.textContent = data.message;
  joinError.classList.remove('hidden');
});

socket.on('game-joined', (data) => {
  sessionStorage.setItem('gameCode', data.code);
  sessionStorage.setItem('player', data.player);
  window.location.href = '/game.html';
});

socket.on('game-start', () => {
  window.location.href = '/game.html';
});

socket.on('game-expired', () => {
  alert('The game has expired due to inactivity.');
  gameCreatedInfo.classList.add('hidden');
  createGameBtn.disabled = false;
});
