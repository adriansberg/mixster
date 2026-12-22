<script lang="ts">
	import type { Snippet } from 'svelte';
	import { ArrowUpDown, History, MicVocal, Music, Target } from 'lucide-svelte';
	import { CATEGORIES } from '$lib/board';

	// The board: five category tiles in a ring around the hub (the disco ball,
	// passed in as children). A light beam from the hub points at the lit tile.
	let {
		lit,
		landed,
		children
	}: { lit: number | null; landed: boolean; children: Snippet } = $props();

	const ICONS = {
		title: Music,
		year: Target,
		artist: MicVocal,
		decade: History,
		range: ArrowUpDown
	};
	const STEP = 360 / CATEGORIES.length;
</script>

<div
	class={['board', landed && 'landed']}
	style:--beam="{(lit ?? 0) * STEP}deg"
	style:--lit={lit === null ? undefined : CATEGORIES[lit].color}
>
	{#if lit !== null}
		<div class="beam" aria-hidden="true"></div>
	{/if}
	{#each CATEGORIES as category, i (category.id)}
		{@const Icon = ICONS[category.id]}
		<div
			class={['tile', i === lit && 'on']}
			style:--a="{i * STEP}deg"
			style:--c={category.color}
		>
			<Icon aria-hidden="true" />
			{category.short}
		</div>
	{/each}
	<div class="hub">{@render children()}</div>
</div>

<style>
	.board {
		position: relative;
		width: 100%;
		aspect-ratio: 1;
		container-type: inline-size;
	}

	.beam {
		position: absolute;
		inset: 0;
		border-radius: 50%;
		background: conic-gradient(
			from calc(var(--beam) - 20deg),
			var(--lit) 0 40deg,
			transparent 0
		);
		opacity: 0.5;
		-webkit-mask: radial-gradient(
			circle,
			transparent 15%,
			#000 16%,
			transparent 58%
		);
		mask: radial-gradient(circle, transparent 15%, #000 16%, transparent 58%);
		pointer-events: none;
	}

	/* Each tile walks out from the centre along its own angle, then turns
	   back upright. */
	.tile {
		position: absolute;
		top: 50%;
		left: 50%;
		display: flex;
		width: 27%;
		aspect-ratio: 1;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 4%;
		translate: -50% -50%;
		transform: rotate(var(--a)) translateY(-34cqw) rotate(calc(-1 * var(--a)));
		border-radius: 18%;
		background: color-mix(in oklab, var(--c) 10%, var(--color-surface));
		box-shadow: inset 0 0 0 1.5px color-mix(in oklab, var(--c) 35%, transparent);
		color: var(--c);
		font-family: var(--font-display);
		font-size: clamp(11px, 3.4cqw, 22px);
		font-weight: 700;
		transition:
			background-color 120ms,
			color 120ms,
			box-shadow 120ms,
			opacity 400ms;
	}
	.tile :global(svg) {
		width: 32%;
		height: auto;
	}
	.tile.on {
		background: var(--c);
		box-shadow:
			0 0 28px var(--c),
			0 0 0 3px color-mix(in oklab, var(--c) 40%, transparent);
		color: var(--color-night);
	}
	.landed .tile:not(.on) {
		opacity: 0.35;
	}

	.hub {
		position: absolute;
		inset: 34%;
		display: grid;
	}
</style>
