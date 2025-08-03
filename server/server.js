import express from 'express';
import http from 'http';
import { WebSocketServer } from 'ws';  

const app = express();
const port = process.env.PORT || 3000;
const server = http.createServer(app);
const socketServer = new WebSocketServer({server});

const games = {};
const clients = {};
const CROSS = 'x';
const CIRCLE = 'o';
const WIN_STATES = [
	[0, 1, 2], [3, 4, 5], [6, 7, 8],
	[0, 3, 6], [1, 4, 7], [2, 5, 8],
	[0, 4, 8], [2, 4, 6]
];
let activeClients = []
let activeGames = []


server.listen(port, () => { console.log(`server listening on port ${port}`);});

socketServer.on('connection', (connection) => {
  const clientId = generateId(activeClients);  
	clients[clientId] = {
    'clientId': clientId, 
    'connection': connection 
  };
	
	connection.send(JSON.stringify({ 'method': 'newClient', 'clientId': clientId }));
	sendAvailableGames();

	connection.on('message', (message) => messageHandler(message));

	connection.on('error', (err) => console.error('WebSocket error:', err));
  
	connection.on('close', () => handleDisconnection(clientId));
  
});

function generateId(array) {
  let ID = null;
  do{
    ID = Math.floor(Math.random()*1000)+Math.floor(Math.random()*100)+Math.floor(Math.random()*10);    
  }
  while(array.includes(ID));
  array.push(ID);
  return ID;
}

function handleDisconnection(clientId) {
  for (const gameId in games) {
    let totalPlayers = games[gameId].players.length;
    let playerIndex = games[gameId].players.findIndex(player => player.clientId == clientId)
    if (playerIndex != -1) {
		if(totalPlayers > 1 && games[gameId].status == 'active'){
			// if 2 players playing and opp. leaves in middle, other player win
			clients[games[gameId].players[1-playerIndex].clientId].connection.send(JSON.stringify({'method':'surrender'}));
		}
        delete games[gameId];
        activeGames = activeGames.filter(ID => ID != gameId);
        sendAvailableGames();
        break;
    }
  }
  delete clients[clientId];
  activeClients = activeClients.filter(ID=>ID!=clientId);
}

function messageHandler(message) {
  
  const msg = JSON.parse(message);
  let player = {};
  
  switch (msg.method) {
    case 'createGame':
      player = {
        'clientId': msg.clientId,
        'symbol': CROSS,
        'isTurn': true,
      };
      const gameId = generateId(activeGames);
      const board = ['', '', '', '', '', '', '', '', ''];
      games[gameId] = {
        'gameId': gameId,
        'players': [player],
        'board': board,
		'status': 'active',
      };
      const createPayLoad = { 'method': 'create', 'game': games[gameId] };
      clients[msg.clientId].connection.send(JSON.stringify(createPayLoad));
      sendAvailableGames();
      break;

    case 'join':
      player = {
        'clientId': msg.clientId,
        'symbol': CIRCLE,
        'isTurn': false,
      };
      if(games[msg.gameId].players.length < 2){
        games[msg.gameId].players.push(player);
        clients[msg.clientId].connection.send(JSON.stringify({
          'method': 'join',
          'game': games[msg.gameId]
        }));
        makeMove(games[msg.gameId]);
        sendAvailableGames();
      }
      else{
        // console.log(clients[msg.clientId].connection);
        clients[msg.clientId].connection.send(JSON.stringify({'method': 'taken'}));
      }
      // console.log(games);
      break;

    case 'makeMove':
      games[msg.game.gameId].board = msg.game.board;
      let currPlayer;
      let playerSymbol;
      msg.game.players.forEach((player) => {
        if (player.isTurn) {
          currPlayer = player.clientId;
          playerSymbol = player.symbol;
        }
      });

      if (checkWinCondition(playerSymbol, msg.game.gameId)) {
        declareWinner(playerSymbol, msg.game.gameId);
      } else if (checkDrawCondition(msg.game.gameId)) {
        declareDraw(msg.game.gameId);
      } else {
        switchTurns(msg.game.gameId);
        makeMove(games[msg.game.gameId]);
      }
      break;
  }
}

function checkWinCondition(symbol, gameId) {
  return WIN_STATES.some((row) => row.every((cell) => games[gameId].board[cell] === symbol));
}

function checkDrawCondition(gameId) {
  return games[gameId].board.every(cell => cell === CROSS || cell === CIRCLE);
}

function declareWinner(symbol, gameId) {
  const winPayLoad = { 'method': 'gameEnds', 'winner': symbol };
  games[gameId].players.forEach(player => {
    if (clients[player.clientId]) {
		  games[gameId].status = 'end';
      clients[player.clientId].connection.send(JSON.stringify(winPayLoad));
    }
  });
}

function declareDraw(gameId) {
  const drawPayLoad = { 'method': 'draw' };
  games[gameId].players.forEach(player => {
    if (clients[player.clientId]) {
		  games[gameId].status = 'end';
      clients[player.clientId].connection.send(JSON.stringify(drawPayLoad));
    }
  });
}

function switchTurns(gameId) {
  games[gameId].players.forEach(player => player.isTurn = !player.isTurn);
}

function makeMove(game) {
  const payLoad = { 'method': 'updateBoard', 'game': game };
  game.players.forEach((player) => {
    if (clients[player.clientId]) {
      clients[player.clientId].connection.send(JSON.stringify(payLoad));
    }
  });
}

function sendAvailableGames() {
  const allGames = [];
  for (const k of Object.keys(games)) {
    if (games[k].players.length < 2) {
      allGames.push(games[k].gameId);
    }
  }
  const payLoad = { 'method': 'gamesAvail', 'games': allGames };
  for (const c of Object.keys(clients)) {
    clients[c].connection.send(JSON.stringify(payLoad));
  }
}
