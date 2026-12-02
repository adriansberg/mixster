<script lang="ts">
	import { goto } from '$app/navigation';
	import { navigating } from '$app/state';
	import { nanoid } from 'nanoid';
	import { onMount } from 'svelte';
	import {
		Check,
		ChevronLeft,
		ClipboardPaste,
		Disc3,
		ListMusic,
		LoaderCircle,
		LogOut,
		Plus,
		RotateCcw,
		Trash2,
		UserRound
	} from 'lucide-svelte';
	import { Button } from '$lib/components/ui/button';
	import Sheet from '$lib/components/sheet.svelte';
	import { DECADES } from '$lib/decades';
	import { haptic } from '$lib/utils';
	import {
		parsePlaylistState,
		migrateOldKeys,
		STORAGE_KEY
	} from '$lib/config/playlist-state';

	let { data } = $props();

	let selectedDefaults = $state<string[]>([]);
	let customPlaylists = $state<
		Array<{
			id: string;
			name: string;
			uri: string;
			trackCount: number;
			enabled: boolean;
		}>
	>([]);
	let playlistInput = $state('');
	let addingPlaylist = $state(false);
	let errorMessage = $state('');
	let uriValidationError = $state('');
	let defaultTrackCounts = $state<Record<string, number>>({});
	let loadingTrackCounts = $state(true);
	let clearPending = $state(false);
	let clearSuccess = $state(false);
	let clearError = $state('');
	let accountOpen = $state(false);
	let canPaste = $state(false);
	let scrollY = $state(0);
	let inputEl: HTMLInputElement | undefined = $state();

	// Calculate total songs from selected playlists
	const totalCustomSongs = $derived(
		customPlaylists
			.filter((p) => p.enabled)
			.reduce((sum, p) => sum + p.trackCount, 0)
	);
	const totalDefaultSongs = $derived(
		selectedDefaults.reduce((sum, id) => {
			const playlist = data.defaultPlaylists.find((p) => p.id === id);
			if (playlist) {
				return sum + (defaultTrackCounts[playlist.spotifyUri] || 0);
			}
			return sum;
		}, 0)
	);
	const totalSongs = $derived(totalCustomSongs + totalDefaultSongs);
	const totalSelectedPlaylists = $derived(
		selectedDefaults.length + customPlaylists.filter((p) => p.enabled).length
	);
	const starting = $derived(navigating.to?.route.id === '/play');

	const summary = $derived.by(() => {
		if (totalSelectedPlaylists === 0) return 'Velg minst én liste for å starte';
		const lists = `${totalSelectedPlaylists} ${totalSelectedPlaylists === 1 ? 'liste' : 'lister'} valgt`;
		if (loadingTrackCounts) return `${lists}, teller sanger …`;
		return totalSongs > 0 ? `${lists}, ${songs(totalSongs)}` : lists;
	});

	const tileColor = (i: number) => DECADES[i % DECADES.length].color;
	// Default lists are all "HITSTER - X"; the section title already says so.
	const shortName = (name: string) => name.replace(/^hitster\s*-\s*/i, '');
	function songs(n: number) {
		return `${n.toLocaleString('nb-NO')} ${n === 1 ? 'sang' : 'sanger'}`;
	}

	// Initialize from localStorage: migrate old keys then restore state
	if (typeof window !== 'undefined') {
		migrateOldKeys();
		const raw = localStorage.getItem(STORAGE_KEY);
		const parsed = parsePlaylistState(raw ?? '');

		if (raw === null) {
			// First-time user: select all defaults
			selectedDefaults = data.defaultPlaylists.map((p) => p.id);
		} else {
			selectedDefaults = parsed.defaultSelected;
			customPlaylists = parsed.custom;
		}

		// Write canonical key (idempotent — ensures key always exists after init)
		savePlaylistState();
	}

	function savePlaylistState() {
		if (typeof window === 'undefined') return;
		localStorage.setItem(
			STORAGE_KEY,
			JSON.stringify({
				version: 1,
				defaultSelected: selectedDefaults,
				custom: customPlaylists
			})
		);
	}

	onMount(async () => {
		canPaste = typeof navigator.clipboard?.readText === 'function';

		// Check cache first
		const cached = localStorage.getItem('mixster_default_track_counts');
		const cacheTimestamp = localStorage.getItem(
			'mixster_default_track_counts_timestamp'
		);

		// Use cache if less than 24 hours old
		if (
			cached &&
			cacheTimestamp &&
			Date.now() - parseInt(cacheTimestamp) < 24 * 60 * 60 * 1000
		) {
			try {
				defaultTrackCounts = JSON.parse(cached);
				loadingTrackCounts = false;
				return;
			} catch {
				// Fall through to fetch
			}
		}

		// Fetch track counts
		try {
			const playlistUris = data.defaultPlaylists.map((p) => p.spotifyUri);
			const response = await fetch('/api/spotify/playlists/track-counts', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ playlistUris })
			});

			if (response.ok) {
				const result = await response.json();
				defaultTrackCounts = result.trackCounts;

				// Cache the results
				localStorage.setItem(
					'mixster_default_track_counts',
					JSON.stringify(defaultTrackCounts)
				);
				localStorage.setItem(
					'mixster_default_track_counts_timestamp',
					Date.now().toString()
				);
			}
		} catch (error) {
			console.error('Failed to fetch track counts:', error);
		} finally {
			loadingTrackCounts = false;
		}
	});

	function toggleDefault(id: string) {
		haptic();
		if (selectedDefaults.includes(id)) {
			selectedDefaults = selectedDefaults.filter((x) => x !== id);
		} else {
			selectedDefaults = [...selectedDefaults, id];
		}
		savePlaylistState();
	}

	function toggleCustom(id: string) {
		haptic();
		customPlaylists = customPlaylists.map((p) =>
			p.id === id ? { ...p, enabled: !p.enabled } : p
		);
		savePlaylistState();
	}

	function isValidSpotifyPlaylistInput(input: string): boolean {
		if (input.startsWith('spotify:playlist:')) {
			return true;
		}
		try {
			const url = new URL(input);
			if (
				url.hostname === 'open.spotify.com' &&
				url.pathname.startsWith('/playlist/')
			) {
				return true;
			}
		} catch {
			// not a URL
		}
		if (/^[a-zA-Z0-9]{22}$/.test(input)) {
			return true;
		}
		return false;
	}

	async function addCustomPlaylist() {
		if (!playlistInput.trim()) return;

		errorMessage = '';
		uriValidationError = '';

		if (!isValidSpotifyPlaylistInput(playlistInput.trim())) {
			uriValidationError =
				'Det er ikke en Spotify-spilleliste. Lim inn en lenke som starter med open.spotify.com/playlist/.';
			return;
		}

		addingPlaylist = true;

		try {
			const response = await fetch('/api/spotify/playlist/validate', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ playlistInput: playlistInput.trim() })
			});

			const result = await response.json();

			if (!response.ok) {
				errorMessage = result.error || 'Kunne ikke legge til spilleliste';
				return;
			}

			const newPlaylist = {
				id: nanoid(),
				name: result.name,
				uri: result.uri,
				trackCount: result.trackCount || 0,
				enabled: true
			};
			customPlaylists = [...customPlaylists, newPlaylist];
			savePlaylistState();
			playlistInput = '';
			haptic([10, 40, 10]);
		} catch {
			errorMessage = 'Kunne ikke legge til spilleliste';
		} finally {
			addingPlaylist = false;
		}
	}

	// One tap: read a copied Spotify link and add it straight away.
	async function pasteAndAdd() {
		try {
			playlistInput = (await navigator.clipboard.readText()).trim();
		} catch {
			inputEl?.focus();
			return;
		}
		if (playlistInput) addCustomPlaylist();
		else inputEl?.focus();
	}

	function removePlaylist(playlistId: string) {
		customPlaylists = customPlaylists.filter((p) => p.id !== playlistId);
		savePlaylistState();
	}

	async function clearHistory() {
		if (!clearPending) {
			clearPending = true;
			return;
		}
		clearPending = false;
		clearError = '';
		try {
			const res = await fetch('/api/spotify/history/clear', { method: 'POST' });
			if (res.ok) {
				clearSuccess = true;
				haptic();
				setTimeout(() => {
					clearSuccess = false;
				}, 2000);
			} else {
				clearError = 'Klarte ikke å tømme historikken. Prøv igjen.';
			}
		} catch {
			clearError =
				'Klarte ikke å tømme historikken. Sjekk nettet og prøv igjen.';
		}
	}

	function startGame() {
		const totalEnabled =
			selectedDefaults.length + customPlaylists.filter((p) => p.enabled).length;

		if (totalEnabled === 0) {
			errorMessage = 'Velg minst én spilleliste';
			return;
		}

		// Check if user is authenticated
		if (!data.isAuthenticated) {
			const sessionId = nanoid();
			localStorage.setItem('mixster_session_id', sessionId);
			goto('/auth/login/spotify');
			return;
		}

		const sessionId = nanoid();
		localStorage.setItem('mixster_session_id', sessionId);

		goto('/play');
	}
</script>

<svelte:head>
	<title>Spillelister – Mixster</title>
</svelte:head>

<svelte:window bind:scrollY />

<header
	class={[
		'sticky top-0 z-20 pt-safe transition-[background-color,box-shadow] duration-200',
		scrollY > 36 &&
			'bg-night/80 shadow-[inset_0_-1px_0_var(--color-hairline)] backdrop-blur-xl'
	]}
>
	<div class="mx-auto flex h-11 max-w-lg items-center justify-between px-1.5">
		<a href="/" class="nav-btn" aria-label="Til forsiden">
			<ChevronLeft class="size-7" />
		</a>
		<span
			class={[
				'text-[17px] font-semibold transition-opacity duration-200',
				scrollY > 36 ? 'opacity-100' : 'opacity-0'
			]}
			aria-hidden="true"
		>
			Spillelister
		</span>
		<button
			class="nav-btn"
			aria-label="Konto og spillhistorikk"
			onclick={() => (accountOpen = true)}
		>
			{#if data.user.avatar}
				<img
					src={data.user.avatar}
					alt=""
					class="size-8 rounded-full object-cover"
				/>
			{:else}
				<UserRound class="size-6" />
			{/if}
		</button>
	</div>
</header>

<main
	class="mx-auto max-w-lg px-4 pb-[calc(10rem+env(safe-area-inset-bottom))]"
>
	<h1 class="mt-1 px-1 text-[34px] leading-tight font-bold tracking-tight">
		Spillelister
	</h1>
	<p class="mt-1 px-1 text-[15px] text-muted">
		Sangene trekkes tilfeldig fra listene du slår på.
	</p>

	<section class="mt-7" aria-labelledby="defaults-title">
		<h2 id="defaults-title" class="section-title">Hitster-lister</h2>
		<div class="group-list">
			{#each data.defaultPlaylists as playlist, i (playlist.id)}
				{@const on = selectedDefaults.includes(playlist.id)}
				{@const count = defaultTrackCounts[playlist.spotifyUri]}
				<label class="group-row cursor-pointer active:bg-white/5">
					<span
						class={[
							'grid size-9 shrink-0 place-items-center rounded-[10px] text-night transition-opacity',
							!on && 'opacity-35'
						]}
						style:background={tileColor(i)}
					>
						<Disc3 class="size-5" aria-hidden="true" />
					</span>
					<span class="group-row-main">
						<span class="min-w-0 flex-1">
							<span class="block truncate text-[17px]">
								{shortName(playlist.name)}
							</span>
							{#if loadingTrackCounts}
								<span
									class="mt-1.5 block h-3 w-16 animate-pulse rounded bg-white/10"
								></span>
							{:else if count}
								<span class="block text-[13px] text-muted">{songs(count)}</span>
							{/if}
						</span>
						<input
							type="checkbox"
							role="switch"
							class="switch"
							style:--switch-on={tileColor(i)}
							checked={on}
							onchange={() => toggleDefault(playlist.id)}
						/>
					</span>
				</label>
			{/each}
		</div>
	</section>

	<section class="mt-8" aria-labelledby="custom-title">
		<h2 id="custom-title" class="section-title">Dine lister</h2>
		<div class="group-list">
			{#each customPlaylists as playlist, i (playlist.id)}
				{@const color = tileColor(data.defaultPlaylists.length + i)}
				<!-- for= matters: the trash button is labelable and comes first -->
				<label
					for="custom-{playlist.id}"
					class="group-row cursor-pointer active:bg-white/5"
				>
					<span
						class={[
							'grid size-9 shrink-0 place-items-center rounded-[10px] text-night transition-opacity',
							!playlist.enabled && 'opacity-35'
						]}
						style:background={color}
					>
						<ListMusic class="size-5" aria-hidden="true" />
					</span>
					<span class="group-row-main">
						<span class="min-w-0 flex-1">
							<span class="block truncate text-[17px]">{playlist.name}</span>
							<span class="block text-[13px] text-muted">
								{songs(playlist.trackCount)}
							</span>
						</span>
						<button
							type="button"
							class="nav-btn -my-2 text-muted"
							aria-label="Fjern {playlist.name}"
							onclick={() => removePlaylist(playlist.id)}
						>
							<Trash2 class="size-5" />
						</button>
						<input
							id="custom-{playlist.id}"
							type="checkbox"
							role="switch"
							class="switch"
							style:--switch-on={color}
							checked={playlist.enabled}
							onchange={() => toggleCustom(playlist.id)}
						/>
					</span>
				</label>
			{/each}

			{#if addingPlaylist}
				<div class="group-row">
					<span
						class="grid size-9 shrink-0 place-items-center rounded-[10px] bg-white/10"
					>
						<LoaderCircle class="size-5 animate-spin" aria-hidden="true" />
					</span>
					<span class="group-row-main text-[17px] text-muted">
						Henter spillelisten …
					</span>
				</div>
			{/if}

			<form
				class="group-row"
				onsubmit={(e) => {
					e.preventDefault();
					addCustomPlaylist();
				}}
			>
				<span
					class="grid size-9 shrink-0 place-items-center rounded-[10px] bg-white/10"
				>
					<Plus class="size-5" aria-hidden="true" />
				</span>
				<span class="group-row-main">
					<input
						bind:this={inputEl}
						bind:value={playlistInput}
						type="text"
						inputmode="url"
						enterkeyhint="go"
						autocomplete="off"
						autocapitalize="off"
						spellcheck="false"
						placeholder="Lim inn Spotify-lenke"
						aria-label="Lenke til Spotify-spilleliste"
						class="min-w-0 flex-1 bg-transparent text-[16px] outline-none placeholder:text-faint"
					/>
					{#if playlistInput.trim()}
						<Button
							type="submit"
							size="md"
							class="h-9 px-3.5"
							loading={addingPlaylist}
						>
							Legg til
						</Button>
					{:else if canPaste}
						<Button
							type="button"
							variant="secondary"
							size="md"
							class="h-9 px-3"
							onclick={pasteAndAdd}
						>
							<ClipboardPaste class="size-4" aria-hidden="true" />
							Lim inn
						</Button>
					{/if}
				</span>
			</form>
		</div>
		{#if uriValidationError || errorMessage}
			<p class="mt-2 px-4 text-[13px] text-danger" role="alert">
				{uriValidationError || errorMessage}
			</p>
		{:else}
			<p class="mt-2 px-4 text-[13px] text-faint">
				I Spotify: åpne en spilleliste, trykk Del og Kopier lenke.
			</p>
		{/if}
	</section>
</main>

<footer
	class="fixed inset-x-0 bottom-0 z-20 bg-night/80 pb-safe shadow-[inset_0_1px_0_var(--color-hairline)] backdrop-blur-xl"
>
	<div class="mx-auto max-w-lg px-4 pt-3 pb-3">
		<p class="mb-2.5 text-center text-[13px] text-muted" aria-live="polite">
			{summary}
		</p>
		<Button
			class="w-full"
			disabled={totalSelectedPlaylists === 0}
			loading={starting}
			onclick={startGame}
		>
			Start spill
		</Button>
	</div>
</footer>

<Sheet bind:open={accountOpen} title="Konto">
	<div class="group-list">
		<div class="group-row">
			{#if data.user.avatar}
				<img
					src={data.user.avatar}
					alt=""
					class="size-9 shrink-0 rounded-full object-cover"
				/>
			{:else}
				<span
					class="grid size-9 shrink-0 place-items-center rounded-full bg-white/10"
				>
					<UserRound class="size-5" aria-hidden="true" />
				</span>
			{/if}
			<span class="group-row-main">
				<span class="min-w-0">
					<span class="block truncate text-[17px]">
						{data.user.displayName || 'Spotify-bruker'}
					</span>
					<span class="block text-[13px] text-muted"
						>Logget inn med Spotify</span
					>
				</span>
			</span>
		</div>
	</div>

	<div class="group-list mt-4">
		<button
			class="group-row w-full text-left active:bg-white/5"
			onclick={clearHistory}
			onblur={() => {
				clearPending = false;
			}}
		>
			<span
				class="grid size-9 shrink-0 place-items-center rounded-[10px] bg-white/10"
			>
				{#if clearSuccess}
					<Check class="size-5" aria-hidden="true" />
				{:else}
					<RotateCcw class="size-5" aria-hidden="true" />
				{/if}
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
			class="group-row w-full text-left text-danger active:bg-white/5"
			type="submit"
			form="logout-form"
		>
			<span
				class="grid size-9 shrink-0 place-items-center rounded-[10px] bg-danger/15"
			>
				<LogOut class="size-5" aria-hidden="true" />
			</span>
			<span class="group-row-main text-[17px]">Logg ut</span>
		</button>
	</div>
	{#if clearError}
		<p class="mt-2 px-4 text-[13px] text-danger" role="alert">{clearError}</p>
	{/if}
	<form id="logout-form" method="POST" action="/auth/logout" hidden></form>
</Sheet>
