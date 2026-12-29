"use strict";

const crypto = require("node:crypto");
const { initializeApp } = require("firebase-admin/app");
const { getDatabase } = require("firebase-admin/database");
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { setGlobalOptions } = require("firebase-functions/v2");

initializeApp();
setGlobalOptions({ region: "europe-west1", maxInstances: 10 });
const db = getDatabase();

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const PHASES = [
  [{ kind: "set", count: 3 }, { kind: "set", count: 3 }],
  [{ kind: "set", count: 3 }, { kind: "run", count: 4 }],
  [{ kind: "set", count: 4 }, { kind: "run", count: 4 }],
  [{ kind: "run", count: 7 }],
  [{ kind: "run", count: 8 }],
  [{ kind: "run", count: 9 }],
  [{ kind: "set", count: 4 }, { kind: "set", count: 4 }],
  [{ kind: "color", count: 7 }],
  [{ kind: "set", count: 5 }, { kind: "set", count: 2 }],
  [{ kind: "set", count: 5 }, { kind: "set", count: 3 }]
];

function fail(code, message) { throw new HttpsError(code, message); }
function uidOf(request) {
  if (!request.auth || !request.auth.uid) fail("unauthenticated", "Bitte zuerst anmelden.");
  return request.auth.uid;
}
function cleanName(value) {
  const name = String(value || "").trim().replace(/\s+/g, " ").slice(0, 24);
  if (!name) fail("invalid-argument", "Bitte gib einen Spielernamen ein.");
  return name;
}
function cleanCode(value) {
  const code = String(value || "").trim().toUpperCase();
  if (!/^[A-HJ-NP-Z2-9]{6}$/.test(code)) fail("invalid-argument", "Der Raumcode muss aus sechs Zeichen bestehen.");
  return code;
}
function clone(value) { return JSON.parse(JSON.stringify(value)); }
function shuffle(items) {
  for (let i = items.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}
function makeDeck() {
  const deck = [];
  const colors = ["blue", "green", "red", "yellow"];
  for (const color of colors) {
    for (let value = 1; value <= 12; value++) {
      for (let copy = 0; copy < 2; copy++) {
        deck.push({ id: color + "-" + value + "-" + copy, type: "number", color, value });
      }
    }
  }
  for (let i = 0; i < 8; i++) deck.push({ id: "wild-" + i, type: "wild" });
  for (let i = 0; i < 4; i++) deck.push({ id: "skip-" + i, type: "skip" });
  return shuffle(deck);
}
function dealRound(secret, order, startUid) {
  const deck = makeDeck();
  const hands = {};
  for (const uid of order) hands[uid] = [];
  for (let n = 0; n < 10; n++) {
    for (const uid of order) hands[uid].push(deck.pop());
  }
  const firstDiscard = deck.pop();
  secret.deck = deck;
  secret.hands = hands;
  secret.discardPile = [firstDiscard];
  secret.table = {};
  secret.drawnThisTurn = false;
  secret.skipQueue = [];
  secret.currentTurn = startUid;
  for (const uid of order) secret.playerState[uid].phaseLaid = false;
}
function scoreHand(hand) {
  return hand.reduce((sum, card) => {
    if (card.type === "wild") return sum + 25;
    if (card.type === "skip") return sum + 15;
    return sum + (card.value <= 9 ? 5 : 10);
  }, 0);
}
function topDiscard(secret) {
  const pile = secret.discardPile || [];
  return pile.length ? pile[pile.length - 1] : null;
}
function makePublicPlayers(publicPlayers, playerState, hands) {
  const result = {};
  for (const [uid, player] of Object.entries(publicPlayers || {})) {
    const progress = playerState[uid] || { phase: 1, score: 0, phaseLaid: false };
    result[uid] = {
      name: player.name,
      phase: progress.phase,
      score: progress.score,
      handCount: (hands[uid] || []).length,
      phaseLaid: !!progress.phaseLaid
    };
  }
  return result;
}
async function publishState(code, secret, extra = {}) {
  const publicRef = db.ref("rooms/" + code + "/public");
  const snap = await publicRef.get();
  const publicData = snap.val();
  if (!publicData) fail("not-found", "Der Spielraum existiert nicht mehr.");
  const players = makePublicPlayers(publicData.players, secret.playerState, secret.hands);
  await publicRef.update({
    status: secret.status,
    currentTurn: secret.currentTurn || null,
    round: secret.round || 0,
    deckCount: (secret.deck || []).length,
    discardTop: topDiscard(secret),
    drawnThisTurn: !!secret.drawnThisTurn,
    table: secret.table || {},
    players,
    winnerIds: secret.winnerIds || [],
    updatedAt: Date.now(),
    ...extra
  });
  const writes = {};
  for (const uid of Object.keys(publicData.players || {})) {
    writes["rooms/" + code + "/hands/" + uid] = secret.hands[uid] || [];
  }
  await db.ref().update(writes);
}
async function requireMember(code, uid) {
  const snap = await db.ref("rooms/" + code + "/public").get();
  const room = snap.val();
  if (!room) fail("not-found", "Spielraum nicht gefunden. Prüfe den Einladungscode.");
  if (!room.players || !room.players[uid]) fail("permission-denied", "Du bist nicht Mitglied dieses Spielraums.");
  return room;
}
async function mutateSecret(code, mutator) {
  const ref = db.ref("roomSecrets/" + code);
  const result = await ref.transaction(current => {
    if (!current) return;
    const next = clone(current);
    mutator(next);
    return next;
  }, undefined, false);
  if (!result.committed || !result.snapshot.exists()) fail("not-found", "Der Spielraum ist nicht verfügbar.");
  return result.snapshot.val();
}
function ensureActiveTurn(secret, uid) {
  if (secret.status !== "active") fail("failed-precondition", "Die Partie läuft gerade nicht.");
  if (secret.currentTurn !== uid) fail("failed-precondition", "Du bist gerade nicht an der Reihe.");
}
function handCard(secret, uid, cardId) {
  const hand = secret.hands[uid] || [];
  const index = hand.findIndex(card => card.id === String(cardId));
  if (index < 0) fail("invalid-argument", "Diese Karte befindet sich nicht auf deiner Hand.");
  return { hand, index, card: hand[index] };
}
function isValidSet(cards, expectedCount) {
  if (cards.length !== expectedCount || cards.some(card => card.type === "skip")) return false;
  const natural = cards.filter(card => card.type === "number");
  return natural.length > 0 && natural.every(card => card.value === natural[0].value);
}
function isValidRun(cards, expectedCount) {
  if (cards.length !== expectedCount || cards.some(card => card.type === "skip")) return false;
  const natural = cards.filter(card => card.type === "number");
  if (!natural.length) return false;
  const values = natural.map(card => card.value);
  if (new Set(values).size !== values.length) return false;
  for (let start = 1; start <= 13 - expectedCount; start++) {
    if (values.every(value => value >= start && value < start + expectedCount)) return true;
  }
  return false;
}
function isValidColor(cards, expectedCount) {
  if (cards.length !== expectedCount || cards.some(card => card.type === "skip")) return false;
  const natural = cards.filter(card => card.type === "number");
  return natural.length > 0 && natural.every(card => card.color === natural[0].color);
}
function validPhaseGroups(phase, groups) {
  const specs = PHASES[phase - 1];
  if (!specs || !Array.isArray(groups) || groups.length !== specs.length) return false;
  return specs.every((spec, index) => {
    const cards = groups[index];
    if (!Array.isArray(cards)) return false;
    if (spec.kind === "set") return isValidSet(cards, spec.count);
    if (spec.kind === "run") return isValidRun(cards, spec.count);
    return isValidColor(cards, spec.count);
  });
}
function canAddToGroup(group, card) {
  if (card.type === "skip") return false;
  const cards = [...group.cards, card];
  if (group.kind === "set") {
    const natural = cards.filter(item => item.type === "number");
    return natural.length === 0 || natural.every(item => item.value === natural[0].value);
  }
  if (group.kind === "color") {
    const natural = cards.filter(item => item.type === "number");
    return natural.length === 0 || natural.every(item => item.color === natural[0].color);
  }
  const natural = cards.filter(item => item.type === "number");
  if (new Set(natural.map(item => item.value)).size !== natural.length) return false;
  const length = cards.length;
  for (let start = 1; start <= 13 - length; start++) {
    if (natural.every(item => item.value >= start && item.value < start + length)) return true;
  }
  return false;
}
function nextPlayer(secret, fromUid) {
  const order = secret.order || [];
  let index = order.indexOf(fromUid);
  for (let attempt = 0; attempt < order.length; attempt++) {
    index = (index + 1) % order.length;
    const candidate = order[index];
    const skipIndex = (secret.skipQueue || []).indexOf(candidate);
    if (skipIndex >= 0) {
      secret.skipQueue.splice(skipIndex, 1);
      continue;
    }
    return candidate;
  }
  return fromUid;
}
function settleRound(secret, finisherUid) {
  for (const uid of secret.order) {
    const progress = secret.playerState[uid];
    progress.score += scoreHand(secret.hands[uid] || []);
    if (progress.phaseLaid) progress.phase += 1;
    progress.phaseLaid = false;
  }
  const finishers = secret.order.filter(uid => secret.playerState[uid].phase > 10);
  if (finishers.length) {
    const lowest = Math.min(...finishers.map(uid => secret.playerState[uid].score));
    secret.winnerIds = finishers.filter(uid => secret.playerState[uid].score === lowest);
    secret.status = "finished";
    secret.currentTurn = null;
    return;
  }
  secret.round += 1;
  dealRound(secret, secret.order, nextPlayer(secret, finisherUid));
}
function validateCardIdList(value, maxLength) {
  if (!Array.isArray(value) || !value.length || value.length > maxLength) fail("invalid-argument", "Bitte wähle gültige Karten aus.");
  const ids = value.map(String);
  if (new Set(ids).size !== ids.length) fail("invalid-argument", "Eine Karte kann nicht mehrfach ausgewählt werden.");
  return ids;
}

exports.createRoom = onCall(async request => {
  const uid = uidOf(request);
  const name = cleanName(request.data && request.data.playerName);
  let code;
  for (let attempt = 0; attempt < 8; attempt++) {
    code = Array.from({ length: 6 }, () => CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)]).join("");
    const exists = await db.ref("rooms/" + code).get();
    if (!exists.exists()) break;
    code = null;
  }
  if (!code) fail("resource-exhausted", "Es konnte kein freier Spielcode erzeugt werden. Bitte erneut versuchen.");
  const now = Date.now();
  const publicRoom = {
    status: "lobby",
    hostUid: uid,
    createdAt: now,
    updatedAt: now,
    round: 0,
    currentTurn: null,
    deckCount: 0,
    discardTop: null,
    table: {},
    winnerIds: [],
    players: { [uid]: { name, phase: 1, score: 0, handCount: 0, phaseLaid: false } }
  };
  const secret = {
    status: "lobby",
    round: 0,
    order: [uid],
    currentTurn: null,
    deck: [],
    hands: { [uid]: [] },
    discardPile: [],
    table: {},
    playerState: { [uid]: { phase: 1, score: 0, phaseLaid: false } },
    drawnThisTurn: false,
    skipQueue: [],
    winnerIds: []
  };
  await db.ref().update({
    ["rooms/" + code + "/public"]: publicRoom,
    ["roomSecrets/" + code]: secret
  });
  return { code, status: "lobby" };
});

exports.joinRoom = onCall(async request => {
  const uid = uidOf(request);
  const code = cleanCode(request.data && request.data.code);
  const name = cleanName(request.data && request.data.playerName);
  const publicRef = db.ref("rooms/" + code + "/public");
  const roomSnap = await publicRef.get();
  const room = roomSnap.val();
  if (!room) fail("not-found", "Spielraum nicht gefunden.");
  if (room.players && room.players[uid]) return { code, status: room.status };
  if (room.status !== "lobby") fail("failed-precondition", "Diese Partie hat bereits begonnen.");
  if (Object.keys(room.players || {}).length >= 6) fail("resource-exhausted", "Der Spielraum ist voll (maximal 6 Spieler).");
  const playersResult = await publicRef.child("players").transaction(players => {
    players = players || {};
    if (players[uid]) return players;
    if (Object.keys(players).length >= 6) return;
    players[uid] = { name, phase: 1, score: 0, handCount: 0, phaseLaid: false };
    return players;
  }, undefined, false);
  if (!playersResult.committed) fail("resource-exhausted", "Der Spielraum ist inzwischen voll.");
  const secretRef = db.ref("roomSecrets/" + code);
  const secretResult = await secretRef.transaction(secret => {
    if (!secret || secret.status !== "lobby") return;
    if (!secret.order.includes(uid)) {
      secret.order.push(uid);
      secret.hands[uid] = [];
      secret.playerState[uid] = { phase: 1, score: 0, phaseLaid: false };
    }
    return secret;
  }, undefined, false);
  if (!secretResult.committed) {
    await publicRef.child("players/" + uid).remove();
    fail("failed-precondition", "Die Partie wurde gerade gestartet. Bitte neuen Raum öffnen.");
  }
  await publicRef.update({ updatedAt: Date.now() });
  return { code, status: "lobby" };
});

exports.startGame = onCall(async request => {
  const uid = uidOf(request);
  const code = cleanCode(request.data && request.data.code);
  const room = await requireMember(code, uid);
  if (room.hostUid !== uid) fail("permission-denied", "Nur der Ersteller kann die Partie starten.");
  if (room.status !== "lobby") fail("failed-precondition", "Die Partie wurde bereits gestartet.");
  const order = Object.keys(room.players || {});
  if (order.length < 2) fail("failed-precondition", "Es müssen mindestens zwei Spieler im Raum sein.");
  const secret = {
    status: "active",
    round: 1,
    order,
    currentTurn: uid,
    deck: [],
    hands: {},
    discardPile: [],
    table: {},
    playerState: {},
    drawnThisTurn: false,
    skipQueue: [],
    winnerIds: []
  };
  for (const playerUid of order) secret.playerState[playerUid] = { phase: 1, score: 0, phaseLaid: false };
  dealRound(secret, order, uid);
  await db.ref("roomSecrets/" + code).set(secret);
  await publishState(code, secret);
  return { status: "active", round: 1, currentTurn: uid };
});

exports.drawCard = onCall(async request => {
  const uid = uidOf(request);
  const code = cleanCode(request.data && request.data.code);
  await requireMember(code, uid);
  const source = request.data && request.data.source === "discard" ? "discard" : "deck";
  const secret = await mutateSecret(code, next => {
    ensureActiveTurn(next, uid);
    if (next.drawnThisTurn) fail("failed-precondition", "Du hast in diesem Zug bereits eine Karte gezogen.");
    if (source === "discard") {
      if (!next.discardPile.length) fail("failed-precondition", "Der Ablagestapel ist leer.");
      next.hands[uid].push(next.discardPile.pop());
    } else {
      if (!next.deck.length) {
        if (next.discardPile.length <= 1) fail("failed-precondition", "Es sind keine Karten mehr zum Ziehen vorhanden.");
        const top = next.discardPile.pop();
        next.deck = shuffle(next.discardPile.splice(0));
        next.discardPile = [top];
      }
      next.hands[uid].push(next.deck.pop());
    }
    next.drawnThisTurn = true;
  });
  await publishState(code, secret);
  return { handCount: secret.hands[uid].length, deckCount: secret.deck.length, discardTop: topDiscard(secret) };
});

exports.layPhase = onCall(async request => {
  const uid = uidOf(request);
  const code = cleanCode(request.data && request.data.code);
  await requireMember(code, uid);
  const groupsInput = request.data && request.data.groups;
  const secret = await mutateSecret(code, next => {
    ensureActiveTurn(next, uid);
    if (!next.drawnThisTurn) fail("failed-precondition", "Ziehe zuerst eine Karte.");
    if (next.playerState[uid].phaseLaid) fail("failed-precondition", "Du hast deine Phase in dieser Runde bereits ausgelegt.");
    const specs = PHASES[next.playerState[uid].phase - 1];
    if (!specs) fail("failed-precondition", "Du hast bereits alle Phasen abgeschlossen.");
    if (!Array.isArray(groupsInput) || groupsInput.length !== specs.length) fail("invalid-argument", "Die ausgewählte Kartenkombination passt nicht zu deiner Phase.");
    const used = groupsInput.flatMap(group => validateCardIdList(group, 12));
    if (new Set(used).size !== used.length) fail("invalid-argument", "Eine Karte kann nur einmal verwendet werden.");
    const hand = next.hands[uid] || [];
    const selected = used.map(id => {
      const card = hand.find(item => item.id === id);
      if (!card) fail("invalid-argument", "Eine ausgewählte Karte ist nicht auf deiner Hand.");
      return card;
    });
    let cursor = 0;
    const groupedCards = groupsInput.map(group => {
      const cards = group.map(id => hand.find(item => item.id === String(id)));
      cursor += group.length;
      return cards;
    });
    if (!validPhaseGroups(next.playerState[uid].phase, groupedCards)) fail("failed-precondition", "Diese Karten erfüllen deine aktuelle Phase noch nicht.");
    next.hands[uid] = hand.filter(card => !used.includes(card.id));
    next.table[uid] = groupedCards.map((cards, index) => ({ kind: specs[index].kind, cards }));
    next.playerState[uid].phaseLaid = true;
  });
  await publishState(code, secret);
  return { phaseLaid: true, handCount: secret.hands[uid].length };
});

exports.hitCard = onCall(async request => {
  const uid = uidOf(request);
  const code = cleanCode(request.data && request.data.code);
  await requireMember(code, uid);
  const cardId = String(request.data && request.data.cardId || "");
  const targetUid = String(request.data && request.data.targetUid || "");
  const groupIndex = Number(request.data && request.data.groupIndex);
  const secret = await mutateSecret(code, next => {
    ensureActiveTurn(next, uid);
    if (!next.drawnThisTurn) fail("failed-precondition", "Ziehe zuerst eine Karte.");
    if (!next.playerState[uid].phaseLaid) fail("failed-precondition", "Lege zuerst deine eigene Phase aus.");
    if (!Number.isInteger(groupIndex) || !next.table[targetUid] || !next.table[targetUid][groupIndex]) fail("invalid-argument", "Diese Ablagegruppe gibt es nicht.");
    const { hand, index, card } = handCard(next, uid, cardId);
    const group = next.table[targetUid][groupIndex];
    if (!canAddToGroup(group, card)) fail("failed-precondition", "Diese Karte passt nicht an die ausgewählte Ablagegruppe.");
    next.hands[uid] = hand.filter((_, i) => i !== index);
    next.table[targetUid][groupIndex].cards.push(card);
    if (next.hands[uid].length === 0) settleRound(next, uid);
  });
  await publishState(code, secret);
  return { handCount: secret.hands[uid].length, status: secret.status, round: secret.round };
});

exports.discardCard = onCall(async request => {
  const uid = uidOf(request);
  const code = cleanCode(request.data && request.data.code);
  const room = await requireMember(code, uid);
  const cardId = String(request.data && request.data.cardId || "");
  const targetUid = String(request.data && request.data.skipTargetUid || "");
  const secret = await mutateSecret(code, next => {
    ensureActiveTurn(next, uid);
    if (!next.drawnThisTurn) fail("failed-precondition", "Ziehe zuerst eine Karte.");
    const { hand, index, card } = handCard(next, uid, cardId);
    if (card.type === "skip") {
      if (!targetUid || targetUid === uid || !room.players[targetUid]) fail("invalid-argument", "Wähle eine andere Person, die aussetzen soll.");
      next.skipQueue = next.skipQueue || [];
      next.skipQueue.push(targetUid);
    }
    next.hands[uid] = hand.filter((_, i) => i !== index);
    next.discardPile.push(card);
    next.drawnThisTurn = false;
    if (next.hands[uid].length === 0) {
      settleRound(next, uid);
    } else {
      next.currentTurn = nextPlayer(next, uid);
    }
  });
  await publishState(code, secret);
  return { status: secret.status, round: secret.round, currentTurn: secret.currentTurn, winnerIds: secret.winnerIds || [] };
});

exports.leaveRoom = onCall(async request => {
  const uid = uidOf(request);
  const code = cleanCode(request.data && request.data.code);
  const room = await requireMember(code, uid);
  if (room.status !== "lobby") fail("failed-precondition", "Eine laufende Partie kann nicht verlassen werden. Du kannst die App schließen und später wieder beitreten.");
  if (room.hostUid === uid) fail("failed-precondition", "Der Ersteller kann den Raum nicht verlassen; bitte den Raum neu erstellen.");
  const secretRef = db.ref("roomSecrets/" + code);
  const result = await secretRef.transaction(secret => {
    if (!secret || secret.status !== "lobby") return;
    secret.order = secret.order.filter(id => id !== uid);
    delete secret.hands[uid];
    delete secret.playerState[uid];
    return secret;
  }, undefined, false);
  if (!result.committed) fail("failed-precondition", "Der Raum wurde inzwischen gestartet.");
  await db.ref("rooms/" + code + "/public/players/" + uid).remove();
  await db.ref("rooms/" + code + "/hands/" + uid).remove();
  return { status: "left" };
});
