import { DurableObject } from "cloudflare:workers";

// Worker
export default {
	async fetch(request, env, ctx) {
		if (new URL(request.url).pathname === "/reset") {
			// forwards to the single "turbo" Durable Object, which starts a new tournament
			return env.STTSERVER.get(env.STTSERVER.idFromName("turbo")).fetch(request);
		}

		if (request.url.endsWith("/dave")||request.url.endsWith("/chris")||request.url.endsWith("/andy")||request.url.endsWith("/nick")) {
			// Expect to receive a WebSocket Upgrade request.
			// If there is one, accept the request and return a WebSocket Response.
			const upgradeHeader = request.headers.get("Upgrade");
			if (!upgradeHeader || upgradeHeader !== "websocket") {
				return new Response("Worker expected Upgrade: websocket", {
					status: 426,
				});
			}

			if (request.method !== "GET") {
				return new Response("Worker expected GET method", {
					status: 400,
				});
			}

			// Since we are hard coding the Durable Object ID by providing the constant name 'turbo',
			// all requests to this Worker will be sent to the same Durable Object instance.
			let id = env.STTSERVER.idFromName("turbo");
			let stub = env.STTSERVER.get(id);

			return stub.fetch(request);
		}

		return new Response(
			`Supported endpoints:
/dave, /chris, /andy, /nick: Expects a WebSocket upgrade request
/reset: Starts a new tournament`,
			{
				status: 200,
				headers: {
					"Content-Type": "text/plain",
				},
			},
		);
	},
};

// Durable Object
// Turn timer: a player gets TURN_MS to act, then a warning and WARN_MS more, then Check (or Fold) is played for them
const TURN_MS = 50000;
const WARN_MS = 10000;

// Value of the best 5-card hand in 7 cards (numbers 0-51: suit = floor(n/13), rank = n%13, 0 = ace).
// Same logic and hex codes as evaluate() in createDeal, without the profile and mask.
function handValue7(cards){
	var card, i, cardCount, handValue1, handValue2, suits, ranks, order, highCard, flushCard, flushSuit, count, maxMeld, maxMeldRank, secondPairRank;
	suits = [0,0,0,0];
	ranks = []; order = []; highCard = []; flushCard = [];
	for (i=0;i<14;i++){ranks[i]=0;}
	for (i=0;i<53;i++){order[i]=0;}
	for (i=0;i< 7;i++){highCard[i]=0;}
	for (i=0;i<13;i++){flushCard[i]=0;}

	for (card=0; card<7; card++){
		const suit = Math.floor(cards[card]/13), rank = cards[card]%13;
		suits[suit]++;
		ranks[rank]++;
		order[suit*13+rank]++;
	}
	ranks[13]=ranks[0];

	maxMeld=1;
	maxMeldRank=0;
	secondPairRank=0;

	//find the biggest meld e.g.fours,trips,a pair or no pair
	for (i=13;i>0;i--){
		if (ranks[i]>maxMeld) {
			maxMeld=ranks[i];
			maxMeldRank=i;
		}
	}
	//for pairs or trips find if there is a second pair
	if (maxMeld==2 || maxMeld==3){
		for (i=13;i>0;i--){
			if (ranks[i]>1 && i!=maxMeldRank){
				secondPairRank=i;
				break;
			}
		}
	}
	//make a list of high cards of rank different from maxMeld and secondPair
	cardCount=0;
	for (i=13;i>0;i--){
		if (ranks[i]>0 && i!=maxMeldRank && i!=secondPairRank) {
			highCard[cardCount]=i;
			cardCount++;
		}
	}
	//assign values for fours,full house,trips,two pairs,pairs and no pair
	handValue1=0;
	handValue2=0;
	switch (maxMeld) {
		case 4:
			handValue1=8*0x100000 + (maxMeldRank+1)*0x10000 + (highCard[0]+1)*0x1000 ;
			break;
		case 3:
			if (secondPairRank!==0) handValue1=7*0x100000 + (maxMeldRank+1)*0x10000 + (secondPairRank+1)*0x1000 ;
			else handValue1=4*0x100000 + (maxMeldRank+1)*0x10000 + (highCard[0]+1)*0x1000 + (highCard[1]+1)*0x100;
			break;
		case 2:
			if (secondPairRank!==0) handValue1=3*0x100000 + (maxMeldRank+1)*0x10000 + (secondPairRank+1)*0x1000+ (highCard[0]+1)*0x100 ;
			else handValue1=2*0x100000 + (maxMeldRank+1)*0x10000 + (highCard[0]+1)*0x1000 + (highCard[1]+1)*0x100 + (highCard[2]+1)*0x10;
			break;
		case 1:
			handValue1=1*0x100000 + (highCard[0]+1)*0x10000 + (highCard[1]+1)*0x1000 + (highCard[2]+1)*0x100 + (highCard[3]+1)*0x10 +(highCard[4]+1);
			break;
	}
	//check for flush
	flushSuit=-1;
	for (i=0;i<4;i++){
		if (suits[i]>=5) flushSuit=i;
	}
	if (flushSuit>=0){
		// check for straight flush and evaluate
		order[(flushSuit+1)*13]=order[flushSuit*13];
		count=0;
		for (i=(flushSuit+1)*13;i>=flushSuit*13;i--){
			if (order[i]>0) count++;
			else count=0;
			if (count==5){
				handValue2 = 9*0x100000 + (i-flushSuit*13+5)*0x10000;
				break;
			}
		}
		if (handValue2===0){
			//evaluate flush
			count=0;
			for (i=(flushSuit+1)*13;i>=flushSuit*13;i--){
				if (order[i]>0){
					flushCard[count]=i-flushSuit*13;
					count++;
				}
			}
			handValue2 = 6*0x100000 + (flushCard[0]+1)*0x10000 + (flushCard[1]+1)*0x1000 + (flushCard[2]+1)*0x100 + (flushCard[3]+1)*0x10 + (flushCard[4]+1) ;
		}
	} else {
		//check for straight
		count=0;
		for (i=13;i>=0;i--){
			if (ranks[i]>0) count++;
			else count=0;
			if (count==5) {
				handValue2=5*0x100000 + (i+5)*0x10000;
				break;
			}
		}
	}
	return Math.max(handValue1, handValue2);
}

// Chance of each hand winning from the board so far. hands: [['As','Kd'], ...]; board: 0, 3 or 4 card strings.
// A 3 or 4 card board is run out with every possible remaining card; an empty board with 5000 random runouts.
// A tie gives each tied hand an equal share of that runout. Returns probabilities in the order of hands.
function winEstimator(hands, board){
	const toNum = c => "shdc".indexOf(c[1]) * 13 + "A23456789TJQK".indexOf(c[0]);
	const holes = hands.map(h => h.map(toNum));
	const known = board.map(toNum);
	const used = new Set([...known, ...holes.flat()]);
	const remaining = [];
	for (let n = 0; n < 52; n++) if (!used.has(n)) remaining.push(n);

	const wins = hands.map(() => 0);
	let runouts = 0;
	const score = extra => {
		const full = known.concat(extra);
		const values = holes.map(h => handValue7(full.concat(h)));
		const best = Math.max(...values);
		const winners = values.filter(v => v === best).length;
		values.forEach((v, i) => { if (v === best) wins[i] += 1 / winners; });
		runouts++;
	};

	const need = 5 - known.length;
	if (need === 1) {
		for (const a of remaining) score([a]);
	}
	else if (need === 2) {
		for (let a = 0; a < remaining.length; a++)
			for (let b = a + 1; b < remaining.length; b++) score([remaining[a], remaining[b]]);
	}
	else if (need > 0) {
		// random runouts: a partial Fisher-Yates shuffle picks `need` cards each trial
		const deck = remaining.slice();
		for (let t = 0; t < 5000; t++) {
			for (let i = 0; i < need; i++) {
				const j = i + Math.floor(Math.random() * (deck.length - i));
				[deck[i], deck[j]] = [deck[j], deck[i]];
			}
			score(deck.slice(0, need));
		}
	}
	else score([]);

	return wins.map(w => w / runouts);
}

export class STTServer extends DurableObject {
	// Keeps track of all WebSocket connections
	sessions;

	constructor(ctx, env) {
		super(ctx, env);
		// Rebuild the session map from sockets the runtime kept open while this object hibernated.
		// Each socket carries its { id, name, seat } as a serialized attachment.
		this.sessions = new Map();
		for (const ws of this.ctx.getWebSockets()) {
			const info = ws.deserializeAttachment();
			if (info) this.sessions.set(ws, info);
		}

		// Restore the persisted tournament, or start a new one if there is none.
		// ctx.storage.kv is the synchronous KV API of SQLite-backed Durable Objects.
		const saved = this.ctx.storage.kv.get("state");
		if (saved) {
			this.state = saved;
			this.reseatSessions();   // connected flags follow the sockets still open (e.g. after waking from hibernation)
			// state saved before side-pot fields were stored: fill them in
			if (!this.state.allInSidePot) this.state.pot = this.calculateSidePots();
			// restored while waiting for a player but with no alarm pending (e.g. saved by older code
			// or a restart): start their turn timer, otherwise that turn never times out
			ctx.blockConcurrencyWhile(async () => {
				if (this.state.turn > 0 && !this.state.startNewHand && (await ctx.storage.getAlarm()) == null) this.startTurnTimer();
			});
		} else {
			this.newTournament();
		}
	}

	// Write the whole state to Durable Object storage. Outgoing messages are held
	// by the output gate until the write is durable, so no await is needed.
	save() {
		this.ctx.storage.kv.put("state", this.state);
	}

	newTournament() {
		this.state = {
			// tournament
			tournamentNo: 1, 
			level: 0,                       // level in force for the current hand; only changes in newHand()
			startTime: Date.now(),          // tournament start (epoch ms)
			levelMs: 5 * 60 * 1000,         // length of a level
			breaks: [{ beforeLevel: 5, ms: 5 * 60 * 1000 }],   // 5 min break before level index 5 (level 6)
			onBreak: false,                 // true while the table is paused for a break
			connected: [0,0,0,0],
			sb:   [15,25,35, 50, 75,100,125,150,200,250,300,350, 500],
			bb:   [30,50,70,100,150,200,250,300,400,500,600,700,1000],
			ante: [ 4, 6, 9, 12, 20, 25, 30, 40, 50, 65, 80, 90, 130],
			startingPlayers: ['Dave', 'Chris', 'Andy', 'Nick'],

			// hand
			handNo: 0, 
			dealer: 0,   // seat number holding the D button
			turn: 0,     // seat number to act (red arrow); 0 = no arrow
			sbseat: 0,
			bbseat: 0,
			roundNo: 0,

            fullboard: [],
            evaluation: [],
            profile: [],
            profileSuit: [],
            mask: [],			

			board: [],

			pot: [0],
			potLevel: [0],
			activeSidePot: 0,              // index of the top pot (contested by players not all-in)
			allInSidePot: [0, 0, 0, 0],    // per seat: last pot index an all-in seat can win
			collected: [0, 0, 0, 0],       // per seat: chips won (or returned) this hand; reset in newHand
			bth: [0,0,0,0],
			btr: [0,0,0,0],

			lastFullBet: 0,
			atc: 0,
			isLiveBlind: false,
			bettingOpen: true,

			noMoreMoney: false,
			onTheirBacks: false,
			handComplete: false,
			startNewHand: false,
			warned: false,                 // the player on turn has had the "10 seconds to act" warning
			
			playerCount: 0,

			// per-seat data, indexed by seat number - 1
			status: ['active','active','active','active'],
			message: ['', '', '', ''],   // chat log per seat; cleared on every new tournament
			players: [],
			chips: [3000, 3000, 3000, 3000],
			cards: [[], [], [], []],   // [] = no cards shown
			faceUp: [false, false, false, false],   // per seat: hole cards shown to everyone
			actions: ['', '', '', ''],          // 'Check', 'Fold', ...
			hasActed: [],
			controls: []
                
		};

		const players = this.state.startingPlayers.slice();
		for (let i = 0; i < players.length; i++) {
			const j = i + Math.floor(Math.random() * (players.length - i));
			[players[i], players[j]] = [players[j], players[i]];
		}
		this.state.players = players;
		this.reseatSessions();   // open sockets follow their player to the new seat

		this.newHand();
		this.save();
	}

	createDeal = function(){

		var	playerCard = [],
			board = [],
			evaluation = [],
			profile = [],
			profileSuit = [],
			mask =[];

		// var random = function(depth){
		// 	var i,rand;
		// 	rand = [];
		// 	for(i=0; i<depth; i++){
		// 		rand[i] = Math.random();
		// 	}
		// 	return rand;
		// };

		var random = function(depth){
			// Workers has Web Crypto, not node's crypto.randomBytes
			var buf = crypto.getRandomValues(new Uint32Array(depth)), i, rand=[];
			for(i=0; i<depth; i++){
				rand[i] = buf[i] / 4294967296;   // [0,1)
			}
			return rand;
		};        

		var shuffle = function(depth) {
			var i, deck;
			deck = [];
			for (i = 0; i < 52; i++) {
				deck[i] = i;
			}

			var rand = random(depth)

			var t,j;
			for (i = 0; i < depth; i++) {
					// swap card at offset i with randomly chosen card from offset i
					// to end of deck
					j = i + Math.floor(rand[i] * (52 - i));
					t = deck[j];
					deck[j] = deck[i];
					deck[i] = t;
			}
			deck.length=depth;
			return deck;
		};

		var Card = function(cardNumber){
			this.cardSuit = Math.floor(cardNumber/13);
			this.cardRank = cardNumber%13;
			this.toString = function(){ return ["A","2","3","4","5","6","7","8","9","T","J","Q","K"][this.cardRank]+["s","h","d","c"][this.cardSuit]; };
		};

		var deal = () => {   // arrow fn so `this` is the Durable Object
			var player, card, i;
			i=0;
			var deck = shuffle(13)
			for (player=0; player<4; player++){
				playerCard[player] = [];
				for (card=0; card<2; card++){
					playerCard [player][card]= new Card(deck[i++]);
				}
			}
			for (card=0; card<5; card++) {
				board[card]= new Card(deck[i++]);
			}
			evaluate();
			for (var i = 0; i < board.length; i++) {
				board[i] = board[i].toString();
			}
			for (i = 0; i < 4; i++) {
				playerCard[i][0] = playerCard[i][0].toString();
				playerCard[i][1] = playerCard[i][1].toString();
			}
			this.state.cards = playerCard;
			this.state.fullboard = board;
			this.state.evaluation = evaluation;
			this.state.profile = profile;
			this.state.profileSuit = profileSuit;
			this.state.mask = mask;
		};

		var evaluate = function(){
			var player, card, i, j, cardCount, handValue1, handValue2, hand, suits, ranks, order, highCard, flushCard, flushSuit, count, straightRank, maxMeld, maxMeldRank, secondPairRank ;
			for (player=0;player<4;player++){
				hand=[];
				suits=[];
				ranks=[];
				order=[];
				highCard=[];
				flushCard=[];


				hand[0]=board[0];
				hand[1]=board[1];
				hand[2]=board[2];
				hand[3]=board[3];
				hand[4]=board[4];
				hand[5]=playerCard[player][0];
				hand[6]=playerCard[player][1];

				suits = [0,0,0,0];
				for (i=0;i<14;i++){ranks[i]=0;}
				for (i=0;i<53;i++){order[i]=0;}
				for (i=0;i< 7;i++){highCard[i]=0;}
				for (i=0;i<13;i++){flushCard[i]=0;}

				for (card=0; card<7; card++){
					suits[hand[card].cardSuit]++;
					ranks[hand[card].cardRank]++;
					order[(hand[card].cardSuit*13)+(hand[card].cardRank)]++;
				}
				ranks[13]=ranks[0];

				maxMeld=1;
				maxMeldRank=0;
				secondPairRank=0;

				//find the biggest meld e.g.fours,trips,a pair or no pair
				for (i=13;i>0;i--){
					if (ranks[i]>maxMeld) {
						maxMeld=ranks[i];
						maxMeldRank=i;
					}
				}
				//for pairs or trips find if there is a second pair
				if (maxMeld==2 || maxMeld==3){
					for (i=13;i>0;i--){
						if (ranks[i]>1 && i!=maxMeldRank){
							secondPairRank=i;
							break;
						}
					}
				}
				//make a list of high cards of rank different from maxMeld and secondPair
				cardCount=0;
				for (i=13;i>0;i--){
					if (ranks[i]>0 && i!=maxMeldRank && i!=secondPairRank) {
						highCard[cardCount]=i;
						cardCount++;
					}
				}
				//assign values for fours,full house,trips,two pairs,pairs and no pair
				handValue1=0;
				handValue2=0;
				var handProfile1=[], handProfile2=[], straightFlushRank;
				switch (maxMeld) {
					case 4:
						handValue1=8*0x100000 + (maxMeldRank+1)*0x10000 + (highCard[0]+1)*0x1000 ;
						handProfile1=[maxMeldRank,maxMeldRank,maxMeldRank,maxMeldRank,highCard[0]];
						break;
					case 3:
						if (secondPairRank!==0) {
							handValue1=7*0x100000 + (maxMeldRank+1)*0x10000 + (secondPairRank+1)*0x1000 ;
							handProfile1=[maxMeldRank,maxMeldRank,maxMeldRank,secondPairRank,secondPairRank];
						}
						else {
							handValue1=4*0x100000 + (maxMeldRank+1)*0x10000 + (highCard[0]+1)*0x1000 + (highCard[1]+1)*0x100;
							handProfile1=[maxMeldRank,maxMeldRank,maxMeldRank,highCard[0],highCard[1]];
						}
						break;
					case 2:
						if (secondPairRank!==0) {
							handValue1=3*0x100000 + (maxMeldRank+1)*0x10000 + (secondPairRank+1)*0x1000+ (highCard[0]+1)*0x100 ;
							handProfile1=[maxMeldRank,maxMeldRank,secondPairRank,secondPairRank,highCard[0]];
						}
						else {
							handValue1=2*0x100000 + (maxMeldRank+1)*0x10000 + (highCard[0]+1)*0x1000 + (highCard[1]+1)*0x100 + (highCard[2]+1)*0x10;
							handProfile1=[maxMeldRank,maxMeldRank,highCard[0],highCard[1],highCard[2]];
						}
						break;
					case 1:
						handValue1=1*0x100000 + (highCard[0]+1)*0x10000 + (highCard[1]+1)*0x1000 + (highCard[2]+1)*0x100 + (highCard[3]+1)*0x10 +(highCard[4]+1);
						handProfile1=[highCard[0],highCard[1],highCard[2],highCard[3],highCard[4]];
						break;
				}
				//check for flush
				flushSuit=-1;
				for (i=0;i<4;i++){
					if (suits[i]>=5){
						flushSuit=i;
					}
				}
				if (flushSuit>=0){
					// check for straight flush and evaluate
					order[(flushSuit+1)*13]=order[flushSuit*13];
					count=0;
					for (i=(flushSuit+1)*13;i>=flushSuit*13;i--){
						if (order[i]>0)
							count++;
						else
							count=0;
						if (count==5){
							handValue2 = 9*0x100000 + (i-flushSuit*13+5)*0x10000;
							straightFlushRank=i-flushSuit*13+5;
							handProfile2 = [straightFlushRank-1,straightFlushRank-2,straightFlushRank-3,straightFlushRank-4,straightFlushRank-5];
							break;
						}
					}
					if (handValue2===0){
						//evaluate flush
						count=0;
						for (i=(flushSuit+1)*13;i>=flushSuit*13;i--){
							if (order[i]>0){
								flushCard[count]=i-flushSuit*13;
								count++;
							}
						}
						handValue2 = 6*0x100000 + (flushCard[0]+1)*0x10000 + (flushCard[1]+1)*0x1000 + (flushCard[2]+1)*0x100 + (flushCard[3]+1)*0x10 + (flushCard[4]+1) ;
						handProfile2 = [flushCard[0],flushCard[1],flushCard[2],flushCard[3],flushCard[4]];
					}
				} else {
					//check for straight
					count=0;
					straightRank=0;
					for (i=13;i>=0;i--){
						if(ranks[i]>0)
							count++;
						else
							count=0;
						if (count==5) {
							straightRank=i+5;
							handValue2=5*0x100000 +straightRank*0x10000;
							handProfile2 = [straightRank-1,straightRank-2,straightRank-3,straightRank-4,straightRank-5];
							break;
						}
					}
				}
				if (handValue1>handValue2){
					evaluation[player]=handValue1;
					profile[player]=handProfile1;
					profileSuit[player]=-1;
				}
				else {
					evaluation[player]=handValue2;
					profile[player]=handProfile2;
					profileSuit[player]=flushSuit;
				}
				mask[player]=[0,0,0,0,0,0,0];

				for (i=0;i<5;i++){
					if (profile[player][i]==13) profile[player][i]=0;
					for (j=0;j<7;j++){
						if (mask[player][j]===0) {
							if (profileSuit[player]==-1){
								if (hand[j].cardRank==profile[player][i]){
									mask[player][j]=1;
									break;
								}
							}
							else {
								if (hand[j].cardRank==profile[player][i] && hand[j].cardSuit==profileSuit[player]){
									mask[player][j]=1;
									break;
								}
							}
						}
					}
				}
			}
		};

		deal();

	};	

	// Epoch ms when level index L starts: L levels plus every break that comes before it.
	levelStart = function(L){
		const s = this.state;
		const breakMs = (s.breaks ?? []).filter(b => b.beforeLevel <= L).reduce((t, b) => t + b.ms, 0);
		return s.startTime + L * s.levelMs + breakMs;
	}

	// Tournament clock at time `now`:
	//   level        - blind level index in force (on a break: the level before it)
	//   onBreak      - true between a break's start and end
	//   breakEndsAt  - when the current break ends (on a break only)
	//   nextChangeAt - when the next level or break starts; the client counts down to this
	clock = function(now = Date.now()){
		const s = this.state, maxLevel = s.sb.length - 1;
		for (const b of s.breaks ?? []) {
			const end = this.levelStart(b.beforeLevel), start = end - b.ms;
			if (now >= start && now < end) {
				return { level: Math.min(b.beforeLevel - 1, maxLevel), onBreak: true, breakEndsAt: end, nextChangeAt: end };
			}
		}
		let level = 0;
		while (level < maxLevel && this.levelStart(level + 1) <= now) level++;
		// the next change is the next level, or a break if one starts sooner
		let nextChangeAt = this.levelStart(level + 1);
		for (const b of s.breaks ?? []) {
			const start = this.levelStart(b.beforeLevel) - b.ms;
			if (start > now && start < nextChangeAt) nextChangeAt = start;
		}
		return { level, onBreak: false, nextChangeAt };
	}

	newHand =  function(){
		// players with no chips left are out of the tournament; everyone else starts the hand active
		const s = this.state;
		s.status = s.status.map((st, i) => (st == 'out' || s.chips[i] <= 0) ? 'out' : 'active');
		s.startNewHand = false;

		// tournament over: don't deal (no seat could post the blinds)
		if (s.status.filter(st => st === 'active').length < 2) {
			const winner = s.status.indexOf('active');
			s.turn = 0;
			s.controls = [];
			s.handComplete = true;
			if (winner >= 0) {
				const line = `\nDealer: ${s.players[winner]} wins tournament ${s.tournamentNo}!`;
				s.message = s.message.map(m => (m || '') + line);
			}
			return;
		}

		this.state.handNo++;
		this.state.roundNo = 1;
		this.state.bettingOpen = true;
		this.state.handComplete = false;
		this.state.noMoreMoney = false;
		this.state.onTheirBacks = false;
		this.state.startNewHand = false;
		this.createDeal();
		s.cards = s.cards.map((c, i) => s.status[i] == 'out' ? [] : c);   // no cards for players who are out

		this.state.playerCount = this.state.status.filter(s => s === 'active').length;

		// blinds only go up at the start of a hand, so the level is updated here and nowhere else
		this.state.level = this.clock().level;
		// clear last hand's betting state
		const n = this.state.status.length;
		this.state.board = [];
		this.state.pot = [0];
		this.state.atc = 0;
		this.state.bth = Array(n).fill(0);
		this.state.btr = Array(n).fill(0);
		this.state.hasActed = Array(n).fill(false);
		this.state.lastFullBet = 0;
		this.state.collected = Array(n).fill(0);
		this.state.faceUp = Array(n).fill(false);
		this.state.actions = Array(n).fill('');

		this.state.dealer = this.nextButton(this.state.dealer);
		this.payAnte();
		this.payBlinds();
		this.newTurn();

	}

	newTurn = function(){
		const s = this.state;
		s.turn = this.nextTurn(s.turn == 0 ? s.dealer : s.turn);
		s.pot = this.calculateSidePots();

		if (s.turn != 0) {                       // someone still to act in this betting round
			s.controls = this.setControls();
			s.actions[s.turn-1] = '';
			this.startTurnTimer();
		}
		else {		                             // The betting round is over.
			s.controls = [];

			// Pause so players see the end of the round, then alarm() deals the next street.
			// A DO has a single alarm and setAlarm replaces it, so there's no need to check getAlarm()
			// (which is async anyway). Like put(), the write is held by the output gate, so no await.
			this.ctx.storage.setAlarm(Date.now() + 1000);
		}
	}

	// A new turn: TURN_MS until the warning. setAlarm replaces any earlier alarm, so acting in time
	// (betAction -> newTurn) always cancels the previous player's timeout.
	startTurnTimer = function(){
		this.state.warned = false;
		this.ctx.storage.setAlarm(Date.now() + TURN_MS);
	}

	async alarm() {
		const s = this.state;

		// Waiting for the player on turn: first warn them, then act for them
		if (s.turn > 0 && !s.startNewHand) {
			if (!s.warned) {
				s.warned = true;   // the client plays snd78.wav when it sees warn
				s.message[s.turn-1] = (s.message[s.turn-1] || '') + '\nDealer: You have ' + WARN_MS / 1000 + ' seconds to act';
				this.ctx.storage.setAlarm(Date.now() + WARN_MS);
			}
			else {
				// out of time: Check if possible, otherwise Fold (betAction -> newTurn starts the next timer)
				this.betAction(s.turn, { action: s.controls.includes('Check') ? 'Check' : 'Fold' });
			}
		}
		else if (this.state.startNewHand) {
			const c = this.clock();
			if (c.onBreak) {
				// don't deal during a break; this alarm fires again when it ends (startNewHand stays true)
				if (!this.state.onBreak) {
					this.state.onBreak = true;
					const s = this.state, next = Math.min(c.level + 1, s.sb.length - 1);
					const mins = Math.round((c.breakEndsAt - Date.now()) / 60000);
					const line = `\nDealer: ${mins} minute break. Play resumes at level ${next + 1} (${s.sb[next]}/${s.bb[next]}).`;
					s.message = s.message.map(m => (m || '') + line);
				}
				this.ctx.storage.setAlarm(c.breakEndsAt);
			}
			else {
				this.state.onBreak = false;
				this.newHand();
			}
		}
		else if (this.state.handComplete) {
			this.sendAdjust();
			this.payOff();
			this.state.startNewHand = true;
			this.ctx.storage.setAlarm(Date.now() + 5000);
		}
		// Everyone left is all-in (or only one player has chips): no more betting,
		// so turn the cards over and run out the rest of the board using calls newRound.	
		else if (this.state.noMoreMoney && !this.state.onTheirBacks) {
			this.sendAdjust();
			this.showDown();   // cards face up; the board is still dealt a street at a time below
			this.state.onTheirBacks = true;
			this.announceOdds();
			this.ctx.storage.setAlarm(Date.now() + 1000);
		}		
		else if (this.state.roundNo >= 4) {
			this.showDown();   // river showdown
			this.payOff();
			this.state.startNewHand = true;
			this.ctx.storage.setAlarm(Date.now() + 10000);
		}		
		else {
			this.newRound();
			if (this.state.onTheirBacks) this.announceOdds();
			// Cards on their backs: nobody can bet, so newTurn will never set the next alarm.
			// Keep dealing a street per second until roundNo reaches 4 and the branch above pays out.
			if (this.state.onTheirBacks) this.ctx.storage.setAlarm(Date.now() + 1000);
		}

		this.save();
		this.broadcast();
	}

	newRound = function() {
		const n = this.state.status.length;
		const board = this.state.board;
		this.state.roundNo++;

		// reset the betting for the new round before working out who acts first
		this.state.atc = 0;
		this.state.btr = Array(n).fill(0);
		this.state.lastFullBet = 0;
		this.state.hasActed = Array(n).fill(false);
		this.state.bettingOpen = true;
		this.state.actions = Array(n).fill('');

		if (board.length == 0) {
			board[0] = this.state.fullboard[0];
			board[1] = this.state.fullboard[1];
			board[2] = this.state.fullboard[2];
		}
		else if (board.length == 3) {
			board[3] = this.state.fullboard[3];
		}
		else if (board.length == 4) {
			board[4] = this.state.fullboard[4];
		}

		this.state.turn = this.nextTurn(this.state.dealer);
		this.state.pot = this.calculateSidePots();
		this.state.controls = this.setControls();
		if (this.state.turn > 0) this.startTurnTimer();

	}

	nextButton =  function(dealer){
		if (dealer == 0) return 1;
		return this.nextTurn(dealer);
	}

	nextTurn = function(lastTurn){
		var	i, j, countActive=0, countAllIn=0, next;

		this.state.status.forEach(function(status){
			if (status==='allin'){
				countAllIn++;
			} else if (status==='active'){
				countActive++;
			}
		});

		if (countActive+countAllIn===1){
			this.state.handComplete=true;
			return 0;
		}

		if (countActive<=1){
			this.state.noMoreMoney=true;
		}

		next = 0;
		// i is a status index (0-3), starting at the seat after lastTurn and wrapping round
		for (i=lastTurn%4,j=0;j<4;i=(i+1)%4,j++) {
			if (this.state.status[i] == 'active'){
				next=i+1;
				break;
			}
		}

		// haven't found anybody
		if (next===0){
			return 0;
		}

		// Adjust the bet level in case BB is all-in for less than full blind and everyone has folded (or gone all in for 1) to SB
		// Preflop the bet level is at least a full big blind, even if the BB posted short;
		// after the flop it is just the biggest bet so far (0 until someone bets).
		if (next==this.state.sbseat || this.state.roundNo !== 1){
			this.state.bettingLevel = Math.max(...this.state.btr);
		}
		else {
			this.state.bettingLevel = Math.max(...this.state.btr, this.state.bb[this.state.level]);
		}

		// this.state.bettingLevel is the table bet level; atc is what this seat still owes
		this.state.atc = this.state.bettingLevel - this.state.btr[next-1];
		this.state.isLiveBlind = ((this.state.roundNo===1) && (this.state.hasActed[next-1]!==true) && (this.state.atc===0));

		// Stop round if player has paid up and is only player remaining or has acted
		if (this.state.atc===0 && (countActive===1 || this.state.hasActed[next-1])){
			return 0;
		}

		// A player who has already acted may re-raise only if what they now owe is at least a full raise;
		// a short all-in (less than a full raise) since they acted lets them call or fold only.
		this.state.bettingOpen = !(this.state.hasActed[next-1] && this.state.atc < this.state.lastFullBet);

		return next;
	};

	// every player still in the tournament antes; a short stack puts in what it has and is all-in
	payAnte = function(){
		const ante = this.state.ante[this.state.level];
		this.state.status.forEach((status, i) => {
			if (status == 'out') return;
			const paid = Math.min(ante, this.state.chips[i]);
			this.state.chips[i] -= paid;
			if (this.state.chips[i] == 0) this.state.status[i] = 'allin';
			this.state.bth[i] += paid;   // antes count toward the pot (bth) but not the bet to call (btr)
		});
	}

	payBlinds = function(){ 
		// seats are numbered from 1; chips, bth, btr and actions are indexed by seat - 1
		const sb = this.state.sb[this.state.level];
		const bb = this.state.bb[this.state.level];
		this.state.lastFullBet = bb;   // preflop the big blind is the opening bet, so the minimum raise is a big blind

		if (this.state.playerCount == 2){
			this.state.turn = this.nextTurn(this.state.dealer);
			this.state.bbseat = this.state.turn;
			this.postBlind(this.state.turn, bb);

			this.state.turn = this.nextTurn(this.state.turn);
			this.state.sbseat = this.state.turn;
			this.postBlind(this.state.turn, sb);

			this.state.atc = bb - sb;
			// newTurn() moves on from the big blind, so the dealer/small blind acts first preflop
			// (after the flop newRound starts from the dealer, so the big blind acts first)
			this.state.turn = this.state.bbseat;
		}
		else {
			this.state.turn = this.nextTurn(this.state.dealer);
			this.state.sbseat = this.state.turn;
			this.postBlind(this.state.turn, sb);

			this.state.turn = this.nextTurn(this.state.turn);
			this.state.bbseat = this.state.turn;
			this.postBlind(this.state.turn, bb);

			this.state.atc = bb;
		}
		

	}

	postBlind = function(seat, amount){
		const i = seat - 1;
		const paid = Math.min(amount, this.state.chips[i]);   // short stack posts what it has
		this.state.chips[i] -= paid;
		if (this.state.chips[i] == 0) this.state.status[i] = 'allin';
		this.state.actions[i] = 'Blind ' + paid;
		this.state.bth[i] += paid;   // add to any ante already paid
		this.state.btr[i] += paid;
	}

	// move chips from a stack into the pot; raises the bet level if this goes above it
	putIn = function(i, amount){
		const paid = Math.min(amount, this.state.chips[i]);
		this.state.chips[i] -= paid;
		if (this.state.chips[i] == 0) this.state.status[i] = 'allin';
		this.state.bth[i] += paid;
		this.state.btr[i] += paid;
		return paid;   // nextTurn works out the new bet level and the next seat's atc
	}

	// Fold, Call, Check, Raise*, Bet* and AllIn for the player on turn.
	// A raise is "call first, then raise by X"; X comes from the same pot sum setControls uses.
	// The action must be one of the buttons currently offered, so setControls' rules are enforced here too.
	betAction = function(seat, msg){
		const s = this.state, i = seat - 1, name = String(msg.action);
		if (seat < 1 || seat !== s.turn || s.status[i] != 'active') return;
		if (!s.controls.some(c => c.split(' ')[0] === name)) return;

		if (name == 'Fold') {
			s.status[i] = 'folded';
			s.cards[i] = [];
			s.actions[i] = 'Fold';
			s.hasActed[i] = true;
			this.newTurn();   // next seat, pots and controls
			return;
		}

		const reject = text => { s.message[i] = (s.message[i] || '') + '\nDealer: ' + text; };
		const call = Math.min(s.atc, s.chips[i]);              // a short stack calls all-in
		const left = s.chips[i] - call;                        // chips remaining after calling
		const pot = s.pot.reduce((a, b) => a + b, 0) + call;   // pot after the call
		const bb = s.bb[s.level];
		const min = this.minExtra();                           // minimum bet/raise before this action

		let extra;                                             // amount on top of the call
		switch (name) {
			case 'Call': case 'Check': extra = 0; break;
			case 'Raise2BB':                      extra = 2 * bb; break;
			case 'RaiseHalfPot': case 'BetHalfPot': extra = Math.floor(pot / 2); break;
			case 'RaisePot': case 'BetPot':       extra = pot; break;
			case 'AllIn':                         extra = left; break;
			case 'Raise': case 'Bet': {
				extra = Number(msg.amount);
				if (!Number.isInteger(extra) || extra < 1) return reject('Enter a whole number of chips.');
				if (extra < min && extra < left) return reject('Minimum ' + name.toLowerCase() + ' is ' + min + '.');
				break;
			}
			default: return;
		}
		extra = Math.min(extra, left);                         // more than you have = all-in

		this.putIn(i, call + extra);
		if (extra >= min) s.lastFullBet = extra;               // a full bet/raise sets the next minimum raise; a short all-in doesn't

		if (name == 'Check') s.actions[i] = 'Check';
		else if (name == 'Call') s.actions[i] = 'Call';
		else {
			// AllIn is a raise if there was something to call, otherwise a bet
			// (or if this is the big blind's live option, where the blind is the bet)
			const isRaise = name.startsWith('Raise') || (name == 'AllIn' && (call > 0 || s.isLiveBlind));
			s.actions[i] = (isRaise ? 'Raise ' : 'Bet ') + extra;
		}

		s.hasActed[i] = true;   // nextTurn ends the round once everyone has acted and paid up
		this.newTurn();
	}

	// Buttons for the player on turn. A raise is "call first, then raise by a
	// pot-based amount": the pot used is the current pot plus the call.
	// Buttons whose amount would use up (or exceed) the remaining chips are
	// dropped, since AllIn covers them.
	// Smallest amount the player on turn may bet or raise (on top of any call), unless going all-in:
	// a bet is at least the big blind; a raise is at least the last full bet/raise this round (and a big blind).
	minExtra = function(){
		const s = this.state, i = s.turn - 1, bb = s.bb[s.level];
		const facingBet = Math.min(s.atc, s.chips[i] ?? 0) > 0 || s.isLiveBlind;
		return facingBet ? Math.max(s.lastFullBet, bb) : bb;
	}

	setControls = function(){
		const s = this.state, i = s.turn - 1;
		if (i < 0) return [];                                 // nobody to act
		const chips = s.chips[i];
		const call = Math.min(s.atc, chips);                  // a short stack calls all-in
		const left = chips - call;                            // chips remaining after calling
		const pot = s.pot.reduce((a, b) => a + b, 0) + call;  // pot after the call
		const bb = s.bb[s.level];
		const min = this.minExtra();
		const fits = amount => amount >= min && amount < left;   // at least the minimum, and not all the chips (that's AllIn)
		const controls = [];

		// Raise options: used when facing a bet, and for the big blind's live option
		// preflop (nothing to call, but the blind counts as the bet, so it is a raise).
		const raises = () => {
			if (!s.bettingOpen || left <= 0) return;          // short all-in reopened nothing: call or fold only
			if (s.board.length == 0) { if (fits(2 * bb)) controls.push('Raise2BB'); }
			else if (fits(Math.floor(pot / 2))) controls.push('RaiseHalfPot');
			if (fits(pot)) controls.push('RaisePot');
			controls.push('AllIn');
			if (left > min) controls.push('Raise');   // any amount from the minimum up to all-in
		};

		if (call > 0) {
			controls.push('Fold', 'Call ' + call);
			raises();
		}
		else if (s.isLiveBlind) {
			controls.push('Check');
			raises();
		}
		else {
			controls.push('Check');
			if (chips > 0) {
				if (fits(Math.floor(pot / 2))) controls.push('BetHalfPot');
				if (fits(pot)) controls.push('BetPot');
				controls.push('AllIn');
				if (chips > min) controls.push('Bet');   // any amount from a big blind up to all-in
			}
		}
		return controls;
	}

	calculateSidePots = function() {
        var allInAmount =0,
                i,
                nextAllIn,
                nextAllInAmount,
                sidePot,
                activeSidePot = 0;

        const pot = [0,0,0,0,0,0];
        const potLevel = [0,0,0,0,0,0];
        const allInSidePot = Array(4).fill(0);

        var betThisHand = this.state.bth
        var chips = this.state.chips       

        for (sidePot=0; true ;sidePot++){



            nextAllIn =99;
            nextAllInAmount =9999999;

            //find the next all-in level and amount
            for (i=0;i<4;i++) {
                if (chips[i] === 0 && betThisHand[i] > allInAmount	&& betThisHand[i] < nextAllInAmount) {
                    nextAllIn = i+1;
                    nextAllInAmount = betThisHand[i];
                }
            }

            potLevel[sidePot]=allInAmount;

            //compute the value of sidepot for this level
            for (i=0;i<4;i++) {
                // if (seat[i].player){
                    if (betThisHand[i] > nextAllInAmount){
                        pot[sidePot]+= (nextAllInAmount-allInAmount);
                    } else if (betThisHand[i] >= allInAmount){
                        pot[sidePot]+= (betThisHand[i]-allInAmount);
                    }
                // }
            }
            //record the seatno contending for this sidepot only
            for (i=0;i<4;i++) {
                // if (seat[i].player){
                    if (betThisHand[i]==nextAllInAmount){
                        allInSidePot[i]=sidePot;
                    }
                // }
            }
            activeSidePot=sidePot;
            if (nextAllIn==99) break;
            allInAmount = nextAllInAmount;
        }

        // kept in state for getWinners (and saved with the rest of the hand)
        this.state.activeSidePot = activeSidePot;
        this.state.allInSidePot = allInSidePot;

        return pot.slice(0, activeSidePot + 1);   // drop unused side pots

    };

	// Return the uncalled part of the biggest bet: when the top bettor put in more than anyone else
	// could or did match (everyone folded to a raise, or an all-in bigger than every caller's stack),
	// the excess goes back to them before the pots are worked out.
	sendAdjust = function() {
		const s = this.state, bth = s.bth;
		let top = 0;
		for (let i = 1; i < bth.length; i++) if (bth[i] > bth[top]) top = i;
		const second = Math.max(0, ...bth.filter((_, i) => i !== top));
		const refund = bth[top] - second;
		if (refund > 0) {
			s.chips[top] += refund;
			bth[top] -= refund;
			s.btr[top] = Math.max(0, s.btr[top] - refund);
			// an all-in that got chips back isn't all-in any more; left as 'allin' the pot code would only
			// let it win the pots below its (now non-existent) all-in level, and side pots it should win go unpaid
			if (s.status[top] === 'allin') s.status[top] = 'active';
		}
		s.pot = this.calculateSidePots();
	};

	showDown = function() {
		this.state.faceUp = this.state.status.map(s => s === 'active' || s === 'allin');
	};

	// With the cards on their backs and the board not complete, the dealer tells everyone each hand's chance of winning
	announceOdds = function() {
		const s = this.state;
		if (s.board.length >= 5) return;
		const seats = [];
		s.status.forEach((st, i) => { if (st === 'active' || st === 'allin') seats.push(i); });
		if (seats.length < 2) return;
		const odds = winEstimator(seats.map(i => s.cards[i]), s.board);
		const line = '\nDealer: ' + ['Preflop ','','','Flop ','Turn '][s.board.length] + seats.map((seat, k) => `${s.players[seat]} ${Math.round(odds[k] * 100)}%`).join(', ');
		s.message = s.message.map(m => (m || '') + line);
	};

	splitPot = function(pW){
		var i;
		var potChips=pW.potNo.map(i => this.state.pot[i]).reduce((a,b) => a+b, 0);
		var share=Math.floor(potChips/pW.seat.length);
		var remainder=potChips%pW.seat.length;

		pW.seat.forEach((s,i) => {   // arrow fn so `this` is the Durable Object
			this.state.chips[s]+=(share+((i<remainder)?1:0));
			this.state.collected[s]+=(share+((i<remainder)?1:0));
		});
	};

	// value is the evaluator's hex code: 0xTabcde where T is the hand type (9 = straight flush ... 1 = high card)
	// and a..e are card values 2..14 (14 = ace; 5 is the top of a 5-high straight) in order of importance
	handDescription = function(value){
		const v = n => Math.floor(value / 16 ** n) % 16;          // hex digit n (0 = rightmost)
		const r = n => ['', '', '2','3','4','5','6','7','8','9','10','J','Q','K','A'][v(n)] || '?';
		const rs = n => r(n) + 's';                                // plural, e.g. "As", "8s"
		switch (v(5)) {
			case 9: return v(4) == 14 ? 'a royal flush' : `a straight flush ${r(4)}-high`;
			case 8: return `four ${rs(4)}`;
			case 7: return `a full house ${rs(4)} over ${rs(3)}`;
			case 6: return `a flush ${r(4)}-high`;
			case 5: return `a straight ${r(4)}-high`;
			case 4: return `three ${rs(4)}`;
			case 3: return `two pair ${rs(4)} and ${rs(3)}`;
			case 2: return `a pair of ${rs(4)}`;
			case 1: return `high card ${r(4)}`;
			default: return 'an unknown hand';
		}
	}

	payOff = function() {

		const s = this.state;
		const potWinnersList = this.getWinners();

		potWinnersList.forEach(v => this.splitPot(v));

		s.pot = [0];

		// announce each winner to every seat's chat log
		s.collected.forEach((amount, i) => {
			if (amount <= 0) return;   // seat won nothing
			// handComplete is already true here only when everyone else folded: no cards were shown
			const hand = s.handComplete ? '' : ` with ${this.handDescription(s.evaluation[i])}`;
			const line = `\nHand ${s.handNo}: ${s.players[i]} wins ${amount}${hand}`;
			for (let k = 0; k < s.players.length; k++) {
				s.message[k] = (s.message[k] || '') + line;
			}
		});
	
	};

	getWinners = function() {
		var	i,j,k,
			winners = [],  // winning hand value for each side pot
			values = this.state.evaluation;
		// local copy: an empty top pot is skipped below without changing the stored value
		let activeSidePot = this.state.activeSidePot;
		const allInSidePot = this.state.allInSidePot;

		if (this.state.pot[activeSidePot]===0) activeSidePot--;

		//  calculate winning hand values for each side pot
		for (i=0; i<4; i++) {
			if (this.state.status[i] == 'active'){
				if (values[i]>(winners[activeSidePot]||0)){
					winners[activeSidePot]=values[i];
				}
			}	else if (this.state.status[i] == 'allin'){
				if (values[i]>(winners[allInSidePot[i]]||0)){
					winners[allInSidePot[i]]=values[i];
				}
			}
		}

		var potWinnersList = []

		// build pot winner list
		for (i=activeSidePot; i>=0; i--) {
			if (winners[i]<(winners[i+1]||0)){ // this pot has same winners as last so merge
				potWinnersList[potWinnersList.length-1].potNo.push(i);
				winners[i]=winners[i+1];
			} else { // add new pot
				potWinnersList.push({potNo:[i], seat:[]});
				// add all seats with this hand value that are not all-in or are all-in a later sidepot
				for (k=0;k<4;k++){
					j = (this.state.dealer+k)%4;
					if ((values[j]===winners[i] && this.state.status[j] == 'allin' && allInSidePot[j]>=i) ||
						(values[j]===winners[i] && this.state.status[j] == 'active'))	{
						potWinnersList[potWinnersList.length-1].seat.push(j);
					}
				}
			}
		}

		return potWinnersList;
	};


	tableState = function(state,seat){
		const c = this.clock();
		// the table is on break only once the last hand has finished (state.onBreak), even if the clock says so
		const onBreak = state.onBreak && c.onBreak;
		// on a break, the blinds that play resumes at; otherwise the level after this hand's
		const next = Math.min((onBreak ? c.level : state.level) + 1, state.sb.length - 1);
		// break time has arrived but the last hand is still being played: hold the clock at 00:00
		const pendingBreak = c.onBreak && !state.onBreak;
		// a break comes before the next level: the countdown ends at the break, so say so
		const breakNext = pendingBreak || (!c.onBreak && c.nextChangeAt < this.levelStart(c.level + 1));
		let ts = {
			tournament: state.tournamentNo, 
			hand: state.handNo, 
			blinds: onBreak ? 'BREAK' : state.sb[state.level] + "/" + state.bb[state.level],
			next_blinds: breakNext ? 'BREAK' : state.sb[next] + "/" + state.bb[next],
			next_level_at: pendingBreak ? Date.now() : c.nextChangeAt,   // epoch ms the countdown runs to (next level or break)
			server_now: Date.now(),                                                // lets the client correct for clock skew
			pot: state.pot.filter((p, i) => i == 0 || p > 0).join(' / '),   // hide empty side pots
			dealer: state.dealer,   // seat number holding the D button
			turn: state.turn,     // seat number to act (red arrow); 0 = no arrow
			board: state.board,
			message: state.message[seat-1] || '',   // '' after a reset, so clients clear their chat box
			// per-seat data, indexed by seat number - 1
			players: state.players,
			chips: state.chips,
			// own cards, or anyone's turned face up; otherwise backs ([] = no cards shown)
			cards: state.cards.map((c,i) => (i == seat-1 || state.faceUp?.[i]) ? c : (c.length > 0 ? ['back','back'] : c)),
			actions: state.actions,          // 'Check', 'Fold', ...
			controls: state.turn == seat ? state.controls : [],
			warn: state.turn == seat && !!state.warned,   // this player has been warned: 10 seconds left
			min_bet: state.turn == seat && state.turn > 0 ? Math.min(this.minExtra(), state.chips[seat-1] - Math.min(state.atc, state.chips[seat-1])) : 0,   // prefill for the Bet/Raise box
			connected: state.connected                    
		};

		return ts;
	}

	async fetch(request) {
		// Name is the last path segment of the url, e.g. wss://host/dave -> "dave"
		const name = new URL(request.url).pathname.split("/").filter(Boolean).pop() ?? "";

		// /reset starts a new tournament; newTournament re-seats the open sockets and their connected flags
		if (name === "reset") {
			const next = this.state.tournamentNo + 1;
			this.newTournament();
			this.state.tournamentNo = next;
			this.save();
			this.broadcast();
			return new Response("New tournament " + next);
		}
		// Seat number (1-based) of that player; 0 if the name is not seated
		const seat = this.seatOf(name);

		// Creates two ends of a WebSocket connection.
		const webSocketPair = new WebSocketPair();
		const [client, server] = Object.values(webSocketPair);

		// Hibernation API: the runtime holds the socket and calls webSocketMessage/webSocketClose,
		// so this object can be evicted from memory between messages without dropping the connection.
		this.ctx.acceptWebSocket(server);

		// Mark this seat as connected (seat is 1-based; 0 = not seated)
		if (seat > 0) this.state.connected[seat - 1] = 1;

		// Generate a random UUID for the session.
		const id = crypto.randomUUID();
		// Add the WebSocket connection to the map of active sessions.
		const info = { id, name, seat };
		this.sessions.set(server, info);
		// Store it on the socket so it survives hibernation (restored in the constructor)
		server.serializeAttachment(info);

		// Send the new client its state, and tell everyone else this seat is now connected.
		this.broadcast();

		return new Response(null, {
			status: 101,
			webSocket: client,
		});
	}

	// Hibernation API handlers, called by the runtime (waking this object if it was evicted)
	async webSocketMessage(ws, message) {
		return this.handleWebSocketMessage(ws, message);
	}

	async webSocketClose(ws, code, reason, wasClean) {
		return this.handleConnectionClose(ws);
	}

	async webSocketError(ws, error) {
		return this.handleConnectionClose(ws);
	}

	async handleWebSocketMessage(ws, message) {

		const connection = this.sessions.get(ws);

		let msg;
		try { msg = JSON.parse(message); } catch (err) { return; }   // ignore non-JSON

		if (msg.action === 'Chat' && typeof msg.text === 'string' && msg.text.trim()) {
			// "\nName: text" is appended to every seat's message
			const seat = connection ? connection.seat : 0;
			const who = (seat > 0 ? this.state.players[seat - 1] : connection?.name) || 'Unknown';
			const line = '\n' + who + ': ' + msg.text.trim();
			for (let i = 0; i < this.state.players.length; i++) {
				this.state.message[i] = (this.state.message[i] || '') + line;
			}
		}

		if (['Fold','Call','Check','Raise2BB','RaiseHalfPot','RaisePot','AllIn','Raise','BetHalfPot','BetPot','Bet'].includes(msg.action)) {
			this.betAction(connection ? connection.seat : 0, msg);
		}

		this.save();

		// Broadcast the message to all the connections,
		// including the one that sent the message.
		this.broadcast();
	}

	// Seat number (1-based) of the player with this name; 0 if not seated
	seatOf(name) {
		return this.state.players.findIndex(p => p.toLowerCase() === String(name).toLowerCase()) + 1;
	}

	// Recompute each open socket's seat from its player name (the seat order changes in newTournament),
	// and rebuild the connected flags to match.
	reseatSessions() {
		const s = this.state;
		s.connected = s.players.map(() => 0);
		this.sessions.forEach((info, ws) => {
			info.seat = this.seatOf(info.name);
			if (info.seat > 0) s.connected[info.seat - 1] = 1;
			ws.serializeAttachment(info);   // keep the new seat across hibernation
		});
	}

	// Send every connected client the table state from its own seat's point of view.
	broadcast() {
		this.sessions.forEach((info, session) => {
			try {
				session.send(JSON.stringify(this.tableState(this.state, info.seat)));
			} catch (err) {
				console.error("send failed", err);
			}
		});
	}

	async handleConnectionClose(ws) {
		const info = this.sessions.get(ws);
		this.sessions.delete(ws);
		// Mark the seat disconnected unless the same seat still has another open socket
		if (info && info.seat > 0 &&
			![...this.sessions.values()].some(s => s.seat === info.seat)) {
			this.state.connected[info.seat - 1] = 0;
		}
		this.broadcast();
		// With web_socket_auto_reply_to_close (compat date >= 2026-04-07), the runtime
		// auto-replies to Close frames. Calling close() is safe but no longer required.
		try {
			ws.close(1000, "Durable Object is closing WebSocket");
		} catch (err) {
			// already closed (e.g. called from webSocketError)
		}
	}
}