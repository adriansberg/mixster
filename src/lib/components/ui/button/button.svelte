<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { HTMLButtonAttributes } from 'svelte/elements';
	import { LoaderCircle } from 'lucide-svelte';
	import { cn } from '$lib/utils';

	type Props = HTMLButtonAttributes & {
		variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
		size?: 'lg' | 'md' | 'icon';
		/** Link instead of button (keeps SvelteKit preloading). */
		href?: string;
		/** Shows a spinner and blocks taps while true. */
		loading?: boolean;
		children?: Snippet;
	};

	const {
		class: className,
		variant = 'primary',
		size = 'lg',
		href,
		loading = false,
		disabled,
		children,
		...restProps
	}: Props = $props();

	const variants = {
		primary: 'bg-ink text-night',
		secondary: 'bg-white/10 text-ink',
		ghost: 'text-ink',
		danger: 'bg-danger/15 text-danger'
	};
	const sizes = {
		lg: 'h-14 px-6 text-[17px] rounded-[14px]',
		md: 'h-11 px-4 text-[15px] rounded-xl',
		icon: 'size-14 rounded-full'
	};

	const classes = $derived(
		cn(
			'relative inline-flex items-center justify-center gap-2 font-semibold transition-[transform,opacity] duration-150 active:scale-[0.97] active:opacity-80 disabled:opacity-40 disabled:active:scale-100',
			variants[variant],
			sizes[size],
			loading && 'pointer-events-none',
			className
		)
	);
</script>

{#if href}
	<a {href} class={classes}>{@render children?.()}</a>
{:else}
	<button class={classes} {disabled} aria-busy={loading} {...restProps}>
		{#if loading}
			<LoaderCircle class="size-5 animate-spin" aria-hidden="true" />
		{/if}
		{@render children?.()}
	</button>
{/if}
