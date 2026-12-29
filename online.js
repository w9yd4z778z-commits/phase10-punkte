const PHASE_SPECS = [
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

const byId = id => document.getElementById(id);
const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, ch => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
}[ch]));

let app, auth, database, functions, currentUser;
let roomCode = "";
let roomData = null;
let myHand = [];
let roomUnsubscribe = null;
let handUnsubscribe = null;
let selectedGroups = [];
let selectedCardId = "";
let activeGroup = 0;
let authPromise = null;
let firebaseModules = null;

function setupStatus(message, isError = false) {
  const element = byId("onlineSetupStatus");
  if (element) {
    element.textContent = message;
    element.style.color = isError ? "#b4233b" : "";
  }
}
function gameStatus(message, isError = false) {
  const element = byId("onlineGameStatus");
  if (element) {
    element.textContent = message;
    element.style.color = isError ? "#b4233b" : "";
  }
}
function playerName() {
  const name = byId("onlinePlayerName")?.value.trim();
  return name || "Spieler";
}
function callFunction(name, data) {
  if (!functions) throw new Error("Firebase ist noch nicht eingerichtet.");
  return firebaseModules.httpsCallable(functions, name)(data).then(result => result.data);
}
function showOnlineScreen() {
  byId("setupScreen").classList.add("hidden");
  byId("gameScreen").classList.add("hidden");
  byId("onlineGameScreen").classList.remove("hidden");
}
function returnToSetup() {
  stopListeners();
  roomCode = "";
  roomData = null;
  myHand = [];
  selectedGroups = [];
  selectedCardId = "";
  try { localStorage.removeItem("phase10-online-room"); } catch {}
  byId("onlineGameScreen").classList.add("hidden");
  byId("setupScreen").classList.remove("hidden");
}
function stopListeners() {
  if (roomUnsubscribe) roomUnsubscribe();
  if (handUnsubscribe) handUnsubscribe();
  roomUnsubscribe = null;
  handUnsubscribe = null;
}
async function ensureSignedIn() {
  if (auth?.currentUser) {
    currentUser = auth.currentUser;
    return currentUser;
  }
  if (!authPromise) authPromise = auth.authStateReady().then(async () => {
    if (auth.currentUser) return auth.currentUser;
    const result = await firebaseModules.signInAnonymously(auth);
    return result.user;
  }).then(user => {
    currentUser = user;
    return currentUser;
  }).finally(() => { authPromise = null; });
  return authPromise;
}
function phaseSpecsFor(player) {
  const phase = Number(player?.phase || 1);
  return PHASE_SPECS[phase - 1] || [];
}
function groupLabel(kind, count) {
  if (kind === "set") return count + " gleiche Zahlen";
  if (kind === "run") return "Folge mit " + count + " Karten";
  return count + " Karten einer Farbe";
}
function cardClass(card) {
  return card.type === "wild" ? "wild" : card.type === "skip" ? "skip" : (card.color || "");
}
function cardHtml(card, selectable, selected) {
  const label = card.type === "number" ? String(card.value) : card.type === "wild" ? "WILD" : "STOP";
  const detail = card.type === "number" ? card.color : card.type === "wild" ? "Joker" : "Aussetzen";
  return '<button type="button" class="playing-card ' + cardClass(card) + (selected ? " selected" : "") +
    '" ' + (selectable ? 'data-online-card="' + escapeHtml(card.id) + '"' : "disabled") +
    ' aria-pressed="' + String(!!selected) + '"><span>' + label + '</span><small>' +
    escapeHtml(detail) + '</small></button>';
}
function renderLobby() {
  const players = roomData?.players || {};
  const playerEntries = Object.entries(players);
  byId("onlineLobbyPlayers").innerHTML = playerEntries.map(([id, player]) =>
    '<div class="online-player"><span>' + (id === roomData.hostUid ? "👑 " : "🎴 ") +
    '<b>' + escapeHtml(player.name) + '</b></span><small>' +
    (id === roomData.hostUid ? "Gastgeber" : "Mitspieler") + '</small></div>'
  ).join("");
  const isHost = currentUser?.uid === roomData?.hostUid;
  byId("onlineStartGame").classList.toggle("hidden", !isHost || roomData.status !== "lobby");
  byId("onlineStartGame").disabled = playerEntries.length < 2;
  byId("onlineLobbyInfo").textContent = playerEntries.length < 2
    ? "Du bist allein im Raum. Teile den Code mit deiner Freundin."
    : (isHost ? "Alle bereit? Du kannst die Partie starten." : "Warte, bis der Gastgeber die Partie startet.");
}
function renderCardGroup(group) {
  return '<div class="online-group">' + (group.cards || []).map(card => cardHtml(card, false, false)).join("") + '</div>';
}
function renderTable() {
  const table = roomData?.table || {};
  const players = roomData?.players || {};
  const entries = Object.entries(table);
  byId("onlineTable").innerHTML = entries.length ? entries.map(([uid, groups]) =>
    '<article class="online-table-player"><h3>' + escapeHtml(players[uid]?.name || "Mitspieler") +
    (players[uid]?.phaseLaid ? " · Phase ausgelegt" : "") + '</h3>' +
    (groups || []).map(renderCardGroup).join("") + '</article>'
  ).join("") : '<div class="online-info">Noch keine Phase ausgelegt.</div>';
  const target = byId("onlineTargetGroup");
  const previous = target.value;
  const options = [];
  for (const [uid, groups] of entries) {
    (groups || []).forEach((group, index) => {
      options.push('<option value="' + escapeHtml(uid) + ':' + index + '">' +
        escapeHtml(players[uid]?.name || "Spieler") + " – " +
        escapeHtml(groupLabel(group.kind, (group.cards || []).length)) + '</option>');
    });
  }
  target.innerHTML = '<option value="">Auslage wählen …</option>' + options.join("");
  if ([...target.options].some(option => option.value === previous)) target.value = previous;
}
function renderPhaseControls() {
  const player = roomData?.players?.[currentUser?.uid];
  const specs = phaseSpecsFor(player);
  selectedGroups = Array.from({ length: specs.length }, (_, index) => selectedGroups[index] || []);
  const select = byId("onlinePhaseGroup");
  select.innerHTML = specs.map((spec, index) =>
    '<option value="' + index + '">Gruppe ' + (index + 1) + ': ' +
    escapeHtml(groupLabel(spec.kind, spec.count)) + ' (' +
    (selectedGroups[index] || []).length + '/' + spec.count + ')</option>'
  ).join("");
  select.value = String(Math.min(activeGroup, Math.max(0, specs.length - 1)));
  const summary = specs.map((spec, index) =>
    "Gruppe " + (index + 1) + ": " + (selectedGroups[index] || []).length + "/" + spec.count
  ).join(" · ");
  if (player?.phaseLaid) {
    byId("onlinePhaseControls").classList.add("hidden");
  } else {
    byId("onlinePhaseControls").classList.remove("hidden");
    byId("onlineLayPhase").disabled = !roomData?.drawnThisTurn ||
      specs.length === 0 ||
      specs.some((spec, index) => (selectedGroups[index] || []).length !== spec.count);
    byId("onlineLayPhase").textContent = "Phase " + Number(player?.phase || 1) + " auslegen";
    byId("onlineActionInfo").textContent = roomData?.drawnThisTurn
      ? "Wähle die Karten passend zu den Gruppen: " + summary
      : "Ziehe zuerst eine Karte. Danach kannst du deine Phase auslegen oder eine Karte ablegen.";
  }
}
function renderHand() {
  const player = roomData?.players?.[currentUser?.uid];
  const isTurn = roomData?.currentTurn === currentUser?.uid;
  const canSelect = isTurn && !!roomData?.drawnThisTurn;
  const handIds = new Set(myHand.map(card => card.id));
  selectedGroups = selectedGroups.map(group => group.filter(id => handIds.has(id)));
  if (!handIds.has(selectedCardId)) selectedCardId = "";
  const selected = new Set(selectedGroups.flat());
  if (selectedCardId) selected.add(selectedCardId);
  byId("onlineHand").innerHTML = myHand.length
    ? myHand.map(card => cardHtml(card, canSelect, selected.has(card.id))).join("")
    : '<div class="online-info">Deine Karten werden geladen …</div>';
  byId("onlineHandCount").textContent = myHand.length + " Karten";
  byId("onlineDrawDeck").disabled = !isTurn || !!roomData?.drawnThisTurn;
  byId("onlineDrawDiscard").disabled = !isTurn || !!roomData?.drawnThisTurn || !roomData?.discardTop;
  byId("onlineDiscardCard").disabled = !canSelect || !selectedCardId;
  byId("onlineHitCard").disabled = !canSelect || !player?.phaseLaid || !selectedCardId;
  byId("onlineTargetGroup").disabled = !canSelect || !player?.phaseLaid;
  byId("onlineSkipTarget").disabled = !canSelect || !selectedCardId;
  byId("onlineTurnInfo").textContent = roomData?.status === "active"
    ? (isTurn ? (roomData.drawnThisTurn ? "Du bist dran – du hast bereits gezogen." : "Du bist dran – ziehe eine Karte.")
      : "Am Zug: " + (roomData.players?.[roomData.currentTurn]?.name || "Mitspieler"))
    : "Die Partie ist beendet.";
  byId("onlineDeckCount").textContent = String(roomData?.deckCount ?? "–");
  byId("onlineDiscardTop").innerHTML = roomData?.discardTop
    ? cardHtml(roomData.discardTop, false, false) : "–";
  if (player?.phaseLaid) {
    byId("onlineActionInfo").textContent = canSelect
      ? "Deine Phase liegt aus. Du kannst Karten an eine passende Auslage anlegen oder eine Karte ablegen."
      : "Warte, bis du an der Reihe bist.";
  }
  const skipOptions = Object.entries(roomData?.players || {})
    .filter(([id]) => id !== currentUser?.uid)
    .map(([id, item]) => '<option value="' + escapeHtml(id) + '">' + escapeHtml(item.name) + '</option>').join("");
  byId("onlineSkipTarget").innerHTML = '<option value="">Spieler auswählen …</option>' + skipOptions;
  renderPhaseControls();
}
function renderFinished() {
  const players = roomData?.players || {};
  const winners = (roomData?.winnerIds || []).map(uid => players[uid]?.name || "Spieler");
  byId("onlineWinnerInfo").textContent = winners.length ? "Gewonnen: " + winners.join(" & ") : "Die Partie ist beendet.";
  byId("onlineFinalPlayers").innerHTML = Object.entries(players)
    .sort((a, b) => Number(a[1].score || 0) - Number(b[1].score || 0))
    .map(([uid, player], index) =>
      '<div class="online-player"><span>' + ((roomData.winnerIds || []).includes(uid) ? "👑 " : (index + 1) + ". ") +
      '<b>' + escapeHtml(player.name) + '</b></span><small>' + Number(player.score || 0) +
      ' Punkte · Phase ' + Math.min(10, Number(player.phase || 1)) + '</small></div>'
    ).join("");
}
function renderRoom() {
  if (!roomData) return;
  if (!roomData.players?.[currentUser?.uid]) {
    gameStatus("Du bist nicht Mitglied dieses Raums. Prüfe den Einladungscode.", true);
    return;
  }
  byId("onlineGameCode").textContent = roomCode;
  byId("onlineRoundTag").textContent = roomData.status === "lobby" ? "LOBBY" : "RUNDE " + (roomData.round || 1);
  byId("onlineLobby").classList.toggle("hidden", roomData.status !== "lobby");
  byId("onlinePlay").classList.toggle("hidden", roomData.status !== "active");
  byId("onlineFinished").classList.toggle("hidden", roomData.status !== "finished");
  if (roomData.status === "lobby") renderLobby();
  if (roomData.status === "active") {
    byId("onlineRoundLabel").textContent = "Runde " + roomData.round;
    renderTable();
    renderHand();
  }
  if (roomData.status === "finished") renderFinished();
}
function enterRoom(code) {
  stopListeners();
  roomCode = code;
  roomData = null;
  myHand = [];
  selectedGroups = [];
  selectedCardId = "";
  activeGroup = 0;
  try { localStorage.setItem("phase10-online-room", code); } catch {}
  showOnlineScreen();
  gameStatus("Verbinde mit Spielraum " + code + " …");
  const roomPath = firebaseModules.ref(database, "rooms/" + code + "/public");
  const handPath = firebaseModules.ref(database, "rooms/" + code + "/hands/" + currentUser.uid);
  roomUnsubscribe = firebaseModules.onValue(roomPath, snapshot => {
    if (!snapshot.exists()) {
      gameStatus("Der Spielraum wurde nicht gefunden.", true);
      return;
    }
    roomData = snapshot.val();
    renderRoom();
  }, error => gameStatus("Raum konnte nicht geladen werden: " + error.message, true));
  handUnsubscribe = firebaseModules.onValue(handPath, snapshot => {
    myHand = snapshot.val() || [];
    if (roomData?.status === "active") renderHand();
  }, error => gameStatus("Deine Karten konnten nicht geladen werden: " + error.message, true));
}
async function initializeOnline() {
  const config = window.PHASE10_FIREBASE_CONFIG;
  if (!config || !config.apiKey || !config.projectId || !config.appId || !config.databaseURL) {
    setupStatus("Firebase-Projekt noch nicht verbunden. Folge FIREBASE-SETUP.md und trage die Web-Konfiguration in firebase-config.js ein.");
    byId("onlineCreateRoom").disabled = true;
    byId("onlineJoinRoom").disabled = true;
    return;
  }
  try {
    const [appModule, authModule, databaseModule, functionsModule] = await Promise.all([
      import("https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js"),
      import("https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js"),
      import("https://www.gstatic.com/firebasejs/13.5.1/firebase-database.js"),
      import("https://www.gstatic.com/firebasejs/13.5.1/firebase-functions.js")
    ]);
    firebaseModules = { ...appModule, ...authModule, ...databaseModule, ...functionsModule };
    app = appModule.initializeApp(config);
    auth = authModule.getAuth(app);
    database = databaseModule.getDatabase(app);
    functions = functionsModule.getFunctions(app, "europe-west1");
    await ensureSignedIn();
    setupStatus("Online-Verbindung bereit. Erstelle einen Raum oder tritt mit einem Code bei.");
    byId("onlineCreateRoom").disabled = false;
    byId("onlineJoinRoom").disabled = false;
    const urlCode = new URLSearchParams(location.search).get("room");
    let savedCode = "";
    try { savedCode = localStorage.getItem("phase10-online-room") || ""; } catch {}
    const candidate = urlCode || savedCode;
    if (candidate && /^[A-HJ-NP-Z2-9]{6}$/i.test(candidate)) {
      byId("onlineRoomCode").value = candidate.toUpperCase();
      try {
        await callFunction("joinRoom", { code: candidate.toUpperCase(), playerName: playerName() });
        enterRoom(candidate.toUpperCase());
      } catch {
        // Ein gespeicherter Code kann abgelaufen oder bereits beendet sein.
      }
    }
  } catch (error) {
    setupStatus("Firebase-Verbindung fehlgeschlagen: " + (error.message || "Unbekannter Fehler"), true);
  }
}

byId("onlineCreateRoom").addEventListener("click", async () => {
  try {
    await ensureSignedIn();
    const result = await callFunction("createRoom", { playerName: playerName() });
    enterRoom(result.code);
    setupStatus("Spielraum " + result.code + " wurde erstellt.");
  } catch (error) { setupStatus(error.message || "Raum konnte nicht erstellt werden.", true); }
});
byId("onlineJoinRoom").addEventListener("click", async () => {
  const code = byId("onlineRoomCode").value.trim().toUpperCase();
  try {
    await ensureSignedIn();
    await callFunction("joinRoom", { code, playerName: playerName() });
    enterRoom(code);
  } catch (error) { setupStatus(error.message || "Beitritt fehlgeschlagen.", true); }
});
byId("onlineRoomCode").addEventListener("input", event => {
  event.target.value = event.target.value.toUpperCase().replace(/[^A-HJ-NP-Z2-9]/g, "").slice(0, 6);
});
byId("onlineCopyInvite").addEventListener("click", async () => {
  const invite = new URL(location.href);
  invite.searchParams.set("room", roomCode);
  try {
    await navigator.clipboard.writeText(invite.toString());
    gameStatus("Einladungslink wurde kopiert.");
  } catch { gameStatus("Einladungslink: " + invite.toString()); }
});
byId("onlineStartGame").addEventListener("click", async () => {
  try {
    await callFunction("startGame", { code: roomCode });
    gameStatus("Die Partie beginnt!");
  } catch (error) { gameStatus(error.message || "Die Partie konnte nicht gestartet werden.", true); }
});
byId("onlineDrawDeck").addEventListener("click", async () => {
  try { await callFunction("drawCard", { code: roomCode, source: "deck" }); }
  catch (error) { gameStatus(error.message || "Karte konnte nicht gezogen werden.", true); }
});
byId("onlineDrawDiscard").addEventListener("click", async () => {
  try { await callFunction("drawCard", { code: roomCode, source: "discard" }); }
  catch (error) { gameStatus(error.message || "Karte konnte nicht gezogen werden.", true); }
});
byId("onlinePhaseGroup").addEventListener("change", event => { activeGroup = Number(event.target.value) || 0; });
byId("onlineHand").addEventListener("click", event => {
  const button = event.target.closest("[data-online-card]");
  if (!button || roomData?.currentTurn !== currentUser?.uid || !roomData?.drawnThisTurn) return;
  const id = button.dataset.onlineCard;
  selectedCardId = id;
  const player = roomData?.players?.[currentUser?.uid];
  if (!player?.phaseLaid) {
    const specs = phaseSpecsFor(player);
    if (!selectedGroups[activeGroup]) selectedGroups[activeGroup] = [];
    const group = selectedGroups[activeGroup];
    const index = group.indexOf(id);
    if (index >= 0) {
      group.splice(index, 1);
      selectedCardId = "";
    } else if (group.length < (specs[activeGroup]?.count || 0)) group.push(id);
  }
  renderHand();
});
byId("onlineLayPhase").addEventListener("click", async () => {
  try {
    await callFunction("layPhase", { code: roomCode, groups: selectedGroups });
    selectedGroups = [];
    selectedCardId = "";
    gameStatus("Phase erfolgreich ausgelegt.");
  } catch (error) { gameStatus(error.message || "Phase konnte nicht ausgelegt werden.", true); }
});
byId("onlineHitCard").addEventListener("click", async () => {
  const target = byId("onlineTargetGroup").value.split(":");
  const targetUid = target[0];
  const groupIndex = target[1];
  if (!targetUid || !selectedCardId) return gameStatus("Wähle eine Karte und eine Auslage.", true);
  try {
    await callFunction("hitCard", { code: roomCode, cardId: selectedCardId, targetUid, groupIndex: Number(groupIndex) });
    selectedCardId = "";
    gameStatus("Karte erfolgreich angelegt.");
  } catch (error) { gameStatus(error.message || "Karte konnte nicht angelegt werden.", true); }
});
byId("onlineDiscardCard").addEventListener("click", async () => {
  if (!selectedCardId) return gameStatus("Wähle zuerst eine Karte aus.", true);
  const card = myHand.find(item => item.id === selectedCardId);
  const skipTargetUid = card?.type === "skip" ? byId("onlineSkipTarget").value : "";
  if (card?.type === "skip" && !skipTargetUid) return gameStatus("Wähle aus, wer aussetzen soll.", true);
  try {
    const result = await callFunction("discardCard", { code: roomCode, cardId: selectedCardId, skipTargetUid });
    selectedCardId = "";
    selectedGroups = [];
    gameStatus(result.status === "finished" ? "Die Partie ist beendet!" : "Karte abgelegt.");
  } catch (error) { gameStatus(error.message || "Karte konnte nicht abgelegt werden.", true); }
});
async function leaveOnlineRoom() {
  try {
    if (roomData?.status === "lobby" && currentUser?.uid !== roomData?.hostUid) {
      await callFunction("leaveRoom", { code: roomCode });
    }
  } catch (error) {
    gameStatus(error.message || "Der Raum konnte nicht verlassen werden.", true);
    return;
  }
  returnToSetup();
}
byId("onlineLeaveGame").addEventListener("click", leaveOnlineRoom);
byId("onlineExitLobby").addEventListener("click", leaveOnlineRoom);
byId("onlineFinishedBack").addEventListener("click", returnToSetup);

initializeOnline();
