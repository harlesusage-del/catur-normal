/* =============================================
   CUSTOM CHESS - script.js
   Modes: normal | gawaras | openworld | spektator
   - Board fills wrapper edge-to-edge
   - OW sidebar left panel
   - Check/Checkmate detection
   - Spektator hidden pieces
   ============================================= */

'use strict';

// =============================================
// CONSTANTS
// =============================================

const PIECE_SYMBOLS = {
  white: { K: '♔', Q: '♕', R: '♖', B: '♗', N: '♘', P: '♙' },
  black: { K: '♚', Q: '♛', R: '♜', B: '♝', N: '♞', P: '♟' }
};

// Cells visible in Open World viewport
const OW_ROWS = 10;
const OW_COLS = 12;

// =============================================
// GAME STATE
// =============================================

let gameState = {
  currentState:  [],
  initialState:  [],
  currentPlayer: 'white',
  gameMode:      null,   // 'normal'|'gawaras'|'openworld'|'spektator'
  boardSize:     8,
  selectedCell:  null,
  validMoves:    [],
  lastMove:      null,
  gameOver:      false,
  inCheck:       false,
  checkPos:      null,
  camera:        { row: 0, col: 0 },
  scrollInterval: null,
  boardRevealed: true,   // spektator mode
};

// =============================================
// PIECE HELPERS
// =============================================

function mkPiece(type, color) { return { type, color }; }
function cloneBoard(b) { return b.map(r => r.map(c => c ? { ...c } : null)); }

// =============================================
// BOARD SETUP
// =============================================

function buildInitialBoard(size) {
  const board = Array.from({ length: size }, () => Array(size).fill(null));
  const back  = ['R','N','B','Q','K','B','N','R'];

  if (size === 8) {
    for (let c = 0; c < 8; c++) {
      board[0][c] = mkPiece(back[c], 'black');
      board[1][c] = mkPiece('P', 'black');
      board[6][c] = mkPiece('P', 'white');
      board[7][c] = mkPiece(back[c], 'white');
    }
  } else {
    // Open World: 100×100, pieces near rows 10-11 (black) and 88-89 (white)
    const sc = Math.floor((size - 8) / 2);
    for (let c = 0; c < 8; c++) {
      board[10][sc + c] = mkPiece(back[c], 'black');
      board[11][sc + c] = mkPiece('P', 'black');
      board[88][sc + c] = mkPiece('P', 'white');
      board[89][sc + c] = mkPiece(back[c], 'white');
    }
  }
  return board;
}

// =============================================
// MOVE GENERATION
// =============================================

function inBounds(r, c, size) { return r >= 0 && r < size && c >= 0 && c < size; }

function getPseudoMoves(board, row, col, size) {
  const piece = board[row][col];
  if (!piece) return [];
  const moves = [];
  const { type, color } = piece;
  const opp = color === 'white' ? 'black' : 'white';

  const slide = (dr, dc) => {
    let r = row + dr, c = col + dc;
    while (inBounds(r, c, size)) {
      const t = board[r][c];
      if (t) { if (t.color === opp) moves.push({ row: r, col: c, isCapture: true }); break; }
      moves.push({ row: r, col: c, isCapture: false });
      r += dr; c += dc;
    }
  };

  switch (type) {
    case 'P': {
      const dir   = color === 'white' ? -1 : 1;
      const pawnStart = size === 8
        ? (color === 'white' ? 6 : 1)
        : (color === 'white' ? 88 : 11);
      const r1 = row + dir;
      if (inBounds(r1, col, size) && !board[r1][col]) {
        moves.push({ row: r1, col, isCapture: false });
        const r2 = row + 2 * dir;
        if (row === pawnStart && inBounds(r2, col, size) && !board[r2][col])
          moves.push({ row: r2, col, isCapture: false });
      }
      for (const dc of [-1, 1]) {
        const rr = row + dir, cc = col + dc;
        if (inBounds(rr, cc, size) && board[rr][cc] && board[rr][cc].color === opp)
          moves.push({ row: rr, col: cc, isCapture: true });
      }
      break;
    }
    case 'R': slide(-1,0); slide(1,0); slide(0,-1); slide(0,1); break;
    case 'B': slide(-1,-1); slide(-1,1); slide(1,-1); slide(1,1); break;
    case 'Q':
      slide(-1,0); slide(1,0); slide(0,-1); slide(0,1);
      slide(-1,-1); slide(-1,1); slide(1,-1); slide(1,1);
      break;
    case 'N': {
      for (const [dr,dc] of [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]]) {
        const r = row+dr, c = col+dc;
        if (!inBounds(r,c,size)) continue;
        const t = board[r][c];
        if (!t) moves.push({ row:r, col:c, isCapture:false });
        else if (t.color === opp) moves.push({ row:r, col:c, isCapture:true });
      }
      break;
    }
    case 'K':
      for (let dr=-1; dr<=1; dr++) for (let dc=-1; dc<=1; dc++) {
        if (!dr && !dc) continue;
        const r = row+dr, c = col+dc;
        if (!inBounds(r,c,size)) continue;
        const t = board[r][c];
        if (!t) moves.push({ row:r, col:c, isCapture:false });
        else if (t.color === opp) moves.push({ row:r, col:c, isCapture:true });
      }
      break;
  }
  return moves;
}

function isKingAttacked(board, color, size) {
  let kr = -1, kc = -1;
  outer: for (let r = 0; r < size; r++)
    for (let c = 0; c < size; c++) {
      const p = board[r][c];
      if (p && p.type === 'K' && p.color === color) { kr = r; kc = c; break outer; }
    }
  if (kr < 0) return false;

  const opp = color === 'white' ? 'black' : 'white';
  for (let r = 0; r < size; r++)
    for (let c = 0; c < size; c++) {
      const p = board[r][c];
      if (!p || p.color !== opp) continue;
      if (getPseudoMoves(board, r, c, size).some(m => m.row === kr && m.col === kc))
        return true;
    }
  return false;
}

function getValidMoves(board, row, col, size) {
  const piece = board[row][col];
  if (!piece) return [];
  const legal = [];
  for (const move of getPseudoMoves(board, row, col, size)) {
    const tb = cloneBoard(board);
    tb[move.row][move.col] = tb[row][col];
    tb[row][col] = null;
    if (!isKingAttacked(tb, piece.color, size)) legal.push(move);
  }
  return legal;
}

function hasLegalMoves(board, color, size) {
  for (let r = 0; r < size; r++)
    for (let c = 0; c < size; c++) {
      const p = board[r][c];
      if (!p || p.color !== color) continue;
      if (getValidMoves(board, r, c, size).length > 0) return true;
    }
  return false;
}

function evaluateState(board, color, size) {
  const attacked = isKingAttacked(board, color, size);
  const hasMove  = hasLegalMoves(board, color, size);
  if (attacked && !hasMove)  return 'checkmate';
  if (!attacked && !hasMove) return 'stalemate';
  if (attacked)              return 'check';
  return null;
}

function findKing(board, color, size) {
  for (let r = 0; r < size; r++)
    for (let c = 0; c < size; c++) {
      const p = board[r][c];
      if (p && p.type === 'K' && p.color === color) return { row: r, col: c };
    }
  return null;
}

// =============================================
// RESPAWN (Ga Waras)
// =============================================

function findRespawnPosition(piece) {
  const board = gameState.currentState;
  const size  = gameState.boardSize;
  const init  = gameState.initialState;
  const candidates = [];

  for (let r = 0; r < init.length; r++)
    for (let c = 0; c < init[r].length; c++) {
      const p = init[r][c];
      if (p && p.type === piece.type && p.color === piece.color)
        candidates.push({ row: r, col: c });
    }

  for (const pos of candidates)
    if (!board[pos.row][pos.col]) return pos;

  if (!candidates.length) return null;
  const origin = candidates[0];
  const visited = new Set();
  const queue   = [origin];
  while (queue.length) {
    const { row, col } = queue.shift();
    const key = `${row},${col}`;
    if (visited.has(key)) continue;
    visited.add(key);
    if (!board[row][col]) return { row, col };
    for (const [dr,dc] of [[-1,0],[1,0],[0,-1],[0,1]]) {
      const nr = row+dr, nc = col+dc;
      if (inBounds(nr, nc, size) && !visited.has(`${nr},${nc}`))
        queue.push({ row: nr, col: nc });
    }
  }
  return null;
}

// =============================================
// GAME INIT
// =============================================

function initGame(mode) {
  const size = mode === 'openworld' ? 100 : 8;
  const sc   = Math.floor((size - OW_COLS) / 2);

  gameState.gameMode      = mode;
  gameState.boardSize     = size;
  gameState.currentPlayer = 'white';
  gameState.selectedCell  = null;
  gameState.validMoves    = [];
  gameState.lastMove      = null;
  gameState.gameOver      = false;
  gameState.inCheck       = false;
  gameState.checkPos      = null;
  gameState.boardRevealed = true;
  gameState.camera        = {
    row: mode === 'openworld' ? 83 : 0,
    col: mode === 'openworld' ? Math.max(0, sc) : 0
  };

  const initial = buildInitialBoard(size);
  gameState.initialState = cloneBoard(initial);
  gameState.currentState = cloneBoard(initial);

  renderBoard();
  updateTurnIndicator();
  updateCheckAlert(null);
}

// =============================================
// RENDER — board fills wrapper exactly
// =============================================

function renderBoard() {
  const boardEl = document.getElementById('board');
  const {
    currentState, boardSize, gameMode, camera,
    selectedCell, validMoves, lastMove, checkPos,
    currentPlayer, boardRevealed
  } = gameState;

  // -- Viewport bounds --
  let startRow, startCol, visRows, visCols;
  if (gameMode === 'openworld') {
    visRows = OW_ROWS;
    visCols = OW_COLS;
    startRow = Math.max(0, Math.min(camera.row, boardSize - visRows));
    startCol = Math.max(0, Math.min(camera.col, boardSize - visCols));
    gameState.camera.row = startRow;
    gameState.camera.col = startCol;
  } else {
    startRow = 0; startCol = 0;
    visRows  = boardSize; visCols = boardSize;
  }

  // -- Cell size: fill wrapper perfectly --
  const wrapper = document.getElementById('board-wrapper');
  const wW = wrapper.clientWidth;
  const wH = wrapper.clientHeight;
  // Use floor to avoid sub-pixel overflow
  let cellSize = Math.floor(Math.min(wW / visCols, wH / visRows));
  if (cellSize < 1) cellSize = 1;

  // Board pixel dimensions
  const boardW = cellSize * visCols;
  const boardH = cellSize * visRows;

  boardEl.style.width  = boardW + 'px';
  boardEl.style.height = boardH + 'px';
  boardEl.style.gridTemplateColumns = `repeat(${visCols}, ${cellSize}px)`;
  boardEl.style.gridTemplateRows    = `repeat(${visRows}, ${cellSize}px)`;

  // Font size for pieces
  const fontSize = Math.max(10, Math.floor(cellSize * 0.7));

  // -- Lookup sets --
  const validSet   = new Set(validMoves.map(m => `${m.row},${m.col}`));
  const captureSet = new Set(validMoves.filter(m => m.isCapture).map(m => `${m.row},${m.col}`));

  const frag = document.createDocumentFragment();

  for (let r = startRow; r < startRow + visRows; r++) {
    for (let c = startCol; c < startCol + visCols; c++) {
      const cellEl  = document.createElement('div');
      const isLight = (r + c) % 2 === 0;
      const key     = `${r},${c}`;

      let cls = `cell ${isLight ? 'light' : 'dark'}`;
      if (selectedCell && selectedCell.row === r && selectedCell.col === c) cls += ' selected';
      if      (captureSet.has(key)) cls += ' valid-capture';
      else if (validSet.has(key))   cls += ' valid-move';
      if (lastMove) {
        const { from, to } = lastMove;
        if ((from.row===r && from.col===c) || (to.row===r && to.col===c)) cls += ' last-move';
      }
      if (checkPos && checkPos.row === r && checkPos.col === c) cls += ' in-check';

      cellEl.className   = cls;
      cellEl.dataset.row = r;
      cellEl.dataset.col = c;
      cellEl.style.width  = cellSize + 'px';
      cellEl.style.height = cellSize + 'px';
      cellEl.style.fontSize = fontSize + 'px';
      cellEl.addEventListener('click', onCellClick);

      const piece = currentState[r][c];
      if (piece) {
        const pieceEl = document.createElement('div');
        pieceEl.className  = `piece ${piece.color}`;
        pieceEl.textContent = PIECE_SYMBOLS[piece.color][piece.type];

        // Spektator: hide opponent and un-revealed pieces
        if (gameMode === 'spektator' && (!boardRevealed || piece.color !== currentPlayer)) {
          pieceEl.classList.add('hidden-piece');
        }

        cellEl.appendChild(pieceEl);
      }

      frag.appendChild(cellEl);
    }
  }

  boardEl.innerHTML = '';
  boardEl.appendChild(frag);

  if (gameMode === 'openworld') {
    const el = document.getElementById('cam-pos');
    if (el) el.textContent = `${startCol},${startRow}`;
  }
}

// =============================================
// INTERACTION
// =============================================

function onCellClick(e) {
  if (gameState.gameOver) return;
  if (gameState.gameMode === 'spektator' && !gameState.boardRevealed) return;

  const row = parseInt(e.currentTarget.dataset.row);
  const col = parseInt(e.currentTarget.dataset.col);
  const { currentState, currentPlayer, selectedCell, validMoves } = gameState;
  const clicked = currentState[row][col];

  if (selectedCell) {
    const target = validMoves.find(m => m.row === row && m.col === col);
    if (target)   { movePiece(selectedCell.row, selectedCell.col, row, col); return; }
    if (clicked && clicked.color === currentPlayer) { selectPiece(row, col); return; }
    deselectPiece();
    return;
  }

  if (clicked && clicked.color === currentPlayer) selectPiece(row, col);
}

function selectPiece(row, col) {
  gameState.selectedCell = { row, col };
  gameState.validMoves   = getValidMoves(gameState.currentState, row, col, gameState.boardSize);
  renderBoard();
}

function deselectPiece() {
  gameState.selectedCell = null;
  gameState.validMoves   = [];
  renderBoard();
}

// =============================================
// MOVE PIECE
// =============================================

function movePiece(fromRow, fromCol, toRow, toCol) {
  const board = gameState.currentState;
  const mode  = gameState.gameMode;
  const size  = gameState.boardSize;

  const moving   = board[fromRow][fromCol];
  const captured = board[toRow][toCol] ? { ...board[toRow][toCol] } : null;

  board[toRow][toCol]     = moving;
  board[fromRow][fromCol] = null;

  // Pawn promotion → Queen
  if (moving.type === 'P') {
    if (moving.color === 'white' && toRow === 0)        board[toRow][toCol] = mkPiece('Q','white');
    if (moving.color === 'black' && toRow === size - 1) board[toRow][toCol] = mkPiece('Q','black');
  }

  gameState.lastMove     = { from:{row:fromRow,col:fromCol}, to:{row:toRow,col:toCol} };
  gameState.selectedCell = null;
  gameState.validMoves   = [];

  // Respawn in Ga Waras
  if (captured && mode === 'gawaras')
    setTimeout(() => respawnPiece(captured), 360);

  // Evaluate state for OPPONENT (next player)
  const opp    = gameState.currentPlayer === 'white' ? 'black' : 'white';
  const status = evaluateState(board, opp, size);

  if (status === 'checkmate') {
    gameState.inCheck  = true;
    gameState.checkPos = findKing(board, opp, size);
    renderBoard();
    animatePieceMove(toRow, toCol);
    updateCheckAlert('checkmate');
    setTimeout(() => showGameOver(gameState.currentPlayer), 900);
    gameState.gameOver = true;
    return;
  }
  if (status === 'stalemate') {
    gameState.inCheck  = false;
    gameState.checkPos = null;
    renderBoard();
    animatePieceMove(toRow, toCol);
    updateCheckAlert('stalemate');
    setTimeout(() => showGameOver('draw'), 900);
    gameState.gameOver = true;
    return;
  }
  if (status === 'check') {
    gameState.inCheck  = true;
    gameState.checkPos = findKing(board, opp, size);
  } else {
    gameState.inCheck  = false;
    gameState.checkPos = null;
  }

  renderBoard();
  animatePieceMove(toRow, toCol);
  updateCheckAlert(status);
  switchTurn();
}

// =============================================
// SWITCH TURN + SPEKTATOR
// =============================================

function switchTurn() {
  gameState.currentPlayer = gameState.currentPlayer === 'white' ? 'black' : 'white';
  updateTurnIndicator();
  if (gameState.gameMode === 'spektator') {
    gameState.boardRevealed = false;
    showSpektatorPassScreen();
  }
}

function updateTurnIndicator() {
  const el = document.getElementById('turn-text');
  if (!el) return;
  if (gameState.currentPlayer === 'white') {
    el.textContent = 'GILIRAN PUTIH ♔';
    el.classList.remove('black-turn');
  } else {
    el.textContent = 'GILIRAN HITAM ♚';
    el.classList.add('black-turn');
  }
}

// =============================================
// CHECK ALERT
// =============================================

function updateCheckAlert(status) {
  const el     = document.getElementById('check-alert');
  const textEl = document.getElementById('check-alert-text');
  if (!el || !textEl) return;

  if (!status) { el.classList.add('hidden'); el.classList.remove('checkmate'); return; }
  el.classList.remove('hidden');

  // After movePiece: opponent is the one being checked/mated
  // currentPlayer hasn't switched yet at this point
  const oppName = gameState.currentPlayer === 'white' ? 'HITAM' : 'PUTIH';

  if (status === 'check') {
    el.classList.remove('checkmate');
    textEl.textContent = `⚠ SKAK! Raja ${oppName} terancam!`;
  } else if (status === 'checkmate') {
    el.classList.add('checkmate');
    textEl.textContent = `☠ SKAKMAT! Raja ${oppName} tidak bisa lari!`;
  } else if (status === 'stalemate') {
    el.classList.remove('checkmate');
    textEl.textContent = `🤝 STALEMATE! Permainan berakhir seri!`;
  }
}

// =============================================
// SPEKTATOR PASS SCREEN
// =============================================

function showSpektatorPassScreen() {
  const player = gameState.currentPlayer;
  const name   = player === 'white' ? 'PUTIH ♔' : 'HITAM ♚';

  const iconEl  = document.getElementById('reveal-icon');
  const titleEl = document.getElementById('reveal-title');
  const subEl   = document.getElementById('reveal-sub');

  if (iconEl)  iconEl.textContent  = player === 'white' ? '🙈' : '🙉';
  if (titleEl) {
    titleEl.textContent = `GILIRAN ${name}`;
    titleEl.style.color = player === 'white' ? 'var(--highlight)' : '#7ECBF0';
  }
  if (subEl) subEl.innerHTML = `Berikan HP ke <strong>Pemain ${name}</strong>`;

  showScreen('screen-reveal');
}

function revealBoard() {
  gameState.boardRevealed = true;
  showScreen('screen-game');
  renderBoard();
}

// =============================================
// ANIMATIONS
// =============================================

function animatePieceMove(row, col) {
  const cell  = getCellElement(row, col);
  if (!cell) return;
  const piece = cell.querySelector('.piece');
  if (!piece) return;
  piece.classList.add('anim-move');
  piece.addEventListener('animationend', () => piece.classList.remove('anim-move'), { once: true });
}

function animatePieceRespawn(row, col) {
  const cell  = getCellElement(row, col);
  if (!cell) return;
  const piece = cell.querySelector('.piece');
  if (!piece) return;
  piece.classList.add('anim-respawn');
  piece.addEventListener('animationend', () => piece.classList.remove('anim-respawn'), { once: true });
}

function getCellElement(row, col) {
  return document.querySelector(`.cell[data-row="${row}"][data-col="${col}"]`);
}

// =============================================
// RESPAWN
// =============================================

function respawnPiece(piece) {
  const pos = findRespawnPosition(piece);
  if (!pos) return;
  gameState.currentState[pos.row][pos.col] = piece;
  renderBoard();
  setTimeout(() => animatePieceRespawn(pos.row, pos.col), 30);
}

// =============================================
// OPEN WORLD CAMERA
// =============================================

function scrollCamera(dir) {
  const { boardSize } = gameState;
  switch (dir) {
    case 'up':    gameState.camera.row = Math.max(0, gameState.camera.row - 1); break;
    case 'down':  gameState.camera.row = Math.min(boardSize - OW_ROWS, gameState.camera.row + 1); break;
    case 'left':  gameState.camera.col = Math.max(0, gameState.camera.col - 1); break;
    case 'right': gameState.camera.col = Math.min(boardSize - OW_COLS, gameState.camera.col + 1); break;
  }
  renderBoard();
}

function startScroll(dir) {
  stopScroll();
  scrollCamera(dir);
  gameState.scrollInterval = setInterval(() => scrollCamera(dir), 110);
}

function stopScroll() {
  if (gameState.scrollInterval) { clearInterval(gameState.scrollInterval); gameState.scrollInterval = null; }
}

function centerCamera() {
  const { currentState, boardSize, currentPlayer } = gameState;
  for (let r = 0; r < boardSize; r++)
    for (let c = 0; c < boardSize; c++) {
      const p = currentState[r][c];
      if (p && p.type === 'K' && p.color === currentPlayer) {
        gameState.camera.row = Math.max(0, Math.min(r - Math.floor(OW_ROWS/2), boardSize - OW_ROWS));
        gameState.camera.col = Math.max(0, Math.min(c - Math.floor(OW_COLS/2), boardSize - OW_COLS));
        renderBoard();
        return;
      }
    }
}

// =============================================
// TOUCH SWIPE (Open World)
// =============================================

(function() {
  let tx0 = 0, ty0 = 0;
  document.addEventListener('touchstart', e => {
    if (gameState.gameMode !== 'openworld') return;
    tx0 = e.touches[0].clientX;
    ty0 = e.touches[0].clientY;
  }, { passive: true });

  document.addEventListener('touchmove', e => {
    if (gameState.gameMode !== 'openworld') return;
    const dx = e.touches[0].clientX - tx0;
    const dy = e.touches[0].clientY - ty0;
    if (Math.abs(dx) < 12 && Math.abs(dy) < 12) return;
    const s = 2;
    if (Math.abs(dx) >= Math.abs(dy)) {
      gameState.camera.col = dx < 0
        ? Math.min(gameState.boardSize - OW_COLS, gameState.camera.col + s)
        : Math.max(0, gameState.camera.col - s);
    } else {
      gameState.camera.row = dy < 0
        ? Math.min(gameState.boardSize - OW_ROWS, gameState.camera.row + s)
        : Math.max(0, gameState.camera.row - s);
    }
    tx0 = e.touches[0].clientX;
    ty0 = e.touches[0].clientY;
    renderBoard();
  }, { passive: true });
})();

// =============================================
// SCREEN MANAGEMENT
// =============================================

function showScreen(id) {
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  document.getElementById(id).classList.add('active');
}

function startGame(mode) {
  showScreen('screen-game');

  // Show OW sidebar only for openworld
  const sidebar = document.getElementById('ow-sidebar');
  sidebar.classList.toggle('hidden', mode !== 'openworld');

  const labels = { normal:'NORMAL', gawaras:'GA WARAS', openworld:'OPEN WORLD', spektator:'SPEKTATOR' };
  document.getElementById('mode-label').textContent = labels[mode] || mode;

  initGame(mode);
}

function backToMenu() {
  stopScroll();
  gameState.gameMode = null;
  showScreen('screen-menu');
}

function playAgain() { startGame(gameState.gameMode); }

function showGameOver(winner) {
  const iconEl  = document.getElementById('gameover-icon');
  const titleEl = document.getElementById('gameover-title');
  const subEl   = document.getElementById('gameover-sub');

  if (winner === 'draw') {
    iconEl.textContent  = '🤝';
    titleEl.textContent = 'SERI!';
    subEl.textContent   = 'Stalemate — permainan berakhir imbang.';
  } else if (winner === 'white') {
    iconEl.textContent  = '♔';
    titleEl.textContent = 'PUTIH MENANG!';
    subEl.textContent   = 'Pemain Putih menang dengan skakmat!';
  } else {
    iconEl.textContent  = '♚';
    titleEl.textContent = 'HITAM MENANG!';
    subEl.textContent   = 'Pemain Hitam menang dengan skakmat!';
  }

  setTimeout(() => showScreen('screen-gameover'), 300);
}

// =============================================
// RESIZE
// =============================================

window.addEventListener('resize', () => {
  if (gameState.gameMode) renderBoard();
});

// =============================================
// SERVICE WORKER REGISTER (PWA)
// =============================================

if ("serviceWorker" in navigator) {

  navigator.serviceWorker.register("sw.js")
    .then(() => console.log("Service Worker Registered"))
    .catch(err => console.log("Service Worker Failed:", err));

}
