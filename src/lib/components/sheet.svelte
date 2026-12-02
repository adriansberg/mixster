<script lang="ts">
	import type { Snippet } from 'svelte';

	// Bottom sheet on a native <dialog>: focus trap, Escape and inert
	// background come for free. Tap the dimmed backdrop to dismiss.
	let {
		open = $bindable(false),
		title,
		children
	}: { open: boolean; title?: string; children: Snippet } = $props();

	let dialog: HTMLDialogElement;

	$effect(() => {
		if (open && !dialog.open) {
			dialog.showModal();
			// Start focus on the sheet, not its first button (no stray ring).
			dialog.focus();
		} else if (!open && dialog.open) dialog.close();
	});
</script>

<dialog
	bind:this={dialog}
	class="sheet"
	tabindex="-1"
	aria-label={title}
	onclose={() => (open = false)}
	onclick={(e) => {
		if (e.target === dialog) open = false;
	}}
>
	<div class="px-4 pt-2 pb-[max(1rem,env(safe-area-inset-bottom))]">
		<div class="mx-auto mb-3 h-1.5 w-9 rounded-full bg-white/20"></div>
		{#if title}
			<h2 class="mb-4 px-1 text-[20px] font-bold">{title}</h2>
		{/if}
		{@render children()}
	</div>
</dialog>

<style>
	.sheet {
		margin: auto auto 0;
		width: 100%;
		max-width: 32rem;
		max-height: calc(100dvh - env(safe-area-inset-top) - 2rem);
		padding: 0;
		border: 0;
		border-radius: 1.5rem 1.5rem 0 0;
		/* Darker than the grouped rows inside, like an iOS grouped sheet. */
		background: var(--color-night);
		box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.08);
		color: var(--color-ink);
		overscroll-behavior: contain;
		translate: 0 100%;
		transition:
			translate 380ms var(--ease-ios),
			display 380ms allow-discrete,
			overlay 380ms allow-discrete;
	}
	.sheet[open] {
		translate: 0 0;
	}
	.sheet:focus-visible {
		outline: none;
	}
	.sheet::backdrop {
		background: rgb(0 0 0 / 0);
		transition:
			background-color 380ms,
			display 380ms allow-discrete,
			overlay 380ms allow-discrete;
	}
	.sheet[open]::backdrop {
		background: rgb(0 0 0 / 0.55);
	}
	@starting-style {
		.sheet[open] {
			translate: 0 100%;
		}
		.sheet[open]::backdrop {
			background: rgb(0 0 0 / 0);
		}
	}
</style>
