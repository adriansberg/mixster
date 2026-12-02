<script lang="ts">
	import { Button } from '$lib/components/ui/button';
	import { decadeOf } from '$lib/decades';

	// One tick per year, 1950–2029: the radio dial you "tune" by guessing.
	const years = Array.from({ length: 80 }, (_, i) => 1950 + i);
</script>

<svelte:head>
	<title>Mixster</title>
</svelte:head>

<div class="mx-auto flex min-h-dvh max-w-lg flex-col px-6 pt-safe pb-safe">
	<div class="dial" aria-hidden="true">
		<div class="strip">
			{#each [0, 1] as copy (copy)}
				{#each years as year (year)}
					<div
						class="tick"
						class:decade={year % 10 === 0}
						class:half={year % 10 === 5}
						style:--c={decadeOf(year).color}
					>
						{#if year % 10 === 0}<span>{year}</span>{/if}
					</div>
				{/each}
			{/each}
		</div>
		<div class="needle"></div>
	</div>

	<div class="pb-4">
		<h1 class="wordmark">mixster</h1>
		<p class="mt-3 text-[22px] leading-snug font-semibold text-muted">
			Hør låta. Gjett året.
		</p>
		<Button href="/setup" class="mt-10 w-full">Start spill</Button>
		<p class="mt-3 text-center text-[13px] text-faint">
			Du trenger Spotify Premium for å spille.
		</p>
	</div>
</div>

<style>
	.dial {
		position: relative;
		display: flex;
		flex: 1;
		min-height: 14rem;
		align-items: center;
		margin-inline: -1.5rem;
		overflow: hidden;
		mask-image: linear-gradient(
			90deg,
			transparent,
			#000 18%,
			#000 82%,
			transparent
		);
	}
	.strip {
		display: flex;
		align-items: flex-start;
		animation: drift 64s linear infinite;
	}
	@keyframes drift {
		to {
			/* exactly one copy of the strip: 80 ticks × 14px */
			transform: translateX(-1120px);
		}
	}
	.tick {
		position: relative;
		display: flex;
		width: 14px;
		flex: none;
		justify-content: center;
	}
	.tick::before {
		content: '';
		width: 2px;
		height: 18px;
		border-radius: 1px;
		background: var(--c);
		opacity: 0.35;
	}
	.tick.half::before {
		height: 34px;
		opacity: 0.55;
	}
	.tick.decade::before {
		width: 3px;
		height: 56px;
		opacity: 1;
	}
	.tick span {
		position: absolute;
		top: 72px;
		font-family: var(--font-display);
		font-size: 34px;
		font-weight: 900;
		letter-spacing: -0.03em;
		color: var(--c);
		font-variant-numeric: tabular-nums;
	}
	.needle {
		position: absolute;
		top: 50%;
		left: 50%;
		width: 3px;
		height: 150px;
		translate: -50% -62%;
		border-radius: 2px;
		background: var(--color-ink);
		box-shadow: 0 0 24px rgb(255 255 255 / 0.55);
	}
	.wordmark {
		font-family: var(--font-display);
		font-size: clamp(60px, 21vw, 92px);
		font-weight: 900;
		line-height: 0.9;
		letter-spacing: -0.045em;
	}
</style>
