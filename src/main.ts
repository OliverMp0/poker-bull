import "./style.css";  
import "./style.css";
import type { Call, CallKind, GameState, Rank } from "./game/types";  
import { newGame, doRaise, doChallenge, resolveRevealAndNextRound, canRaise } from "./game/engine";  
import { callToString, isStructurallyValidCall, RANKS_DESC } from "./game/calls";  
import { generateAllCallsSorted } from "./game/allCalls";  
import { chooseBotAction } from "./bot/simpleBot";  
import { chooseHardBotAction } from "./bot/hardBot";
import { OnlineClient, OnlineError, OnlineHost, hasRelayServer, loadIceServers, type ClientMessage, type OnlineAction, type ServerMessage } from "./online";
import { TableView } from "./view/table";  
import { sounds } from "./audio";
  
const allCallsSorted = generateAllCallsSorted();  
  
const canvas = document.getElementById("c") as HTMLCanvasElement;  
const appEl = document.getElementById("app")!;
const view = new TableView(canvas);  
  
let gs: GameState | null = null;  
let botTimer: number | null = null;  
let pendingContinue: (() => void) | null = null;  
let onlineHost: OnlineHost | null = null;
let onlineClient: OnlineClient | null = null;
let localPlayerIndex = 0;
let onlineGame = false;
let onlineStarted = false;
const onlineNames = new Map<string, string>();
const peerPlayerIndices = new Map<string, number>();
const onlineBotIndices = new Set<number>();
  
// HUD elements  
const turnEl = document.getElementById("turn")!;  
const dealerEl = document.getElementById("dealer")!;  
const lastCallEl = document.getElementById("lastCall")!;  
const historyEl = document.getElementById("history")!;  
  
const raiseBtn = document.getElementById("raiseBtn") as HTMLButtonElement;  
const challengeBtn = document.getElementById("challengeBtn") as HTMLButtonElement;  
const rulesBtn = document.getElementById("rulesBtn") as HTMLButtonElement;
const soundBtn = document.getElementById("soundBtn") as HTMLButtonElement;
const startRulesBtn = document.getElementById("startRulesBtn") as HTMLButtonElement;
const rulesModal = document.getElementById("rulesModal")!;
const closeRulesBtn = document.getElementById("closeRules") as HTMLButtonElement;
const closeRulesFooterBtn = document.getElementById("closeRulesFooter") as HTMLButtonElement;
let rulesTrigger: HTMLButtonElement = rulesBtn;
let audioDeckSeed: number | null = null;
let audioCall = "";
let audioReveal = false;
let audioTurnIndex: number | null = null;
let audioWinnerIndex: number | null = null;
  
// Start overlay  
const startOverlay = document.getElementById("startOverlay")!;  
const startBtn = document.getElementById("startBtn") as HTMLButtonElement;  
const playerCountSel = document.getElementById("playerCount") as HTMLSelectElement;  
const difficultySel = document.getElementById("difficulty") as HTMLSelectElement | null;
const gameModeSel = document.getElementById("gameMode") as HTMLSelectElement;
const localSetup = document.getElementById("localSetup")!;
const onlineSetup = document.getElementById("onlineSetup")!;
const playerNameInput = document.getElementById("playerName") as HTMLInputElement;
const roomCodeInput = document.getElementById("roomCode") as HTMLInputElement;
const hostBtn = document.getElementById("hostBtn") as HTMLButtonElement;
const joinBtn = document.getElementById("joinBtn") as HTMLButtonElement;
const startOnlineBtn = document.getElementById("startOnlineBtn") as HTMLButtonElement;
const onlineStatusEl = document.getElementById("onlineStatus")!;
const onlineBotCountSel = document.getElementById("onlineBotCount") as HTMLSelectElement;
const onlineBotDifficultySel = document.getElementById("onlineBotDifficulty") as HTMLSelectElement;

type Difficulty = "normal" | "hard";
let difficulty: Difficulty = "normal";
  
// Raise modal  
const raiseModal = document.getElementById("raiseModal")!;  
const callTypeSel = document.getElementById("callType") as HTMLSelectElement;  
const p1Label = document.getElementById("p1Label")!;  
const p2Label = document.getElementById("p2Label")!;  
const p1Sel = document.getElementById("p1") as HTMLSelectElement;  
const p2Sel = document.getElementById("p2") as HTMLSelectElement;  
  
const k1Label = document.getElementById("k1Label")!;  
const k2Label = document.getElementById("k2Label")!;  
const k3Label = document.getElementById("k3Label")!;  
const k4Label = document.getElementById("k4Label")!;  
const k1Sel = document.getElementById("k1") as HTMLSelectElement;  
const k2Sel = document.getElementById("k2") as HTMLSelectElement;  
const k3Sel = document.getElementById("k3") as HTMLSelectElement;  
const k4Sel = document.getElementById("k4") as HTMLSelectElement;  
  
const cancelRaiseBtn = document.getElementById("cancelRaise") as HTMLButtonElement;  
const submitRaiseBtn = document.getElementById("submitRaise") as HTMLButtonElement;  
const raiseErrorEl = document.getElementById("raiseError")!;  
const callHelpEl = document.getElementById("callHelp")!;
const callPreviewEl = document.getElementById("callPreview")!;
const kickerHeadingEl = document.getElementById("kickerHeading")!;
// Continue overlay  
const continueOverlay = document.getElementById("continueOverlay")!;
const continueHint = document.getElementById("continueHint") as HTMLButtonElement;

// Announcement element
const announcementEl = document.getElementById("announcement")!;
let announcementTimer: number | null = null;

// --- boot ---  
function updateSoundButton(): void {
  const muted = sounds.isMuted();
  soundBtn.textContent = muted ? "Sound off" : "Sound on";
  soundBtn.setAttribute("aria-label", muted ? "Enable sound" : "Mute sound");
  soundBtn.setAttribute("aria-pressed", String(muted));
}

function showTableImpact(): void {
  appEl.classList.remove("impact");
  void appEl.offsetWidth;
  appEl.classList.add("impact");
  window.setTimeout(() => appEl.classList.remove("impact"), 420);
}

updateSoundButton();
soundBtn.onclick = () => {
  sounds.toggleMuted();
  updateSoundButton();
};

gameModeSel.onchange = () => {
  const online = gameModeSel.value === "online";
  localSetup.classList.toggle("hidden", online);
  onlineSetup.classList.toggle("hidden", !online);
};

startBtn.onclick = () => {  
  const n = parseInt(playerCountSel.value, 10);  
  difficulty = (difficultySel?.value === "hard" ? "hard" : "normal") as Difficulty;
  gs = newGame(n);  
  startOverlay.classList.add("hidden");  
  syncUI();  
  tickBots();  
};  

hostBtn.onclick = () => hostOnlineRoom();
joinBtn.onclick = () => joinOnlineRoom();
startOnlineBtn.onclick = () => startHostedGame();

function openRules(trigger: HTMLButtonElement): void {
  sounds.play("click");
  rulesTrigger = trigger;
  rulesModal.classList.remove("hidden");
  closeRulesBtn.focus();
}

function closeRules(): void {
  rulesModal.classList.add("hidden");
  rulesTrigger.focus();
}

rulesBtn.onclick = () => openRules(rulesBtn);
startRulesBtn.onclick = () => openRules(startRulesBtn);
closeRulesBtn.onclick = closeRules;
closeRulesFooterBtn.onclick = closeRules;
rulesModal.onclick = (event) => {
  if (event.target === rulesModal) closeRules();
};
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !rulesModal.classList.contains("hidden")) closeRules();
});
  
raiseBtn.onclick = () => openRaiseModal();  
challengeBtn.onclick = () => {  
  if (!gs) return;  
  sounds.play("challenge");
  if (onlineGame) {
    submitOnlineAction({ type: "CHALLENGE" });
    return;
  }
  const you = localPlayerIndex;  
  const r = doChallenge(gs, you);  
  if (!r.ok) return;  
  // reveal is now set; show state and single continue resolves the round
  syncUI();  
  showContinue(() => {
    if (!gs) return;
    resolveRevealAndNextRound(gs);
    syncUI();
    if (gs.gameOverWinnerIndex !== null) return;
    tickBots();
  });
};
  
continueHint.onclick = (e) => {
  e.stopPropagation();
  if (pendingContinue) {
    sounds.play("click");
    const fn = pendingContinue;
    pendingContinue = null;
    continueOverlay.classList.add("hidden");
    if (announcementTimer !== null) window.clearTimeout(announcementTimer);
    announcementTimer = null;
    announcementEl.classList.remove("visible");
    // restore action buttons
    const controls = document.getElementById("controls")!;
    controls.classList.remove("hidden");
    fn();
  }
};

cancelRaiseBtn.onclick = () => closeRaiseModal();  
submitRaiseBtn.onclick = () => {  
  if (!gs) return;  
  const you = localPlayerIndex;  
  const call = buildCallFromModal();  
  if (!call) return;  

  if (onlineGame) {
    closeRaiseModal();
    submitOnlineAction({ type: "RAISE", call });
    return;
  }
  
  const r = doRaise(gs, you, call);  
  if (r.ok === false) {  
    raiseErrorEl.textContent = r.error;  
    return;  
  }  
  closeRaiseModal();  
  syncUI();  
  tickBots();  
};  
  
callTypeSel.onchange = () => refreshRaiseModalFields();  
for (const select of [p1Sel, p2Sel, k1Sel, k2Sel, k3Sel, k4Sel]) {
  select.onchange = () => updateRaisePreview();
}
onlineBotCountSel.onchange = () => updateHostLobby();
  
function animate() {  
  view.frame();  
  requestAnimationFrame(animate);  
}  
animate();  

// --- online multiplayer ---
function onlineName(): string {
  return playerNameInput.value.trim().slice(0, 20) || "Player";
}

function onlineCode(): string {
  const code = roomCodeInput.value.trim().toLowerCase().replace(/[^a-z0-9-]/g, "");
  roomCodeInput.value = code;
  return code;
}

function setOnlineSetupEnabled(enabled: boolean): void {
  hostBtn.disabled = !enabled;
  joinBtn.disabled = !enabled;
  roomCodeInput.disabled = !enabled;
  playerNameInput.disabled = !enabled;
}

async function hostOnlineRoom(): Promise<void> {
  const code = onlineCode();
  if (!code) {
    onlineStatusEl.textContent = "Enter a room code first.";
    return;
  }

  setOnlineSetupEnabled(false);
  onlineNames.clear();
  onlineNames.set("host", onlineName());
  onlineHost = new OnlineHost(code, handleHostMessage, handleHostConnectionsChanged);
  try {
    await onlineHost.ready();
    onlineGame = true;
    localPlayerIndex = 0;
    startOnlineBtn.classList.remove("hidden");
    updateHostLobby();
  } catch (error) {
    onlineStatusEl.textContent = error instanceof OnlineError ? error.message : "Could not create that room. Try another code.";
    onlineHost.close();
    onlineHost = null;
    setOnlineSetupEnabled(true);
  }
}

async function joinOnlineRoom(): Promise<void> {
  const code = onlineCode();
  if (!code) {
    onlineStatusEl.textContent = "Enter the host's room code first.";
    return;
  }

  setOnlineSetupEnabled(false);
  onlineClient = new OnlineClient(handleServerMessage);
  onlineStatusEl.textContent = "Connecting…";
  try {
    await onlineClient.connect(code, onlineName());
    onlineGame = true;
    onlineStatusEl.textContent = "Connected. Waiting for the host to start…";
  } catch (error) {
    onlineStatusEl.textContent = error instanceof OnlineError ? error.message : "Could not join that room.";
    if (error instanceof OnlineError && (error.kind === "timeout" || error.kind === "network")
      && !hasRelayServer(await loadIceServers())) {
      onlineStatusEl.textContent += " (No TURN relay is configured for this site.)";
    }
    onlineClient.close();
    onlineClient = null;
    setOnlineSetupEnabled(true);
  }
}

function handleHostConnectionsChanged(): void {
  if (!onlineHost) return;
  const connected = new Set(onlineHost.peerIds());
  if (onlineStarted && gs) {
    for (const [peerId, playerIndex] of peerPlayerIndices) {
      if (connected.has(peerId)) continue;
      peerPlayerIndices.delete(peerId);
      onlineBotIndices.add(playerIndex);
      gs.players[playerIndex].id = `${gs.players[playerIndex].id} (bot)`;
      const announcement = `${gs.players[playerIndex].id} took over after a disconnect.`;
      syncUI();
      broadcastOnlineState(announcement);
      showAnnouncement(announcement, 1800);
    }
    tickHostedBots();
    return;
  }
  for (const peerId of onlineNames.keys()) {
    if (peerId !== "host" && !connected.has(peerId)) onlineNames.delete(peerId);
  }
  updateHostLobby();
}

function handleHostMessage(peerId: string, message: ClientMessage): void {
  if (!onlineHost) return;
  if (message.type === "JOIN" && !onlineStarted) {
    onlineNames.set(peerId, message.name.trim().slice(0, 20) || "Player");
    updateHostLobby();
    return;
  }
  if (message.type === "ACTION" && onlineStarted) {
    const playerIndex = peerPlayerIndices.get(peerId);
    if (playerIndex !== undefined) applyHostedAction(playerIndex, message.action, peerId);
  }
}

function updateHostLobby(): void {
  if (!onlineHost) return;
  const players = [onlineNames.get("host")!, ...onlineHost.peerIds()
    .map(peerId => onlineNames.get(peerId))
    .filter((name): name is string => !!name)];
  const botCount = selectedOnlineBotCount(players.length);
  const botText = botCount ? ` + ${botCount} bot${botCount === 1 ? "" : "s"}` : "";
  onlineStatusEl.textContent = `Room ${onlineCode()} — ${players.length} player${players.length === 1 ? "" : "s"}${botText}: ${players.join(", ")}`;
  startOnlineBtn.disabled = players.length + botCount < 2;
  onlineHost.broadcast(() => ({ type: "LOBBY", players, botCount }));
}

function selectedOnlineBotCount(humanCount: number): number {
  const requested = parseInt(onlineBotCountSel.value, 10) || 0;
  const count = Math.min(requested, Math.max(0, 8 - humanCount));
  if (count !== requested) onlineBotCountSel.value = String(count);
  return count;
}

function startHostedGame(): void {
  if (!onlineHost || onlineStarted) return;
  const peerIds = onlineHost.peerIds().filter(peerId => onlineNames.has(peerId));
  const humanCount = peerIds.length + 1;
  const botCount = selectedOnlineBotCount(humanCount);
  if (humanCount + botCount < 2) return;

  onlineStarted = true;
  peerPlayerIndices.clear();
  onlineBotIndices.clear();
  difficulty = onlineBotDifficultySel.value === "hard" ? "hard" : "normal";
  gs = newGame(humanCount + botCount);
  gs.players[0].id = onlineNames.get("host")!;
  gs.players[0].isHuman = true;
  peerIds.forEach((peerId, offset) => {
    const playerIndex = offset + 1;
    peerPlayerIndices.set(peerId, playerIndex);
    gs!.players[playerIndex].id = onlineNames.get(peerId)!;
    gs!.players[playerIndex].isHuman = false;
    onlineHost!.send(peerId, { type: "START", playerIndex, state: stateForPlayer(playerIndex) });
  });
  for (let offset = 0; offset < botCount; offset++) {
    const playerIndex = humanCount + offset;
    onlineBotIndices.add(playerIndex);
    gs.players[playerIndex].id = `Bot ${offset + 1}`;
    gs.players[playerIndex].isHuman = false;
  }

  startOverlay.classList.add("hidden");
  syncUI();
  broadcastOnlineState();
  tickHostedBots();
}

function handleServerMessage(message: ServerMessage): void {
  if (message.type === "LOBBY") {
    const botText = message.botCount ? ` + ${message.botCount} bot${message.botCount === 1 ? "" : "s"}` : "";
    onlineStatusEl.textContent = `Waiting for host — players: ${message.players.join(", ")}${botText}`;
  } else if (message.type === "START") {
    localPlayerIndex = message.playerIndex;
    onlineStarted = true;
    gs = message.state;
    startOverlay.classList.add("hidden");
    syncUI();
  } else if (message.type === "STATE") {
    gs = message.state;
    syncUI();
    if (message.announcement) showAnnouncement(message.announcement, 1800);
  } else {
    showAnnouncement(message.message, 1800);
  }
}

function submitOnlineAction(action: OnlineAction): void {
  if (!gs || gs.round.turnIndex !== localPlayerIndex) return;
  if (onlineHost) applyHostedAction(localPlayerIndex, action);
  else onlineClient?.send({ type: "ACTION", action });
}

function applyHostedAction(playerIndex: number, action: OnlineAction, sourcePeerId?: string): void {
  if (!gs || !onlineHost) return;
  const result = action.type === "RAISE"
    ? doRaise(gs, playerIndex, action.call)
    : doChallenge(gs, playerIndex);
  if (result.ok === false) {
    if (sourcePeerId) onlineHost.send(sourcePeerId, { type: "ERROR", message: result.error });
    else showAnnouncement(result.error);
    return;
  }

  const announcement = action.type === "RAISE"
    ? `${gs.players[playerIndex].id}: ${callToString(action.call)}`
    : `${gs.players[playerIndex].id} calls bullshit!`;
  syncUI();
  broadcastOnlineState(announcement);
  showAnnouncement(announcement, 1800);

  if (action.type === "CHALLENGE") {
    window.setTimeout(() => {
      if (!gs?.round.reveal) return;
      resolveRevealAndNextRound(gs);
      syncUI();
      broadcastOnlineState();
      tickHostedBots();
    }, 2500);
  } else {
    tickHostedBots();
  }
}

function tickHostedBots(): void {
  if (!onlineHost || !gs || gs.round.reveal || gs.gameOverWinnerIndex !== null) return;
  const playerIndex = gs.round.turnIndex;
  if (!onlineBotIndices.has(playerIndex)) return;

  if (botTimer !== null) window.clearTimeout(botTimer);
  botTimer = window.setTimeout(() => {
    if (!gs || gs.round.turnIndex !== playerIndex || !onlineBotIndices.has(playerIndex)) return;
    const action = difficulty === "hard"
      ? chooseHardBotAction(gs, playerIndex, allCallsSorted)
      : chooseBotAction(gs, playerIndex, allCallsSorted);
    applyHostedAction(playerIndex, action);
  }, 650);
}

function stateForPlayer(playerIndex: number): GameState {
  if (!gs) throw new Error("Game has not started.");
  const state = structuredClone(gs);
  for (let i = 0; i < state.players.length; i++) {
    state.players[i].isHuman = i === playerIndex;
    if (i !== playerIndex && !state.round.reveal) {
      state.players[i].hand = state.players[i].hand.map(() => ({ rank: 2 as Rank, suit: "C" as const }));
    }
  }
  return state;
}

function broadcastOnlineState(announcement?: string): void {
  if (!onlineHost || !gs) return;
  onlineHost.broadcast(peerId => ({
    type: "STATE",
    state: stateForPlayer(peerPlayerIndices.get(peerId)!),
    announcement,
  }));
}
  
// --- UI helpers ---  
function showContinue(fn: () => void) {  
  pendingContinue = fn;  
  continueOverlay.classList.remove("hidden");  
  if (announcementTimer !== null) {
    window.clearTimeout(announcementTimer);
    announcementTimer = null;
  }
  // hide action buttons so they don't clip the continue hint
  const controls = document.getElementById("controls")!;
  controls.classList.add("hidden");
}  

function showAnnouncement(text: string, duration = 1200) {
  if (announcementTimer !== null) window.clearTimeout(announcementTimer);
  announcementEl.textContent = text;
  announcementEl.classList.remove("visible");
  void announcementEl.offsetWidth;
  announcementEl.classList.add("visible");
  announcementTimer = window.setTimeout(() => {
    announcementEl.classList.remove("visible");
    announcementTimer = null;
  }, duration);
}

function syncUI() {  
  if (!gs) return;  
  
  view.setState(gs);  

  const currentCall = gs.round.lastCall ? callToString(gs.round.lastCall) : "";
  if (audioDeckSeed !== gs.round.deckSeed) {
    sounds.play("deal");
    audioDeckSeed = gs.round.deckSeed;
    audioCall = currentCall;
    audioReveal = !!gs.round.reveal;
  } else if (!audioReveal && !!gs.round.reveal) {
    sounds.play("reveal");
    showTableImpact();
    audioReveal = true;
  } else if (currentCall && currentCall !== audioCall) {
    sounds.play("raise");
    audioCall = currentCall;
  }

  if (gs.gameOverWinnerIndex !== null && audioWinnerIndex !== gs.gameOverWinnerIndex) {
    sounds.play("win");
    audioWinnerIndex = gs.gameOverWinnerIndex;
  } else if (gs.round.turnIndex === localPlayerIndex && audioTurnIndex !== localPlayerIndex && audioDeckSeed !== null) {
    sounds.play("turn");
  }
  audioTurnIndex = gs.round.turnIndex;
  
  const turnP = gs.players[gs.round.turnIndex];  
  const dealerP = gs.players[gs.round.dealerIndex];  
  
  turnEl.textContent = turnP.id + (turnP.isHuman ? " (you)" : "");  
  dealerEl.textContent = dealerP.id;  
  lastCallEl.textContent = gs.round.lastCall ? callToString(gs.round.lastCall) : "(none)";  
  
  historyEl.textContent = gs.round.history.slice(-40).join("\n");  
  historyEl.scrollTop = historyEl.scrollHeight;  
  
  const yourTurn = gs.round.turnIndex === localPlayerIndex && !gs.round.reveal && gs.gameOverWinnerIndex === null;  
  raiseBtn.disabled = !yourTurn;  
  challengeBtn.disabled = !yourTurn || !gs.round.lastCall;  
  
  if (gs.gameOverWinnerIndex !== null) {  
    gs.round.history.push(`*** WINNER: ${gs.players[gs.gameOverWinnerIndex].id} ***`);  
    historyEl.textContent = gs.round.history.slice(-60).join("\n");  
    raiseBtn.disabled = true;  
    challengeBtn.disabled = true;  
  }  
}  
  
// --- bot loop + reveal handling ---  
function tickBots() {  
  if (!gs) return;  
  if (onlineGame) return;
  if (gs.gameOverWinnerIndex !== null) return;  
  if (gs.round.reveal) { handleRevealIfAny(); return; }  
  
  const ti = gs.round.turnIndex;  
  const p = gs.players[ti];  
  if (p.isHuman) {
    showAnnouncement("Your turn");
    return;
  }  
  
  // Schedule a single bot action after a short delay  
  if (botTimer !== null) window.clearTimeout(botTimer);  
  botTimer = window.setTimeout(() => {  
    if (!gs) return;  
    if (gs.gameOverWinnerIndex !== null) return;  
    if (gs.round.reveal) { handleRevealIfAny(); return; }  
  
    const ti = gs.round.turnIndex;  
    const p = gs.players[ti];  
    if (p.isHuman) {
      showAnnouncement("Your turn");
      return;
    }  
  
    const action = difficulty === "hard"
      ? chooseHardBotAction(gs, ti, allCallsSorted)
      : chooseBotAction(gs, ti, allCallsSorted);  
    if (action.type === "CHALLENGE") {  
      sounds.play("challenge");
      doChallenge(gs, ti);  
      showAnnouncement(`${p.id} calls bullshit!`, 1800);
      syncUI();
      // Merge reveal into a single continue click
      showContinue(() => {
        if (!gs) return;
        resolveRevealAndNextRound(gs);
        syncUI();
        if (gs.gameOverWinnerIndex !== null) return;
        tickBots();
      });
    } else {  
      doRaise(gs, ti, action.call);  
      showAnnouncement(`${p.id}: ${callToString(action.call)}`, 1800);
      syncUI();
      showContinue(() => tickBots());
    }  
  }, 400);  
}  
  
function handleRevealIfAny() {  
  if (!gs) return;  
  if (!gs.round.reveal) return;  
  
  // Show the reveal state, then single click resolves and starts next round
  syncUI();  
  showContinue(() => {  
    if (!gs) return;  
    resolveRevealAndNextRound(gs);  
    syncUI();  
    if (gs.gameOverWinnerIndex !== null) return;  
    tickBots();  
  });  
}  
  
// --- raise modal ---  
function openRaiseModal() {  
  if (!gs) return;  
  sounds.play("click");
  raiseErrorEl.textContent = "";  
  
  // populate kinds  
  callTypeSel.innerHTML = "";  
  const kinds: CallKind[] = ["SINGLE", "PAIR", "TWO_PAIR", "TRIPS", "FULL_HOUSE", "QUADS"];  
  for (const k of kinds) {  
    const opt = document.createElement("option");  
    opt.value = k;  
    opt.textContent =  
      k === "SINGLE" ? "High card" :  
      k === "PAIR" ? "Pair" :  
      k === "TWO_PAIR" ? "Two pair" :  
      k === "TRIPS" ? "Trips" :  
      k === "FULL_HOUSE" ? "Full house" :  
      "Quads";  
    callTypeSel.appendChild(opt);  
  }  
  
  // rank options  
  const rankOpts = [...RANKS_DESC];  
  fillRankSelect(p1Sel, rankOpts, 14);  
  fillRankSelect(p2Sel, rankOpts, 13);  
  fillRankSelect(k1Sel, ["(none)", ...rankOpts] as any, "(none)" as any);  
  fillRankSelect(k2Sel, ["(none)", ...rankOpts] as any, "(none)" as any);  
  fillRankSelect(k3Sel, ["(none)", ...rankOpts] as any, "(none)" as any);  
  fillRankSelect(k4Sel, ["(none)", ...rankOpts] as any, "(none)" as any);  
  
  refreshRaiseModalFields();  
  raiseModal.classList.remove("hidden");  
}  
  
function closeRaiseModal() {  
  raiseModal.classList.add("hidden");  
}  
  
function refreshRaiseModalFields() {  
  const kind = callTypeSel.value as CallKind;  
  
  const showP2 = (kind === "TWO_PAIR" || kind === "FULL_HOUSE");  
  p2Label.classList.toggle("hidden", !showP2);  
  p2Sel.classList.toggle("hidden", !showP2);  
  
  const labels = kickerLabels(kind);  
  const kLabels = [k1Label, k2Label, k3Label, k4Label];  
  const kSels = [k1Sel, k2Sel, k3Sel, k4Sel];  
  kickerHeadingEl.classList.toggle("hidden", labels.length === 0);
  
  for (let i = 0; i < 4; i++) {  
    const shouldShow = i < labels.length;  
    kLabels[i].classList.toggle("hidden", !shouldShow);  
    kSels[i].classList.toggle("hidden", !shouldShow);  
    kLabels[i].textContent = shouldShow ? labels[i] : "";  
    if (!shouldShow) kSels[i].value = "(none)";  
  }  
  
  // primary labels  
  if (kind === "SINGLE") {  
    p1Label.textContent = "Top card";  
    p2Label.textContent = "";  
    callHelpEl.textContent = "Name the highest card, then add lower cards in descending order to make the claim more specific.";
  } else if (kind === "PAIR") {  
    p1Label.textContent = "Pair rank";  
    callHelpEl.textContent = "Choose the pair, then optionally add distinct kickers from highest to lowest.";
  } else if (kind === "TRIPS") {  
    p1Label.textContent = "Trips rank";  
    callHelpEl.textContent = "Choose the three-of-a-kind rank, then optionally add up to two distinct kickers.";
  } else if (kind === "QUADS") {  
    p1Label.textContent = "Quads rank";  
    callHelpEl.textContent = "Choose the four-of-a-kind rank. The optional kicker breaks a tie.";
  } else if (kind === "TWO_PAIR") {  
    p1Label.textContent = "Higher pair";  
    p2Label.textContent = "Lower pair";  
    callHelpEl.textContent = "The first pair must be higher than the second. Add one optional kicker of a different rank.";
  } else if (kind === "FULL_HOUSE") {  
    p1Label.textContent = "Trips rank";  
    p2Label.textContent = "Pair rank";  
    callHelpEl.textContent = "Choose the rank used three times and a different rank used twice.";
  }  
  
  raiseErrorEl.textContent = "";  
  updateRaisePreview();
}  
  
function kickerLabels(kind: CallKind): string[] {  
  switch (kind) {  
    case "SINGLE": return ["Highest kicker", "2nd kicker", "3rd kicker", "4th kicker"];  
    case "PAIR": return ["Highest kicker", "2nd kicker", "3rd kicker"];  
    case "TRIPS": return ["Highest kicker", "2nd kicker"];  
    case "TWO_PAIR": return ["Optional kicker"];  
    case "QUADS": return ["Optional kicker"];  
    case "FULL_HOUSE": return [];  
  }  
}  
  
function fillRankSelect(sel: HTMLSelectElement, ranks: any[], defaultValue: any) {  
  sel.innerHTML = "";  
  for (const r of ranks) {  
    const opt = document.createElement("option");  
    opt.value = String(r);  
    opt.textContent = r === "(none)" ? "No kicker" : rankName(parseInt(String(r), 10) as Rank);  
    sel.appendChild(opt);  
  }  
  sel.value = String(defaultValue);  
}  
  
function rankName(r: Rank): string {  
  if (r === 14) return "Ace";  
  if (r === 13) return "King";  
  if (r === 12) return "Queen";  
  if (r === 11) return "Jack";  
  return String(r);  
}  
  
function parseRankOrNone(v: string): Rank | null {  
  if (v === "(none)") return null;  
  return parseInt(v, 10) as Rank;  
}  
  
function buildCallFromModal(): Call | null {  
  const call = readCallFromModal();
  const v = isStructurallyValidCall(call);  
  if (v.ok === false) { raiseErrorEl.textContent = v.error; return null; }  
  if (gs) {
    const raiseResult = canRaise(gs, call);
    if (raiseResult.ok === false) { raiseErrorEl.textContent = raiseResult.error; return null; }
  }
  return call;  
}  

function readCallFromModal(): Call {
  const kind = callTypeSel.value as CallKind;  
  
  const r1 = parseInt(p1Sel.value, 10) as Rank;  
  const r2 = parseInt(p2Sel.value, 10) as Rank;  
  
  const ks = [k1Sel, k2Sel, k3Sel, k4Sel]  
    .map(s => parseRankOrNone(s.value))  
    .filter((x): x is Rank => x !== null);  
  
  if (kind === "SINGLE") return { kind, rank: r1, kickers: ks };  
  if (kind === "PAIR") return { kind, rank: r1, kickers: ks };  
  if (kind === "TRIPS") return { kind, rank: r1, kickers: ks };  
  if (kind === "FULL_HOUSE") return { kind, trips: r1, pair: r2 };  
  if (kind === "QUADS") return { kind, rank: r1, kicker: ks[0] };  
  return { kind, high: r1, low: r2, kicker: ks[0] };  
}  

function updateRaisePreview(): void {
  const call = readCallFromModal();
  const structural = isStructurallyValidCall(call);
  const raiseResult = structural.ok && gs ? canRaise(gs, call) : structural;
  if (raiseResult.ok === false) {
    callPreviewEl.textContent = `Adjust selection: ${raiseResult.error}`;
    callPreviewEl.classList.add("invalid");
    submitRaiseBtn.disabled = true;
    return;
  }
  const previous = gs?.round.lastCall ? ` (beats ${callToString(gs.round.lastCall)})` : "";
  callPreviewEl.textContent = `Your call: ${callToString(call)}${previous}`;
  callPreviewEl.classList.remove("invalid");
  submitRaiseBtn.disabled = false;
}