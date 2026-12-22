<script lang="ts">
	import { goto } from '$app/navigation';
	import { onMount, onDestroy } from 'svelte';
	import { scale } from 'svelte/transition';
	import { browser } from '$app/environment';
	import {
		Check,
		ChevronLeft,
		Dices,
		Disc3,
		Ellipsis,
		Laptop,
		Pause,
		Play,
		RefreshCw,
		RotateCcw,
		Smartphone,
		Sparkles,
		Speaker,
		Square,
		Tv,
		X
	} from 'lucide-svelte';
	import { Button } from '$lib/components/ui/button';
	import Sheet from '$lib/components/sheet.svelte';
	import Board from '$lib/components/board.svelte';
	import { DECADES, decadeOf, timelinePosition, SPECTRUM } from '$lib/decades';
	import { haptic } from '$lib/utils';
	import { parsePlaylistState, STORAGE_KEY } from '$lib/config/playlist-state';
	import { createSpotifyPlayer } from '$lib/client/spotify-player.svelte';
	import { DISCO_COLORS, STOP_COLOR, discoTicks, runTicks } from '$lib/disco';
	import { CATEGORIES, answerFor, spinTicks } from '$lib/board';

	let currentTrack = $state<Track | null>(null);
	let isRevealed = $state(false);
	let loading = $state(false);
	let errorMessage = $state('');
	let requiresReauth = $state(false);
	let rateLimited = $state(false);
	let sessionId = $state('');
	let selectedDefaults: string[] = $state([]);
	let customPlaylistUris = $state<string[]>([]);
	let songsPlayed = $state(0);
	let clearPending = $state(false);
	let clearSuccess = $state(false);
	let menuOpen = $state(false);
	let toggling = $state(false);
	let refreshingDevices = $state(false);
	// Set after a few seconds of waiting, so slow networks get an explanation.
	let slow = $state(false);

	// AI check of the original release year (Spotify often reports the
	// compilation/remaster year). Reset on every new track.
	let aiCheck = $state<
		| { status: 'idle' }
		| { status: 'loading' }
		| {
				status: 'done';
				year: number;
				confidence: 'high' | 'medium' | 'low';
				note: string;
		  }
		| { status: 'error'; message: string }
	>({ status: 'idle' });
	const aiYear = $derived(aiCheck.status === 'done' ? aiCheck.year : null);
	const year = $derived(aiYear ?? currentTrack?.releaseYear ?? null);
	const revealedYear = $derived(isRevealed ? year : null);

	// Disco-ball timer: the record turns into a mirror ball that flickers,
	// slows down and lands on red, which stops the music.
	let disco = $state<'off' | 'spinning' | 'stopped'>('off');
	let discoColor = $state(STOP_COLOR);
	let cancelDisco: (() => void) | undefined;

	// Board-game mode: each round starts with a spin of the ball, whose light
	// lands on the category everyone answers. `lit` is the tile in the light.
	const BOARD_MODE_KEY = 'mixster_board_mode';
	let boardMode = $state(false);
	let lit = $state<number | null>(null);
	let spinning = $state(false);
	let cancelSpin: (() => void) | undefined;
	const pick = $derived(!spinning && lit !== null ? CATEGORIES[lit] : null);

	// The decade colour floods the screen on reveal, the disco light while the
	// timer runs, the lit category on the board; violet ambience otherwise.
	const era = $derived(
		disco !== 'off'
			? discoColor
			: revealedYear !== null
				? decadeOf(revealedYear).color
				: boardMode && lit !== null
					? CATEGORIES[lit].color
					: '#6d4aff'
	);

	// Playback mode: 'sdk' = this browser tab is the Spotify device (audio plays
	// here); 'connect' = control an external Spotify device (fallback).
	let mode = $state<'sdk' | 'connect'>('sdk');
	const player = createSpotifyPlayer('Mixster');

	// Connect-mode device state (the old external-device flow, kept as fallback).
	let connectDeviceId = $state<string | null>(null);
	let connectIsPlaying = $state(false);
	let availableDevices = $state<SpotifyDevice[]>([]);
	let showDeviceSelector = $state(false);

	// The device we actually target, and the playback truth, per active mode.
	const activeDeviceId = $derived(
		mode === 'sdk' ? player.deviceId : connectDeviceId
	);
	const isPlaying = $derived(
		mode === 'sdk' ? player.isPlaying : connectIsPlaying
	);

	interface Track {
		id: string;
		name: string;
		artists: string[];
		releaseYear: number;
		album?: string;
		albumArt?: string;
	}

	interface SpotifyDevice {
		id: string;
		name: string;
		type: string;
		is_active: boolean;
	}

	type SongResult =
		| { kind: 'track'; track: Track }
		| { kind: 'rateLimited' }
		| { kind: 'reauth' }
		| { kind: 'error'; message: string };

	// The next song is fetched while the current one plays, so "Neste sang"
	// only waits for the play command — the big win on slow networks.
	let upNext: Promise<SongResult> | null = null;

	const VINYL_LABEL = `conic-gradient(${DECADES.map((d) => d.color).join(', ')}, ${DECADES[0].color})`;
	const deviceIcons: Record<string, typeof Speaker> = {
		smartphone: Smartphone,
		computer: Laptop,
		tv: Tv
	};

	onMount(async () => {
		boardMode = localStorage.getItem(BOARD_MODE_KEY) === '1';
		// Get session data from localStorage
		sessionId = localStorage.getItem('mixster_session_id') || '';
		const state = parsePlaylistState(localStorage.getItem(STORAGE_KEY) ?? '');
		selectedDefaults = state.defaultSelected;
		customPlaylistUris = state.custom
			.filter((p) => p.enabled)
			.map((p) => p.uri);

		if (!sessionId) {
			goto('/setup');
			return;
		}

		// Try the in-browser SDK player first. Connect-mode device loading happens
		// only if the SDK can't run (see the status effect below).
		await player.init();

		// iOS suspends the tab on lock; re-register the device when we return.
		document.addEventListener('visibilitychange', handleVisibility);
	});

	$effect(() => {
		if (!loading) return;
		const timer = setTimeout(() => (slow = true), 4000);
		return () => {
			clearTimeout(timer);
			slow = false;
		};
	});

	// Screen Wake Lock keeps the host screen awake during play so the tab is
	// never auto-suspended (which drops the SDK device from Spotify Connect).
	let wakeLock: WakeLockSentinel | null = null;

	async function requestWakeLock() {
		if (!browser || !('wakeLock' in navigator)) return;
		try {
			wakeLock = await navigator.wakeLock.request('screen');
		} catch {
			/* denied (e.g. low battery) — non-fatal */
		}
	}

	function releaseWakeLock() {
		wakeLock?.release().catch(() => {});
		wakeLock = null;
	}

	// Shown after returning from background (e.g. a manual phone lock) so the
	// user always has a one-tap way to restart playback, even when the SDK
	// didn't emit autoplay_failed.
	let needsResume = $state(false);

	function handleVisibility() {
		if (document.visibilityState !== 'visible') return;
		// Wake Lock auto-releases when the tab is hidden — re-acquire on return.
		if (!wakeLock) requestWakeLock();
		if (mode === 'sdk') {
			if (player.status === 'not_ready') player.reconnect();
			// A manual lock can have dropped the device while we were hidden.
			if (currentTrack && !player.isPlaying) needsResume = true;
		}
	}

	// Clear the resume prompt once audio is actually playing.
	$effect(() => {
		if (isPlaying) needsResume = false;
	});

	// One-tap recovery button. If audio was merely blocked (device still live),
	// a direct resume() works. Otherwise re-register the device and replay the
	// current track — iOS will then surface needsGesture for a final tap.
	async function tapToPlay() {
		if (mode === 'sdk') await player.activate();
		if (player.needsGesture) {
			await player.resume();
		} else if (currentTrack) {
			needsResume = false;
			await playSong(currentTrack.id);
		}
	}

	onDestroy(() => {
		cancelDisco?.();
		cancelSpin?.();
		// onDestroy also runs during SSR teardown — guard browser-only APIs.
		if (!browser) return;
		document.removeEventListener('visibilitychange', handleVisibility);
		releaseWakeLock();
		player.disconnect();
	});

	// Bridge SDK status into the page's mode/auth state. Guarded so it doesn't loop.
	$effect(() => {
		const s = player.status;
		if ((s === 'account_error' || s === 'init_error') && mode !== 'connect') {
			// SDK unavailable (not Premium / unsupported / blocked) — fall back.
			mode = 'connect';
			loadDevices();
		} else if (s === 'auth_error') {
			requiresReauth = true;
		}
	});

	const sdkConnecting = $derived(
		mode === 'sdk' && (player.status === 'idle' || player.status === 'loading')
	);
	const showTapToPlay = $derived(
		mode === 'sdk' && !!currentTrack && (player.needsGesture || needsResume)
	);

	// Fetch the current Spotify device list and reconcile the selected device.
	// iOS Spotify drops off Connect when backgrounded/paused, so the cached
	// deviceId can vanish — re-resolve it (keep current → active → fall back).
	// Returns true if a usable device is selected.
	async function loadDevices(): Promise<boolean> {
		try {
			const devicesResponse = await fetch('/api/spotify/devices');
			const data = await devicesResponse.json();

			// Check if re-authentication is required
			if (data.requiresReauth) {
				requiresReauth = true;
				return false;
			}

			availableDevices = data.devices || [];

			if (availableDevices.length === 0) {
				connectDeviceId = null;
				errorMessage =
					'Fant ingen Spotify-enheter. Åpne Spotify på enheten og prøv igjen.';
				showDeviceSelector = true;
				return false;
			}

			// Keep current selection if it's still present
			const stillPresent =
				connectDeviceId &&
				availableDevices.some((d) => d.id === connectDeviceId);

			if (stillPresent) {
				return true;
			}

			if (availableDevices.length === 1) {
				connectDeviceId = availableDevices[0].id;
				return true;
			}

			const activeDevice = availableDevices.find((d) => d.is_active);
			if (activeDevice) {
				connectDeviceId = activeDevice.id;
				return true;
			}

			// Multiple devices, none active — let the user pick
			connectDeviceId = null;
			showDeviceSelector = true;
			return false;
		} catch (error) {
			console.error('Failed to get devices:', error);
			errorMessage = 'Klarte ikke å hente Spotify-enheter. Prøv igjen.';
			return false;
		}
	}

	async function refreshDevices() {
		refreshingDevices = true;
		await loadDevices();
		refreshingDevices = false;
	}

	function pickDevice(id: string) {
		connectDeviceId = id;
		showDeviceSelector = false;
		errorMessage = '';
		// Resume the in-progress song on the newly picked device
		if (currentTrack && !isPlaying) {
			playSong(currentTrack.id);
		}
	}

	// Resolve the device to target for the current mode. In SDK mode that's the
	// browser tab itself; in connect mode it's a (re-resolved) external device.
	async function ensureDevice(): Promise<string | null> {
		if (mode === 'sdk') {
			// iOS suspends the tab on lock → device goes not_ready. Re-register it.
			if (player.status === 'not_ready') await player.reconnect();
			return player.status === 'ready' ? player.deviceId : null;
		}
		const ok = await loadDevices();
		return ok ? connectDeviceId : null;
	}

	async function requestSong(): Promise<SongResult> {
		const failed = 'Kunne ikke laste neste sang. Prøv igjen.';
		try {
			const response = await fetch('/api/spotify/songs/random', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					sessionId,
					selectedDefaultPlaylists: selectedDefaults,
					customPlaylistUris
				})
			});

			if (response.status === 429) return { kind: 'rateLimited' };

			const data = await response.json();
			if (!response.ok) {
				if (data.requiresReauth) return { kind: 'reauth' };
				return { kind: 'error', message: data.error || failed };
			}
			if (!data.track) return { kind: 'error', message: failed };
			return { kind: 'track', track: data.track };
		} catch {
			return { kind: 'error', message: failed };
		}
	}

	function prefetchNext() {
		upNext = requestSong();
		upNext.then((result) => {
			// Warm the image cache so the reveal shows the cover instantly.
			if (result.kind === 'track' && result.track.albumArt) {
				new Image().src = result.track.albumArt;
			}
		});
	}

	// `landed` holds the music back until the board's spin has stopped.
	async function getNextSong(landed?: Promise<void>) {
		haptic();
		// Keep the screen awake (requested from the user gesture so it isn't denied).
		requestWakeLock();
		// iOS: unlock audio inside the user gesture. Await so the unlock completes
		// within the gesture before the async fetch/play that follows.
		if (mode === 'sdk') await player.activate();

		loading = true;
		errorMessage = '';
		requiresReauth = false;
		rateLimited = false;
		isRevealed = false;
		stopDisco();
		aiCheck = { status: 'idle' };

		try {
			const prefetched = upNext ? await upNext : null;
			upNext = null;
			// A failed prefetch may be stale (network blip) — ask again.
			const result =
				prefetched?.kind === 'track' ? prefetched : await requestSong();

			if (result.kind === 'rateLimited') {
				rateLimited = true;
				return;
			}
			if (result.kind === 'reauth') {
				requiresReauth = true;
				return;
			}
			if (result.kind === 'error') {
				errorMessage = result.message;
				return;
			}

			await landed;
			currentTrack = result.track;
			songsPlayed += 1;
			await playSong(result.track.id);
			if (!requiresReauth) prefetchNext();
		} finally {
			loading = false;
		}
	}

	type PlayResult = 'ok' | 'reauth' | 'noDevice' | 'fail';

	// Issue a single play request. With trackId → start that track; without →
	// resume the current track on the device.
	async function sendPlay(
		deviceId: string,
		trackId?: string
	): Promise<PlayResult> {
		try {
			const res = await fetch('/api/spotify/player/play', {
				method: 'PUT',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(trackId ? { trackId, deviceId } : { deviceId })
			});
			if (res.ok) return 'ok';
			const error = await res.json();
			if (error.requiresReauth) return 'reauth';
			if (error.noActiveDevice) return 'noDevice';
			return 'fail';
		} catch {
			return 'fail';
		}
	}

	async function playSong(trackId: string) {
		const targetDevice = await ensureDevice();
		if (requiresReauth) return;
		if (!targetDevice) {
			// No device: in connect mode show the picker; in SDK mode the player
			// isn't ready yet (rare) — surface a short message.
			if (mode === 'connect') showDeviceSelector = true;
			else errorMessage = 'Avspillingen er ikke klar ennå. Prøv igjen.';
			return;
		}

		let result = await sendPlay(targetDevice, trackId);

		// SDK device can be dropped from Connect after an iOS suspend even though
		// it still reads ready. Re-register for a fresh device_id and retry once.
		if (result === 'noDevice' && mode === 'sdk') {
			const freshDevice = await player.recover();
			if (freshDevice) result = await sendPlay(freshDevice, trackId);
		}

		if (result === 'ok') {
			// In SDK mode the player_state_changed listener owns isPlaying.
			if (mode === 'connect') connectIsPlaying = true;
			errorMessage = '';
			return;
		}

		if (result === 'reauth') {
			requiresReauth = true;
			return;
		}

		if (result === 'noDevice') {
			if (mode === 'connect') {
				// External device vanished mid-game (typical on iOS app).
				connectDeviceId = null;
				errorMessage =
					'Spotify-enheten er borte. Åpne Spotify på enheten igjen og velg den.';
				await loadDevices();
				showDeviceSelector = true;
			} else {
				errorMessage = 'Avspilleren mistet tilkoblingen. Prøv igjen.';
			}
			return;
		}

		errorMessage = 'Avspillingen feilet. Sjekk at Spotify er åpen på enheten.';
	}

	async function revealSong() {
		isRevealed = true;
		stopDisco();
		haptic([12, 60, 24]);
		await pausePlayback();
	}

	// Pause quietly (reveal and the timer's red light both stop the music).
	async function pausePlayback() {
		if (!isPlaying) return;
		try {
			const response = await fetch('/api/spotify/player/pause', {
				method: 'PUT'
			});

			// In SDK mode the player_state_changed listener owns isPlaying.
			if (response.ok && mode === 'connect') {
				connectIsPlaying = false;
			}
		} catch (error) {
			console.error('Failed to pause:', error);
		}
	}

	function startDisco() {
		stopDisco();
		haptic();
		disco = 'spinning';
		const ticks = discoTicks();
		cancelDisco = runTicks(
			ticks,
			(next) => {
				discoColor = DISCO_COLORS[next % DISCO_COLORS.length];
				// A roulette click on each slow step (Android vibration).
				if (ticks[next] - (ticks[next - 1] ?? 0) > 300) haptic(4);
			},
			() => {
				disco = 'stopped';
				discoColor = STOP_COLOR;
				haptic([220, 90, 220]);
				pausePlayback();
			}
		);
	}

	function stopDisco() {
		cancelDisco?.();
		disco = 'off';
	}

	// Spin the board: the light runs round the tiles and lands on a random
	// category. The next song loads meanwhile and starts once it has landed.
	function spinBoard() {
		if (spinning) return;
		const from = lit ?? 0;
		const to = Math.floor(Math.random() * CATEGORIES.length);
		const ticks = spinTicks(from, to);
		stopDisco();
		isRevealed = false;
		spinning = true;
		const landed = new Promise<void>((resolve) => {
			cancelSpin = runTicks(
				ticks,
				(passed) => {
					lit = (from + passed) % CATEGORIES.length;
					if (ticks[passed] - (ticks[passed - 1] ?? 0) > 250) haptic(4);
				},
				() => {
					lit = to;
					spinning = false;
					haptic([30, 40, 60]);
					resolve();
				}
			);
		});
		// Called inside the tap, so iOS lets the player unlock audio.
		getNextSong(landed);
	}

	// The ball in the middle of the board spins between rounds and runs the
	// timer during one, like the real thing.
	const hubSpins = $derived(!currentTrack || isRevealed || spinning);

	function tapHub() {
		if (hubSpins) spinBoard();
		else if (disco === 'spinning') stopDisco();
		else startDisco();
	}

	function setBoardMode(on: boolean) {
		boardMode = on;
		lit = null; // an old category must not carry over to an unspun song
		localStorage.setItem(BOARD_MODE_KEY, on ? '1' : '0');
		haptic();
	}

	async function checkYearWithAi() {
		if (!currentTrack || aiCheck.status === 'loading') return;
		const track = currentTrack;
		aiCheck = { status: 'loading' };

		try {
			const response = await fetch('/api/ai/release-year', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					trackId: track.id,
					name: track.name,
					artists: track.artists,
					album: track.album,
					spotifyYear: track.releaseYear
				})
			});
			const data = await response.json();
			// Ignore a late answer for a track we've already moved past.
			if (currentTrack?.id !== track.id) return;

			aiCheck = response.ok
				? {
						status: 'done',
						year: data.year,
						confidence: data.confidence,
						note: data.note
					}
				: { status: 'error', message: data.error || 'AI-sjekken feilet.' };
		} catch {
			if (currentTrack?.id === track.id) {
				aiCheck = { status: 'error', message: 'AI-sjekken feilet.' };
			}
		}
	}

	async function togglePlayback() {
		// iOS: unlock audio inside the user gesture before any further await.
		if (mode === 'sdk') await player.activate();

		// Pause: simple — hits the currently active device (SDK device included).
		if (isPlaying) {
			try {
				const response = await fetch('/api/spotify/player/pause', {
					method: 'PUT'
				});
				if (response.ok) {
					if (mode === 'connect') connectIsPlaying = false;
				} else {
					const error = await response.json();
					errorMessage = error.error || 'Klarte ikke å pause.';
				}
			} catch {
				errorMessage = 'Klarte ikke å pause.';
			}
			return;
		}

		// Resume on the active device (re-resolved per mode).
		const targetDevice = await ensureDevice();
		if (requiresReauth) return;
		if (!targetDevice) {
			if (mode === 'connect') showDeviceSelector = true;
			else errorMessage = 'Avspillingen er ikke klar ennå. Prøv igjen.';
			return;
		}

		let result = await sendPlay(targetDevice);

		// SDK device dropped after iOS suspend: re-register and restart the
		// current track on the fresh device (resume has nothing to resume there).
		if (result === 'noDevice' && mode === 'sdk') {
			const freshDevice = await player.recover();
			if (freshDevice && currentTrack) {
				result = await sendPlay(freshDevice, currentTrack.id);
			}
		}

		if (result === 'ok') {
			if (mode === 'connect') connectIsPlaying = true;
			errorMessage = '';
			return;
		}

		if (result === 'reauth') {
			requiresReauth = true;
			return;
		}

		if (result === 'noDevice') {
			if (mode === 'connect') {
				connectDeviceId = null;
				errorMessage =
					'Spotify-enheten er borte. Åpne Spotify på enheten igjen og velg den.';
				await loadDevices();
				showDeviceSelector = true;
			} else {
				errorMessage = 'Avspilleren mistet tilkoblingen. Prøv igjen.';
			}
			return;
		}

		errorMessage = 'Klarte ikke å starte avspillingen.';
	}

	async function onTogglePress() {
		haptic();
		toggling = true;
		try {
			await togglePlayback();
		} finally {
			toggling = false;
		}
	}

	async function clearHistory() {
		if (!clearPending) {
			clearPending = true;
			return;
		}
		clearPending = false;
		try {
			const res = await fetch('/api/spotify/history/clear', { method: 'POST' });
			if (res.ok) {
				songsPlayed = 0;
				clearSuccess = true;
				haptic();
				setTimeout(() => {
					clearSuccess = false;
				}, 2000);
			} else {
				errorMessage = 'Klarte ikke å tømme historikken.';
			}
		} catch {
			errorMessage = 'Klarte ikke å tømme historikken.';
		}
	}

	function endGame() {
		player.disconnect();
		localStorage.removeItem('mixster_session_id');
		goto('/');
	}
</script>

<svelte:head>
	<title>Spill – Mixster</title>
</svelte:head>

<div
	class="stage relative flex h-dvh flex-col overflow-hidden"
	style:--era={era}
>
	<div
		class={[
			'era-glow',
			(isRevealed || disco !== 'off' || (boardMode && lit !== null)) && 'on'
		]}
		aria-hidden="true"
	></div>
	{#if disco !== 'off'}
		<!-- Mirror-ball reflections sweeping the room -->
		<div class={['specks', disco]} aria-hidden="true"></div>
	{/if}

	<header class="relative z-10 pt-safe">
		<div class="mx-auto flex h-11 max-w-lg items-center justify-between px-1.5">
			<a href="/setup" class="nav-btn pr-2 text-[17px]">
				<ChevronLeft class="size-7" aria-hidden="true" />
				Lister
			</a>
			<span class="text-[15px] font-semibold text-muted tabular-nums">
				{songsPlayed > 0 ? `Sang ${songsPlayed}` : ''}
			</span>
			<button
				class="nav-btn"
				aria-label="Meny"
				onclick={() => (menuOpen = true)}
			>
				<Ellipsis class="size-6" />
			</button>
		</div>
	</header>

	<main class="relative z-10 flex min-h-0 flex-1 flex-col overflow-y-auto">
		<div
			class={[
				'm-auto flex w-full max-w-lg flex-col items-center gap-4 px-6 py-3',
				boardMode && 'md:max-w-2xl'
			]}
		>
			{#snippet tapToPlayOverlay()}
				{#if showTapToPlay}
					<button class="tap-to-play" onclick={tapToPlay}>
						<span class="tap-disc">
							<Play class="size-8 translate-x-0.5" fill="currentColor" />
						</span>
						Trykk for å spille
					</button>
				{/if}
			{/snippet}

			{#if boardMode && !isRevealed}
				<!-- The board: the disco ball spins the category, then runs the timer -->
				<div class="board-slot">
					<Board {lit} landed={pick !== null}>
						<button
							class={[
								'ball',
								'hub',
								spinning && 'fast',
								disco,
								hubSpins && !spinning && !loading && 'invite'
							]}
							style:--light={disco !== 'off'
								? discoColor
								: lit !== null
									? CATEGORIES[lit].color
									: undefined}
							aria-label={hubSpins
								? 'Snurr diskokula'
								: disco === 'spinning'
									? 'Stopp tiden'
									: 'Start tiden'}
							disabled={spinning ||
								loading ||
								requiresReauth ||
								(sdkConnecting && !currentTrack)}
							onclick={tapHub}
						></button>
					</Board>
					{@render tapToPlayOverlay()}
				</div>
			{:else}
				<!-- The card: a spinning record until the reveal flips it to the cover -->
				<div
					class="card"
					in:scale={{ start: 0.85, duration: boardMode ? 400 : 0 }}
				>
					<div
						class={['card-inner', isRevealed && currentTrack && 'flipped']}
						aria-hidden={!isRevealed}
					>
						<div class="face back">
							{#if disco === 'off'}
								<div class={['vinyl', isPlaying && 'spinning']}>
									<div class="vinyl-label" style:background={VINYL_LABEL}></div>
								</div>
								<div class="sheen"></div>
							{:else}
								<div
									class={['ball', 'big', disco]}
									style:--light={discoColor}
								></div>
							{/if}
						</div>
						<div class="face front">
							{#if currentTrack?.albumArt}
								<img
									src={currentTrack.albumArt}
									alt={isRevealed ? `Cover: ${currentTrack.album ?? ''}` : ''}
									decoding="async"
								/>
							{:else}
								<div class="grid size-full place-items-center bg-(--era)/30">
									<Disc3 class="size-12 opacity-50" aria-hidden="true" />
								</div>
							{/if}
						</div>
					</div>
					{@render tapToPlayOverlay()}
				</div>
			{/if}

			<div class="w-full text-center" aria-live="polite">
				{#if currentTrack && isRevealed}
					<h1 class="truncate text-[22px] font-bold">{currentTrack.name}</h1>
					<p class="truncate text-[17px] text-muted">
						{currentTrack.artists.join(', ')}
					</p>
					{#if boardMode && pick && year !== null}
						<p class="answer" style:--c={pick.color}>
							{pick.name}:
							<strong>{answerFor(pick, currentTrack, year)}</strong>
						</p>
					{/if}
				{:else if currentTrack && disco === 'stopped'}
					<h1 class="text-[22px] font-bold" style:color={STOP_COLOR}>
						Tiden er ute!
					</h1>
					<p class="text-[17px] text-muted">Musikken er stoppet. Snu kortet!</p>
				{:else if boardMode && spinning}
					<h1 class="text-[22px] font-bold">Snurrer …</h1>
					<p class="text-[17px] text-muted">Lyset velger kategori.</p>
				{:else if boardMode && pick}
					<h1 class="text-[22px] font-bold" style:color={pick.color}>
						{pick.name}
					</h1>
					<p class="text-[17px] text-muted">
						{disco === 'spinning' ? 'Skriv før lyset blir rødt.' : pick.rule}
					</p>
				{:else if boardMode && !currentTrack}
					<h1 class="text-[22px] font-bold">Snurr diskokula</h1>
					<p class="text-[17px] text-muted">
						Lyset velger hva dere skal gjette denne runden.
					</p>
				{:else if currentTrack}
					<h1 class="text-[22px] font-bold">Hvilket år?</h1>
					<p class="text-[17px] text-muted">
						{disco === 'spinning'
							? 'Gjett før lyset blir rødt.'
							: 'Alle gjetter, så snur dere kortet.'}
					</p>
				{:else}
					<h1 class="text-[22px] font-bold">Klar til å spille</h1>
					<p class="text-[17px] text-muted">
						{mode === 'sdk'
							? 'Lyden kommer fra denne enheten. Skru opp!'
							: 'Lyden spilles på Spotify-enheten du velger.'}
					</p>
				{/if}
			</div>

			{#if currentTrack && (isRevealed || !boardMode)}
				<div class="w-full">
					{#key isRevealed}
						<p
							class={['year', isRevealed && 'revealed']}
							style:color={isRevealed ? era : undefined}
						>
							{revealedYear ?? '????'}
						</p>
					{/key}

					<div class="timeline">
						<div class="timeline-track" style:background={SPECTRUM}></div>
						<div
							class={['marker', !isRevealed && isPlaying && 'searching']}
							style:left="{revealedYear !== null
								? timelinePosition(revealedYear) * 100
								: 50}%"
						></div>
					</div>
					<div
						class="mt-1.5 grid grid-cols-8 text-center text-[11px] font-semibold text-faint tabular-nums"
						aria-hidden="true"
					>
						{#each DECADES as decade (decade.start)}
							<span>{String(decade.start).slice(2)}</span>
						{/each}
					</div>

					{#if isRevealed}
						<div class="mt-3 flex min-h-10 flex-col items-center text-center">
							{#if aiCheck.status === 'done'}
								<p class="text-[15px] font-semibold">
									{#if aiCheck.year === currentTrack.releaseYear}
										AI bekrefter {aiCheck.year}
									{:else}
										AI: opprinnelig {aiCheck.year}, ikke {currentTrack.releaseYear}
									{/if}
								</p>
								<p class="mt-0.5 line-clamp-2 text-[13px] text-muted">
									{#if aiCheck.confidence !== 'high'}
										{aiCheck.confidence === 'medium'
											? 'Ganske sikker.'
											: 'Usikker.'}
									{/if}
									{aiCheck.note}
								</p>
							{:else}
								<button
									class="inline-flex h-10 items-center gap-1.5 rounded-xl px-3 text-[15px] font-medium text-muted active:bg-white/10"
									onclick={checkYearWithAi}
									disabled={aiCheck.status === 'loading'}
								>
									<Sparkles
										class="size-4 {aiCheck.status === 'loading'
											? 'animate-pulse'
											: ''}"
										aria-hidden="true"
									/>
									{aiCheck.status === 'loading'
										? 'Sjekker året …'
										: 'Stemmer året? Sjekk med AI'}
								</button>
								{#if aiCheck.status === 'error'}
									<p class="text-[13px] text-danger">{aiCheck.message}</p>
								{/if}
							{/if}
						</div>
					{/if}
				</div>
			{/if}
		</div>
	</main>

	<footer
		class="relative z-10 mx-auto w-full max-w-lg px-5 pt-2 pb-[max(1rem,env(safe-area-inset-bottom))]"
	>
		{#if requiresReauth}
			<div class="banner">
				<p class="flex-1">
					<strong>Spotify-økten er utløpt.</strong> Logg inn igjen for å fortsette.
				</p>
				<Button
					size="md"
					onclick={() => (location.href = '/auth/login/spotify')}
				>
					Logg inn
				</Button>
			</div>
		{:else if rateLimited}
			<div class="banner">
				<p class="flex-1">Spotify har mye å gjøre akkurat nå. Vent litt.</p>
				<Button
					size="md"
					variant="secondary"
					onclick={() => {
						rateLimited = false;
						getNextSong();
					}}
				>
					Prøv igjen
				</Button>
			</div>
		{:else if errorMessage}
			<div class="banner text-danger" role="alert">
				<p class="flex-1">{errorMessage}</p>
			</div>
		{:else if slow}
			<p class="mb-3 text-center text-[13px] text-muted" role="status">
				Tregt nett – venter fortsatt på Spotify …
			</p>
		{/if}

		{#if boardMode && hubSpins}
			<Button
				class="w-full"
				onclick={spinBoard}
				loading={spinning || loading || sdkConnecting}
				disabled={requiresReauth}
			>
				{sdkConnecting
					? 'Kobler til Spotify …'
					: spinning
						? 'Snurrer …'
						: loading
							? 'Henter sang …'
							: 'Snurr'}
			</Button>
		{:else if !currentTrack}
			<Button
				class="w-full"
				onclick={() => getNextSong()}
				loading={loading || sdkConnecting}
				disabled={requiresReauth}
			>
				{sdkConnecting
					? 'Kobler til Spotify …'
					: loading
						? 'Henter sang …'
						: 'Spill første sang'}
			</Button>
		{:else}
			<div class="flex items-center gap-3">
				<Button
					variant="secondary"
					size="icon"
					aria-label={isPlaying ? 'Pause' : 'Spill av'}
					loading={toggling}
					onclick={onTogglePress}
				>
					{#if !toggling}
						{#if isPlaying}
							<Pause class="size-6" fill="currentColor" />
						{:else}
							<Play class="size-6 translate-x-0.5" fill="currentColor" />
						{/if}
					{/if}
				</Button>
				{#if !isRevealed}
					<Button class="flex-1" {loading} onclick={revealSong}>
						{loading ? 'Henter sang …' : 'Vis svar'}
					</Button>
					<Button
						variant="secondary"
						size="icon"
						aria-label={disco === 'spinning' ? 'Stopp tiden' : 'Start tiden'}
						disabled={loading}
						onclick={() => (disco === 'spinning' ? stopDisco() : startDisco())}
					>
						{#if disco === 'spinning'}
							<X class="size-6" />
						{:else}
							<span class="ball mini" aria-hidden="true"></span>
						{/if}
					</Button>
				{:else}
					<Button
						class="flex-1"
						onclick={() => getNextSong()}
						{loading}
						disabled={requiresReauth}
					>
						Neste sang
					</Button>
				{/if}
			</div>
		{/if}
	</footer>
</div>

<Sheet bind:open={menuOpen} title="Spill">
	<div class="group-list mb-4">
		<label class="group-row w-full">
			<span class="menu-icon"><Dices class="size-5" /></span>
			<span class="group-row-main">
				<span class="min-w-0 flex-1">
					<span class="block text-[17px]">Brettspill</span>
					<span class="block text-[13px] text-muted">
						Snurr diskokula for å velge kategori hver runde.
					</span>
				</span>
				<input
					type="checkbox"
					role="switch"
					class="switch"
					style:--switch-on={CATEGORIES[3].color}
					checked={boardMode}
					onchange={(e) => setBoardMode(e.currentTarget.checked)}
				/>
			</span>
		</label>
	</div>
	<div class="group-list">
		{#if mode === 'connect'}
			<button
				class="group-row w-full text-left active:bg-white/5"
				onclick={() => {
					menuOpen = false;
					showDeviceSelector = true;
				}}
			>
				<span class="menu-icon"><Speaker class="size-5" /></span>
				<span class="group-row-main text-[17px]">Bytt avspiller</span>
			</button>
		{/if}
		<button
			class="group-row w-full text-left active:bg-white/5"
			onclick={clearHistory}
			onblur={() => {
				clearPending = false;
			}}
		>
			<span class="menu-icon">
				{#if clearSuccess}<Check class="size-5" />{:else}<RotateCcw
						class="size-5"
					/>{/if}
			</span>
			<span class="group-row-main">
				<span class="min-w-0">
					<span
						class={['block text-[17px]', clearPending && 'text-danger']}
						aria-live="polite"
					>
						{clearSuccess
							? 'Historikken er tømt'
							: clearPending
								? 'Trykk igjen for å tømme'
								: 'Tøm spillhistorikk'}
					</span>
					<span class="block text-[13px] text-muted">
						Sanger fra de siste 7 dagene kan dukke opp igjen.
					</span>
				</span>
			</span>
		</button>
		<button
			class="group-row w-full text-left active:bg-white/5"
			onclick={() => location.reload()}
		>
			<span class="menu-icon"><RefreshCw class="size-5" /></span>
			<span class="group-row-main text-[17px]">Last inn på nytt</span>
		</button>
	</div>
	<div class="group-list mt-4">
		<button
			class="group-row w-full text-left text-danger active:bg-white/5"
			onclick={endGame}
		>
			<span class="menu-icon" style:background="rgb(255 90 110 / 0.15)">
				<Square class="size-5" />
			</span>
			<span class="group-row-main text-[17px]">Avslutt spill</span>
		</button>
	</div>
</Sheet>

<Sheet bind:open={showDeviceSelector} title="Velg avspiller">
	<p class="mb-4 px-1 text-[15px] text-muted">
		Avspilling i nettleseren er ikke tilgjengelig her. Velg hvor musikken skal
		spilles.
	</p>
	{#if availableDevices.length > 0}
		<div class="group-list">
			{#each availableDevices as device (device.id)}
				{@const Icon = deviceIcons[device.type.toLowerCase()] ?? Speaker}
				<button
					class="group-row w-full text-left active:bg-white/5"
					onclick={() => pickDevice(device.id)}
				>
					<span class="menu-icon"><Icon class="size-5" /></span>
					<span class="group-row-main">
						<span class="min-w-0 flex-1">
							<span class="block truncate text-[17px]">{device.name}</span>
							<span class="block text-[13px] text-muted">
								{device.type}{device.is_active ? ', spiller nå' : ''}
							</span>
						</span>
						{#if activeDeviceId === device.id}
							<Check class="size-5" aria-label="Valgt" />
						{/if}
					</span>
				</button>
			{/each}
		</div>
	{:else}
		<p class="rounded-2xl bg-white/5 p-4 text-[15px] text-muted">
			Fant ingen Spotify-enheter. Åpne Spotify på telefonen, PC-en eller
			høyttaleren, og oppdater listen.
		</p>
	{/if}
	<Button
		variant="secondary"
		class="mt-4 w-full"
		loading={refreshingDevices}
		onclick={refreshDevices}
	>
		{#if !refreshingDevices}<RefreshCw class="size-5" aria-hidden="true" />{/if}
		Oppdater listen
	</Button>
</Sheet>

<style>
	.stage {
		transition: --era 350ms linear;
	}

	.era-glow {
		position: absolute;
		inset: -30% -40% auto;
		height: 95%;
		background: radial-gradient(
			closest-side,
			color-mix(in oklab, var(--era) 60%, transparent),
			transparent
		);
		opacity: 0.3;
		transition: opacity 900ms ease;
		pointer-events: none;
	}
	.era-glow.on {
		opacity: 0.85;
	}

	.card {
		position: relative;
		width: min(100%, 36dvh, 360px);
		aspect-ratio: 1;
		flex: none;
		perspective: 1200px;
	}
	/* As large as the screen allows: all of a phone's width, more on an iPad,
	   leaving room for the text and buttons. */
	.board-slot {
		position: relative;
		width: min(100%, max(280px, 100dvh - 330px), 640px);
		flex: none;
	}

	.card-inner {
		position: absolute;
		inset: 0;
		transform-style: preserve-3d;
		transition: transform 750ms cubic-bezier(0.3, 1.25, 0.5, 1);
	}
	.card-inner.flipped {
		transform: rotateY(180deg);
	}
	.face {
		position: absolute;
		inset: 0;
		overflow: hidden;
		border-radius: 1.25rem;
		background: var(--color-surface);
		box-shadow: 0 24px 60px rgb(0 0 0 / 0.45);
		backface-visibility: hidden;
		-webkit-backface-visibility: hidden;
	}
	.back {
		display: grid;
		place-items: center;
	}
	.front {
		transform: rotateY(180deg);
	}
	.front img {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}

	.vinyl {
		position: relative;
		width: 86%;
		aspect-ratio: 1;
		border-radius: 50%;
		background: repeating-radial-gradient(
			circle,
			#0e0b17 0 1.5px,
			#1d1830 1.5px 3px
		);
		box-shadow:
			inset 0 0 0 2px rgb(255 255 255 / 0.04),
			0 10px 30px rgb(0 0 0 / 0.5);
		animation: spin 2.4s linear infinite paused;
	}
	.vinyl.spinning {
		animation-play-state: running;
	}
	.vinyl-label {
		position: absolute;
		inset: 33%;
		border-radius: 50%;
	}
	.vinyl-label::after {
		content: '';
		position: absolute;
		inset: 44%;
		border-radius: 50%;
		background: var(--color-night);
	}
	/* Static highlight over the spinning record: makes rotation readable. */
	.sheen {
		position: absolute;
		inset: 7%;
		border-radius: 50%;
		background: conic-gradient(
			from 20deg,
			transparent 0 6%,
			rgb(255 255 255 / 0.08) 11%,
			transparent 17% 50%,
			rgb(255 255 255 / 0.06) 61%,
			transparent 67%
		);
		pointer-events: none;
	}
	@keyframes spin {
		to {
			transform: rotate(360deg);
		}
	}

	/* Disco ball: mirror tiles tinted by --light. The vertical seams slide
	   under fixed shading, which reads as a spinning sphere. */
	.ball {
		--tile: 16px;
		position: relative;
		flex: none;
		aspect-ratio: 1;
		overflow: hidden;
		border-radius: 50%;
		background-color: var(--light, #b9b2d6);
	}
	.ball::before {
		content: '';
		position: absolute;
		inset: 0;
		background-image:
			linear-gradient(90deg, rgb(10 6 25 / 0.45) 1.5px, transparent 0),
			linear-gradient(rgb(10 6 25 / 0.45) 1.5px, transparent 0),
			conic-gradient(
				rgb(255 255 255 / 0.2) 25%,
				transparent 0 50%,
				rgb(255 255 255 / 0.2) 0 75%,
				transparent 0
			);
		background-size:
			var(--tile) var(--tile),
			var(--tile) var(--tile),
			calc(2 * var(--tile)) calc(2 * var(--tile));
	}
	.ball::after {
		content: '';
		position: absolute;
		inset: 0;
		border-radius: 50%;
		background:
			radial-gradient(
				circle at 34% 28%,
				rgb(255 255 255 / 0.9) 0 2%,
				rgb(255 255 255 / 0.3) 9%,
				transparent 26%
			),
			radial-gradient(
				circle at 50% 42%,
				transparent 40%,
				rgb(10 6 25 / 0.75) 78%
			);
	}
	.ball.mini {
		--tile: 5px;
		width: 1.75rem;
	}
	/* The ball as the board's hub. Turns fast while spinning, steadily while
	   the timer runs, and breathes when it is waiting for a spin. */
	.ball.hub {
		--tile: clamp(10px, 4cqw, 20px);
		width: 100%;
		box-shadow:
			0 0 60px color-mix(in oklab, var(--era) 60%, transparent),
			0 10px 30px rgb(0 0 0 / 0.5);
	}
	.ball.hub.spinning::before {
		animation: turn 1.6s linear infinite;
	}
	.ball.hub.fast::before {
		animation: turn 0.5s linear infinite;
	}
	.ball.hub.stopped {
		animation: alarm 600ms ease-in-out 3;
	}
	.ball.hub.invite {
		animation: breathe 1.6s ease-in-out infinite;
	}
	.ball.hub:disabled {
		cursor: default;
	}
	.ball.big {
		width: 78%;
		box-shadow:
			0 0 70px color-mix(in oklab, var(--era) 65%, transparent),
			0 10px 30px rgb(0 0 0 / 0.5);
		animation: pop 500ms cubic-bezier(0.2, 1.4, 0.4, 1) both;
	}
	.ball.big::before {
		animation: turn 1.6s linear infinite;
	}
	.ball.big.stopped {
		animation:
			pop 500ms cubic-bezier(0.2, 1.4, 0.4, 1) both,
			alarm 600ms ease-in-out 3;
	}
	.ball.big.stopped::before {
		animation-play-state: paused;
	}
	@keyframes turn {
		to {
			background-position:
				calc(2 * var(--tile)) 0,
				0 0,
				calc(2 * var(--tile)) 0;
		}
	}
	@keyframes pop {
		from {
			transform: scale(0.4);
			opacity: 0;
		}
	}
	@keyframes alarm {
		50% {
			transform: scale(1.06);
			filter: brightness(1.3);
		}
	}

	/* Reflections sliding along the walls, as off a real mirror ball. One
	   160px-wide tile repeated; the layer slides one tile and loops. */
	.specks {
		--speck: color-mix(in oklab, var(--era) 45%, white);
		position: absolute;
		inset: 0 0 0 -160px;
		background:
			radial-gradient(circle, var(--speck) 0 2px, transparent 3px) 0 0 / 160px
				90px,
			radial-gradient(circle, var(--speck) 0 1.5px, transparent 2.5px) 50px
				30px / 160px 70px,
			radial-gradient(circle, var(--speck) 0 2.5px, transparent 3.5px) 95px
				55px / 160px 130px,
			radial-gradient(circle, var(--speck) 0 1.5px, transparent 2.5px) 130px
				10px / 160px 110px;
		opacity: 0.55;
		pointer-events: none;
		transition: opacity 1.5s ease;
		animation:
			slide 4s linear infinite,
			burst 700ms cubic-bezier(0.2, 1, 0.4, 1) both;
	}
	.specks.stopped {
		opacity: 0;
		animation-play-state: paused;
	}
	@keyframes slide {
		to {
			translate: 160px 0;
		}
	}
	@keyframes burst {
		from {
			scale: 0.4;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.ball.big {
			transition: background-color 500ms;
		}
		.ball.big::before,
		.specks {
			animation: none;
		}
	}

	.tap-to-play {
		position: absolute;
		inset: 0;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 0.875rem;
		border-radius: 1.25rem;
		background: rgb(22 16 41 / 0.6);
		backdrop-filter: blur(8px);
		-webkit-backdrop-filter: blur(8px);
		font-size: 17px;
		font-weight: 600;
	}
	.tap-disc {
		display: grid;
		width: 4.5rem;
		height: 4.5rem;
		place-items: center;
		border-radius: 50%;
		background: var(--color-ink);
		color: var(--color-night);
		animation: breathe 1.6s ease-in-out infinite;
	}
	@keyframes breathe {
		50% {
			transform: scale(1.08);
		}
	}

	.year {
		font-family: var(--font-display);
		font-size: clamp(56px, min(24vw, 12dvh), 104px);
		font-weight: 900;
		line-height: 0.95;
		letter-spacing: -0.035em;
		text-align: center;
		font-variant-numeric: tabular-nums;
		color: rgb(255 255 255 / 0.12);
	}
	.year.revealed {
		text-shadow: 0 0 48px color-mix(in oklab, currentColor 45%, transparent);
		animation: slam 650ms cubic-bezier(0.2, 1.5, 0.4, 1) both;
	}
	@keyframes slam {
		from {
			transform: scale(1.9);
			opacity: 0;
			filter: blur(10px);
		}
	}

	.timeline {
		position: relative;
		height: 24px;
		margin-top: 0.75rem;
	}
	.timeline-track {
		position: absolute;
		inset: 50% 0 auto;
		height: 6px;
		translate: 0 -50%;
		border-radius: 3px;
	}
	.marker {
		position: absolute;
		top: 0;
		bottom: 0;
		width: 4px;
		translate: -50% 0;
		border-radius: 2px;
		background: var(--color-ink);
		box-shadow:
			0 0 0 3px var(--color-night),
			0 0 18px rgb(255 255 255 / 0.6);
		transition: left 1s var(--ease-ios);
	}
	/* Before the reveal the needle "tunes" back and forth while music plays. */
	.marker.searching {
		animation: tune 2.6s ease-in-out infinite alternate;
	}
	@keyframes tune {
		from {
			left: 6%;
		}
		to {
			left: 94%;
		}
	}

	/* The right answer for the round's category, on the reveal. */
	.answer {
		display: inline-flex;
		max-width: 100%;
		margin-top: 0.625rem;
		padding: 0.375rem 0.75rem;
		gap: 0.375rem;
		border-radius: 0.75rem;
		background: color-mix(in oklab, var(--c) 18%, transparent);
		color: var(--c);
		font-size: 15px;
		font-weight: 600;
	}
	.answer strong {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		color: var(--color-ink);
	}

	.banner {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		margin-bottom: 0.75rem;
		padding: 0.75rem 0.75rem 0.75rem 1rem;
		border-radius: 1rem;
		background: var(--color-surface);
		font-size: 15px;
		line-height: 1.35;
	}

	.menu-icon {
		display: grid;
		width: 2.25rem;
		height: 2.25rem;
		flex: none;
		place-items: center;
		border-radius: 10px;
		background: rgb(255 255 255 / 0.1);
	}
</style>
