<script lang="ts">
	import '../app.css';
	import { onMount } from 'svelte';
	import { onNavigate } from '$app/navigation';
	import { navigating } from '$app/state';
	import { WifiOff } from 'lucide-svelte';
	import favicon from '$lib/assets/favicon.svg';
	import { SPECTRUM } from '$lib/decades';

	const { children } = $props();

	// Screen depth decides push vs pop animation, like a native nav stack.
	const DEPTH: Record<string, number> = { '/': 0, '/setup': 1, '/play': 2 };
	const depth = (id: string | null | undefined) => DEPTH[id ?? ''] ?? 1;

	onNavigate((nav) => {
		if (!document.startViewTransition) return;
		if (nav.from?.url.pathname === nav.to?.url.pathname) return;
		document.documentElement.dataset.nav =
			depth(nav.to?.route.id) < depth(nav.from?.route.id) ? 'back' : 'forward';

		return new Promise((resolve) => {
			document.startViewTransition(async () => {
				resolve();
				await nav.complete;
			});
		});
	});

	let online = $state(true);
	onMount(() => {
		online = navigator.onLine;
	});
</script>

<svelte:window
	ononline={() => (online = true)}
	onoffline={() => (online = false)}
/>

<svelte:head>
	<link rel="icon" href={favicon} />
</svelte:head>

{#if navigating.to}
	<div
		class="nav-progress"
		style:background={SPECTRUM}
		aria-hidden="true"
	></div>
{/if}

{#if !online}
	<div class="offline" role="status">
		<WifiOff class="size-4" aria-hidden="true" />
		Ingen nettilkobling
	</div>
{/if}

{@render children()}

<style>
	.nav-progress {
		position: fixed;
		top: env(safe-area-inset-top);
		left: 0;
		z-index: 60;
		height: 3px;
		width: 100%;
		transform-origin: left;
		view-transition-name: nav-progress;
		/* Delay so fast navigations never flash the bar. */
		animation: progress 8s cubic-bezier(0.1, 0.7, 0.2, 1) 150ms both;
	}
	@keyframes progress {
		from {
			transform: scaleX(0);
		}
		to {
			transform: scaleX(0.92);
		}
	}

	.offline {
		position: fixed;
		top: calc(env(safe-area-inset-top) + 0.5rem);
		left: 50%;
		z-index: 60;
		display: flex;
		align-items: center;
		gap: 0.5rem;
		translate: -50% 0;
		padding: 0.5rem 0.875rem;
		border-radius: 0.75rem;
		background: var(--color-raised);
		box-shadow: 0 8px 24px rgb(0 0 0 / 0.4);
		font-size: 0.875rem;
		font-weight: 600;
		white-space: nowrap;
		view-transition-name: offline-banner;
	}
</style>
